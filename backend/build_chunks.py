from transfer import METER
from open_data import standings
import csv
import argparse
import json
import math
from pathlib import Path

import numpy as np

from source import demo, real

HZ, SECONDS = 20, 20
SIZE = HZ * SECONDS


def save(path, data):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(
        json.dumps(data, separators=(",", ":"), allow_nan=False), encoding="utf8"
    )
    tmp.replace(path)


def prepare(raw):
    raw = raw[np.argsort(raw[:, 0], kind="stable")]
    raw = raw[np.r_[np.diff(raw[:, 0]) > 0, True]]
    raw[:, 4] = np.maximum.accumulate(raw[:, 4])
    return np.asfortranarray(raw)


def sample(raw, t):
    times = raw[:, 0]
    idx = (times.searchsorted(t, side="right") - 1).clip(0, len(times) - 1)
    cols = [np.interp(t, times, c) for c in raw[:, 1:8].T]
    result = np.column_stack((*cols, raw[idx, 8:]))
    valid = (t >= times[0]) & (t <= times[-1]) & (t - times[idx] < 5)
    return result, valid


def rank_frames(rows, ranks, raw, times):
    """Batch inverse distance lookups by reference car, per chunk."""
    samples = np.stack(rows, axis=1)
    progress = samples[:, :, 3]
    valid = samples[:, :, 15].astype(bool)
    order = np.argsort(-progress, axis=1, kind="stable")
    if len(ranks) == len(raw):
        published = np.take_along_axis(np.asarray(ranks).T, order, axis=1)
        order = np.take_along_axis(
            order, np.argsort(published, axis=1, kind="stable"), axis=1
        )
    positions = np.argsort(order, axis=1)
    ahead = np.take_along_axis(order, np.maximum(positions - 1, 0), axis=1)
    leader = np.broadcast_to(order[:, :1], order.shape)

    def gaps(reference):
        result = np.full(progress.shape, None, dtype=object)
        result[positions == 0] = 0
        usable = valid & np.take_along_axis(valid, reference, axis=1) & (positions != 0)
        for j, data in enumerate(raw):
            tick, car = np.nonzero(usable & (reference == j) & (progress >= data[0, 4]))
            if tick.size:
                passed = np.interp(progress[tick, car], data[:, 4], data[:, 0])
                result[tick, car] = np.maximum(0.0, times[tick] - passed).round(3)
        return result

    output = np.empty((*progress.shape, 19), dtype=object)
    output[:, :, :16] = samples
    output[:, :, 16] = positions + 1
    output[:, :, 17] = gaps(ahead)
    output[:, :, 18] = gaps(leader)
    return output.tolist()


def add_results(drivers, session):
    """Keep post-race classification separate from on-track position changes."""
    if not session:
        return
    path = Path(__file__).parent / "cache" / "openf1" / str(int(session)) / "session_result.csv"
    if not path.is_file():
        return
    with path.open(encoding="utf-8-sig", newline="") as src:
        rows = {r.get("driver_number"): r for r in csv.DictReader(src)}
    for d in drivers:
        row = rows.get(str(d.get("number")))
        if not row:
            continue
        for key, column in (("place","position"), ("completed","number_of_laps"), ("points","points")):
            value = row.get(column)
            try:
                if value and math.isfinite(float(value)):
                    d[key] = float(value)
            except ValueError:
                continue
        if row.get("gap_to_leader"):
            d["resultGap"] = row["gap_to_leader"]


