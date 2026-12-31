"""Shared, rate-limited OpenF1 archive client. One import per local server."""

import io
import json
import time
from contextvars import ContextVar
from datetime import UTC, datetime
from pathlib import Path
from threading import Lock, local

import pandas as pd
import requests
from transfer import METER

ROOT = Path(__file__).parent / "cache" / "openf1"
CURRENT = ContextVar("session")
REPORT = ContextVar("progress", default=lambda text, percent=None: None)
LOCK = Lock()
last = 0
clients = local()
blocked_until = 0.0


class Cancelled(Exception):
    pass


def pause(seconds):
    until = time.monotonic() + seconds
    while time.monotonic() < until:
        REPORT.get()(None)
        time.sleep(min(0.25, max(0, until - time.monotonic())))


def fetch(endpoint, params):
    global last, blocked_until
    if not hasattr(clients, "http"):
        clients.http = requests.Session()
    for attempt in range(3):
        # Limit request starts across workers, including calendar and retry calls.
        while True:
            REPORT.get()(None)
            with LOCK:
                now = time.monotonic()
                delay = max(blocked_until, last + 2.1) - now
                if delay <= 0:
                    last = now
                    break
            pause(delay)
        try:
            meter = METER.get()
            r = clients.http.get(
                "https://api.openf1.org/v1/" + endpoint,
                params=params,
                timeout=(12, 60),
                stream=meter is not None,
            )
            if r.status_code in (404, 422):
                r.close()
                return None
            if r.status_code == 429:
                retry = r.headers.get("Retry-After", "")
                with LOCK:
                    blocked_until = max(
                        blocked_until,
                        time.monotonic()
                        + max(61, int(retry) if retry.isdigit() else 0),
                    )
            if not meter:
                r.raise_for_status()
                return r.content
            with r:
                r.raise_for_status()
                payload = bytearray()
                previous = 0
                for block in r.iter_content(chunk_size=16384):
                    REPORT.get()(None)
                    payload.extend(block)
                    received = r.raw.tell()
                    meter.record(received - previous)
                    previous = received
                return bytes(payload)
        except requests.RequestException as exc:
            if attempt == 2:
                raise RuntimeError(
                    f"OpenF1 could not load {endpoint}. Check your connection and retry."
                ) from exc
            REPORT.get()(f"Retrying {endpoint} · attempt {attempt + 2}/3")
            pause(
                61
                if getattr(exc.response, "status_code", None) == 429
                else 3 * (attempt + 1)
            )


def store(path, data):
    path.parent.mkdir(exist_ok=True, parents=True)
    tmp = path.with_suffix(".part")
    tmp.write_bytes(data)
    tmp.replace(path)


calendar_lock = Lock()


def calendar(year, refresh=False):
    now = datetime.now(UTC)
    if not 2023 <= year <= now.year:
        raise ValueError("Season outside OpenF1 coverage")
    with calendar_lock:

        def load(name, endpoint, **params):
            path = ROOT / f"{name}-{year}.json"
            if path.exists() and not refresh:
                return json.loads(path.read_bytes())
            raw = fetch(endpoint, dict(year=year, **params))
            items = json.loads(raw or b"[]")
            if not items:
                raise ValueError("Calendar unavailable. Retry later.")
            store(path, raw)
            return items

        sessions = load("season", "sessions", session_name="Race")
        try:
            names = {m["meeting_key"]: m for m in load("meetings", "meetings")}
        except (RuntimeError, ValueError):
            names = {}
    races = []
    for s in sorted(sessions, key=lambda s: s["date_start"]):
        m = names.get(s["meeting_key"], {})
        title = m.get("meeting_name") or s["country_name"] + " · " + s["location"]
        if (
            s.get("is_cancelled")
            or m.get("is_cancelled")
            or s["session_name"] != "Race"
            or "test" in title.lower()
        ):
            continue
        rnd = len(races) + 1
        races.append(
            {
                "id": f"{year}_{rnd:02}",
                "round": rnd,
                "session": int(s["session_key"]),
                "title": title,
                "country": s["country_name"],
                "code": s.get("country_code", ""),
                "circuit": s["circuit_short_name"],
                "date": s["date_start"][:10],
                "available": bool(s.get("date_end"))
                and datetime.fromisoformat(s["date_end"]) < now,
            }
        )
    return races


