"""One cancellable local import. Raw archive files survive cancellation."""

from pathlib import Path
from threading import Event, Lock, Thread
from urllib.parse import urlsplit

from transfer import METER, Transfer
from fastapi import APIRouter, HTTPException, Request
from open_data import Cancelled, calendar, resolve

router = APIRouter(prefix="/api")
root = Path(__file__).parent
lock = Lock()
cancel = Event()
meter = Transfer()
job = {"state": "idle", "percent": 0, "message": "", "id": ""}


@router.get("/calendar/{year}")
def season(year: int, refresh: bool = False):
    try:
        return calendar(year, refresh)
    except (RuntimeError, ValueError) as exc:
        raise HTTPException(503, str(exc)) from exc


@router.get("/import")
def status():
    with lock:
        return {**job, **meter.snapshot()} if job["state"] == "running" else job.copy()


def worker(year, rnd):
    def progress(message, percent=None):
        if cancel.is_set():
            raise Cancelled()
        with lock:
            if message:
                job["message"] = message
            if percent is not None:
                job["percent"] = percent

    token = METER.set(meter)
    try:
        from archive import race_data
        from build_chunks import build

        race = resolve(year, rnd)
        if not race:
            raise ValueError("Choose a completed race.")
        dest = root / "data" / race["id"]
        if not (dest / "manifest.json").exists():
            data, inactive = race_data(
                race["session"], f"{year} {race['title']}", progress
            )
            stage = root / "cache" / "imports"
            build(
                race["id"],
                data,
                stage,
                report=progress,
                inactive=inactive,
                session=race["session"],
            )
            progress("Publishing", 99)
            dest.parent.mkdir(exist_ok=True)
            (stage / race["id"]).rename(dest)
        with lock:
            job.update(state="ready", message="Replay ready", percent=100)
    except Cancelled:
        with lock:
            job.update(
                state="cancelled", message="Cancelled. Downloads saved for retry."
            )
    except Exception as exc:  # noqa: BLE001 - always release the job slot on worker failure
        with lock:
            job.update(
                state="error", message=str(exc)[:240] or "Import failed. Please retry."
            )

    finally:
        METER.reset(token)


def local(request):
    origin = request.headers.get("origin")
    if request.headers.get("x-laprewind") != "launcher" or (
        origin and urlsplit(origin).netloc != request.headers.get("host")
    ):
        raise HTTPException(403, "Use the local launcher")


@router.post("/import/{year}/{rnd}", status_code=202)
def start(year: int, rnd: int, request: Request):
    global meter
    local(request)
    if not 1 <= rnd <= 99:
        raise HTTPException(400, "Invalid round")
    with lock:
        if job["state"] == "running":
            raise HTTPException(409, "Another import is running")
        cancel.clear()
        meter = Transfer()
        job.update(
            state="running",
            percent=0,
            message="Checking calendar",
            id=f"{year}_{rnd:02}",
        )
        Thread(target=worker, args=(year, rnd), daemon=True).start()
        return job.copy()


@router.delete("/import")
def stop(request: Request):
    local(request)
    with lock:
        if job["state"] == "running":
            cancel.set()
            job["message"] = "Cancelling after current request…"
        return job.copy()