def build(
    key,
    source,
    root=Path(__file__).parent / "data",
    *,
    report=lambda text, percent=None: None,
    inactive=None,
    session=None,
):
    title, track, length, drs, drivers, events, weather, end = source
    if not drivers or not end > 0:
        raise ValueError("No usable telemetry")
    out = root / key
    (out / "chunks").mkdir(parents=True, exist_ok=True)
    origin = (track.min(axis=0) + track.max(axis=0)) / 2
    track = track - origin
    tangent = np.roll(track, -1, axis=0) - np.roll(track, 1, axis=0)
    normals = np.column_stack((-tangent[:, 1], tangent[:, 0], np.zeros(len(track))))
    normals /= np.maximum(np.linalg.norm(normals, axis=1, keepdims=True), 1e-8)
    edges = np.flatnonzero(np.diff(np.r_[False, np.isin(drs, [10, 12, 14]), False]))
    zones = edges.reshape(-1, 2).tolist()
    raw = [prepare(d) for _, d, _ in drivers]
    for (meta, _, _), samples in zip(drivers, raw):
        meta.setdefault("lastTime", float(samples[-1, 0]))
    add_results([d[0] for d in drivers] + (inactive or []), session)
    championships = standings(session, key, [d[0] for d in drivers] + (inactive or []), report)
    # Each gap lookup uses sorted, contiguous views rather than copying the race.
    order_history = [np.array(driver.get("positions", [])) for driver, _, _ in drivers]
    ticks = math.ceil(end * HZ)
    count = math.ceil(ticks / SIZE)
    for n in range(count):
        if METER.get():
            METER.get().export(n, count)
        report(f"Writing replay {n + 1}/{count}", 66 + int(33 * n / count))
        times = np.arange(n * SIZE, min(ticks, (n + 1) * SIZE)) / HZ
        rows = []
        ranks = []
        for changes in order_history:
            if len(changes):
                idx = changes[:, 0].searchsorted(times, "right") - 1
                ranks.append(changes[np.maximum(0, idx), 1])
        for data, (_, _, windows) in zip(raw, drivers):
            r, valid = sample(data, times)
            r[:, :3] -= origin
            r[:, :3] = r[:, :3].round(2)
            r[:, 3] = r[:, 3].round(6)
            r[:, 4:] = r[:, 4:].round()
            pit = np.zeros(len(times), bool)
            stops = np.zeros(len(times), int)
            for a, b, *service in windows:
                pit |= (times >= a) & (times < b)
                if not service or service[0]:
                    stops += times >= a
            rows.append(np.column_stack((r, pit, stops, valid)))
        frames = rank_frames(rows, ranks, raw, times)
        save(out / "chunks" / f"chunk_{n}.json", frames)
    save(
        out / "manifest.json",
        {
            "id": key,
            "source": f"OpenF1 session {session}"
            if session
            else ("Synthetic" if key == "demo" else "FastF1"),
            "inactive": inactive or [],
            "championships": championships,
            "title": title,
            "duration": end,
            "ticks": ticks,
            "tickRate": HZ,
            "chunkSize": SECONDS,
            "chunkCount": count,
            "laps": round(max(d[-1, 4] for d in raw)),
            "track": track.round(2).tolist(),
            "normals": normals.round(5).tolist(),
            "drsZones": zones,
            "length": round(length),
            "drivers": [d[0] for d in drivers],
            "events": sorted(
                [e for e in events if np.isfinite(e[0]) and e[0] <= end],
                key=lambda e: e[0],
            ),
            "weather": [w for w in weather if np.isfinite(w[0])],
            "fields": [
                "x",
                "y",
                "z",
                "progress",
                "speed",
                "rpm",
                "throttle",
                "brake",
                "gear",
                "drs",
                "tyre",
                "age",
                "stint",
                "pit",
                "stops",
                "valid",
                "position",
                "interval",
                "gap",
            ],
        },
    )
    print(f"{key}: {count} chunks, {ticks} ticks")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--demo", action="store_true")
    p.add_argument("--year", type=int)
    p.add_argument("--round", type=int)
    p.add_argument(
        "--fastf1",
        action="store_true",
        help="Force the original FastF1 loader instead of OpenF1",
    )
    args = p.parse_args()
    if args.demo:
        build("demo", demo())
    elif args.year and args.round and 1 <= args.round <= 99:
        if args.fastf1 or args.year < 2023:
            build(f"{args.year}_{args.round:02}", real(args.year, args.round))
        else:
            from archive import race_data
            from open_data import resolve

            race = resolve(args.year, args.round)
            if not race:
                p.error("Completed race not found")
            data, inactive = race_data(race["session"], f"{args.year} {race['title']}")
            build(race["id"], data, inactive=inactive, session=race["session"])
    else:
        p.error("Specify --year YYYY --round N or --demo")
