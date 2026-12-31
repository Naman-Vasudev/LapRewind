import unittest
from threading import Barrier, get_ident
from unittest.mock import Mock, patch

import requests

import open_data
from archive import parallel_drivers
from open_data import CURRENT, REPORT, Cancelled


class Parallel(unittest.TestCase):
    def test_overlapping_drivers_and_context(self):
        barrier = Barrier(4, timeout=5)
        seen = set()
        completed = []

        def report(message, percent=None):
            if percent is not None:
                completed.append(percent)

        def driver(no, *args):
            self.assertEqual(CURRENT.get(), 11245)
            self.assertIs(REPORT.get(), report)
            seen.add(get_ident())
            barrier.wait()
            return no * 3

        key = CURRENT.set(11245)
        callback = REPORT.set(report)
        try:
            with patch("archive.driver_data", side_effect=driver):
                values = parallel_drivers([(n, None, None) for n in range(4)], 0, 1)
            self.assertEqual(len(seen), 4)
            self.assertEqual(values, {0: 0, 1: 3, 2: 6, 3: 9})
            self.assertEqual(completed, [12, 25, 38, 51, 64])
        finally:
            CURRENT.reset(key)
            REPORT.reset(callback)

    def test_cancel_before_download(self):
        callback = REPORT.set(lambda *args: (_ for _ in ()).throw(Cancelled()))
        try:
            with self.assertRaises(Cancelled):
                parallel_drivers([(1, None, None)], 0, 1)
        finally:
            REPORT.reset(callback)

    def test_retry_after_and_request_spacing(self):
        now = [100.0]
        starts = []
        limited = requests.Response()
        limited.status_code = 429
        limited.headers["Retry-After"] = "90"
        ok = requests.Response()
        ok.status_code = 200
        ok._content = b"data"

        def request(*args, **kwargs):
            starts.append(now[0])
            return limited if len(starts) == 1 else ok

        def wait(delay):
            now[0] += delay

        client = Mock()
        client.http.get.side_effect = request
        with (
            patch.object(open_data, "clients", client),
            patch.object(open_data, "last", 0),
            patch.object(open_data, "blocked_until", 0),
            patch.object(open_data.time, "monotonic", lambda: now[0]),
            patch.object(open_data, "pause", wait),
        ):
            self.assertEqual(open_data.fetch("location", {}), b"data")
            open_data.fetch("car_data", {})
        self.assertEqual(starts, [100.0, 190.0, 192.1])
