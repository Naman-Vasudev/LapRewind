"""Per-import telemetry shared by worker contexts, never by calendar requests."""

from collections import deque
from contextvars import ContextVar
from math import ceil
from threading import Lock
from time import monotonic

METER = ContextVar("import_meter", default=None)


class Transfer:
    def __init__(self, clock=monotonic):
        self.clock = clock
        self.lock = Lock()
        self.started = clock()
        self.samples = deque()
        self.total = 0
        self.phase = "Preparing"
        self.files = self.done = self.chunks = 0
        self.since = self.started
        self.written = 0

    def record(self, size):
        with self.lock:
            self.samples.append((self.clock(), size))
            self.total += size

    def plan(self, files, chunks):
        with self.lock:
            self.phase = "Downloading" if files else "Processing"
            self.files = files
            self.chunks = chunks
            self.since = self.clock()

    def complete(self):
        with self.lock:
            self.done += 1
            if self.done >= self.files:
                self.phase = "Processing"

    def export(self, written, total):
        with self.lock:
            if self.phase != "Exporting":
                self.since = self.clock()
            self.phase = "Exporting"
            self.chunks = total
            self.written = written

    def snapshot(self):
        with self.lock:
            now = self.clock()
            while self.samples and self.samples[0][0] <= now - 10:
                self.samples.popleft()
            speed = sum(n for _, n in self.samples) / min(
                10, max(1, now - self.started)
            )
            elapsed = now - self.since
            # Seed from the local Melbourne benchmark until actual chunk timings exist.
            estimate = self.chunks * 0.08
            if self.phase == "Preparing":
                estimate = None
            elif self.phase == "Downloading":
                if self.done < 2:
                    estimate = None
                else:
                    estimate += elapsed / self.done * (self.files - self.done)
            elif self.phase == "Exporting":
                estimate = (self.chunks - self.written) * (
                    elapsed / self.written if self.written >= 3 else 0.08
                )
            return {
                "bytesPerSecond": round(speed)
                if self.phase in ("Downloading", "Preparing")
                else 0,
                "downloadedBytes": self.total,
                "phase": self.phase,
                "etaSeconds": None if estimate is None else max(1, ceil(estimate)),
            }