def resolve(year, rnd):
    return next(
        (r for r in calendar(year) if r["round"] == rnd and r["available"]), None
    )


def read(name, number="", optional=False):
    key = CURRENT.get()
    path = ROOT / str(key) / f"{name}{number}.csv"
    REPORT.get()(None)
    fresh = not path.exists()
    if fresh:
        params = {"session_key": key}
        if number != "":
            params["driver_number"] = int(number)
        raw = fetch(name, dict(**params, csv="true"))
        if number != "" and METER.get():
            METER.get().complete()
    else:
        raw = path.read_bytes()
    if not raw or b"session_key" not in raw[:500]:
        if optional:
            return pd.DataFrame()
        raise ValueError(f"Missing OpenF1 {name} for {number or key}. Try again later.")
    df = pd.read_csv(io.BytesIO(raw), dtype={"team_colour": str})
    if not df.session_key.eq(key).all() or (
        number != "" and not df.driver_number.eq(int(number)).all()
    ):
        raise ValueError("Unexpected telemetry identifiers")
    if df.empty and not optional:
        raise ValueError(f"No {name} for {key}")
    if fresh and not df.empty:
        store(path, raw)
    return df


def standings(session, race_id, entrants, report=lambda *args: None):
    """Use session-specific championship totals, including non-starters."""
    if not session:
        return {}
    tables = {}
    drivers = {d.get("number"): d for d in entrants}
    teams = {d["team"]: d for d in entrants}
    token = REPORT.set(report)
    try:
        for kind in ("drivers", "teams"):
            endpoint = "championship_" + kind
            path = ROOT / str(session) / (endpoint + ".json")
            report("Loading " + kind + " championship")
            try:
                cached = path.is_file()
                raw = path.read_bytes() if cached else fetch(endpoint, {"session_key": session})
                rows = json.loads(raw or "[]")
                if not isinstance(rows, list) or not rows or not all(
                    isinstance(r, dict) and r.get("session_key") == session
                    and isinstance(r.get("position_current"), int)
                    and isinstance(r.get("points_current"), (int, float))
                    for r in rows
                ):
                    continue
                if not cached:
                    store(path, raw)
            except Cancelled:
                raise
            except (RuntimeError, ValueError, OSError):
                continue
            if kind == "drivers":
                # Championship entrants may have been replaced before this round.
                missing = {r.get("driver_number") for r in rows} - drivers.keys()
                season = ROOT / ("season-" + race_id[:4] + ".json")
                if missing and season.exists():
                    import csv
                    try:
                        schedule = sorted(json.loads(season.read_bytes()), key=lambda s: s["date_start"])
                        keys = [s["session_key"] for s in schedule if s.get("session_name") == "Race"]
                        for key in reversed(keys[:keys.index(session)]):
                            roster = ROOT / str(key) / "drivers.csv"
                            if not missing or not roster.exists():
                                continue
                            with roster.open(encoding="utf-8-sig", newline="") as f:
                                for d in csv.DictReader(f):
                                    number = int(d["driver_number"])
                                    if number in missing:
                                        drivers[number] = dict(code=d["name_acronym"], team=d["team_name"],
                                                               color="#" + d["team_colour"])
                                        missing.remove(number)
                    except (OSError, ValueError, KeyError):
                        pass
            result = []
            for r in sorted(rows, key=lambda r: r["position_current"]):
                number = r.get("driver_number")
                team = r.get("team_name")
                info = drivers.get(number, {}) if kind == "drivers" else teams.get(team, {})
                result.append(dict(
                    label=info.get("code", f"#{number}") if kind == "drivers" else team,
                    team=info.get("team"), color=info.get("color", "#949cac"),
                    rank=r["position_current"], previous=r.get("position_start"),
                    total=r["points_current"], before=r.get("points_start"),
                ))
            tables[kind] = result
    finally:
        REPORT.reset(token)
    return tables
