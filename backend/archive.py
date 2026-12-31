"""Map public historical race data into the shared replay exporter."""

from concurrent.futures import ThreadPoolExecutor, as_completed
from contextvars import copy_context

import numpy as np
import pandas as pd
from scipy.spatial import cKDTree

from transfer import METER
from open_data import ROOT, CURRENT, REPORT, read

COMPOUND = {"SOFT": 1, "MEDIUM": 2, "HARD": 3, "INTERMEDIATE": 4, "WET": 5}


def seconds(dates, start):
    return (pd.to_datetime(dates, utc=True, format="mixed") - start).dt.total_seconds()


def channel(name, number, start):
    df = read(name, number, optional=True)
    if df.empty:
        return df
    df["t"] = seconds(df.date, start)
    return df[df.t >= -2].sort_values("t").drop_duplicates("t", keep="last")


def interpolate(t, df, names):
    return np.column_stack([np.interp(t, df.t, df[key]) for key in names])


def driver_data(number, laps, stints, start, end):
    car = channel("car_data", number, start)
    loc = channel("location", number, start)
    if car.empty or loc.empty:
        return None
    loc = loc[(loc.x != 0) | (loc.y != 0)]
    if loc.empty and not car.empty and car.speed.max() == 0:
        return None
    if loc.empty:
        return None
    # Stop incomplete laps at the final recorded movement, including first-lap retirements.
    last = laps.iloc[-1]
    finish = last.t + last.lap_duration
    if pd.isna(finish):
        moving = car[(car.speed > 3) & (car.t <= end)]
        if moving.empty:
            return None
        finish = min(moving.t.max(), loc.t.max(), end)
    finish = min(end, finish)
    t = np.unique(
        np.r_[0.0, car.t.to_numpy(), loc.t.to_numpy(), laps.t.to_numpy(), finish]
    )
    t = t[(t >= 0) & (t <= finish)]
    if len(t) < 2:
        return None
    xyz = interpolate(t, loc, ["x", "y", "z"]) / 10
    for name in ["drs", "brake", "n_gear", "rpm", "speed", "throttle"]:
        if name not in car:
            car[name] = 0
        car[name] = car[name].fillna(0)
    analog = interpolate(t, car, ["speed", "rpm", "throttle"])
    analog[:, 2] = np.clip(analog[:, 2], 0, 100)
    idx = np.maximum(0, car.t.to_numpy().searchsorted(t, "right") - 1)
    discrete = car[["brake", "n_gear", "drs"]].to_numpy(float)[idx]
    discrete[:, 0] = discrete[:, 0] > 0
    # Integrate speed, then anchor distance to each measured lap crossing.
    distance = np.r_[0, np.cumsum(np.diff(t) * (analog[1:, 0] + analog[:-1, 0]) / 7.2)]
    boundaries = laps.t.to_numpy()
    base = np.interp(boundaries, t, distance)
    lengths = np.diff(np.r_[base, distance[-1]])
    if pd.isna(last.lap_duration):
        lengths[-1] = max(5300.0, lengths[-1] + 1)
    lap_idx = np.maximum(0, boundaries.searchsorted(t, "right") - 1)
    lap_no = laps.lap_number.to_numpy()[lap_idx]
    progress = lap_no - 1 + (distance - base[lap_idx]) / np.maximum(lengths[lap_idx], 1)
    tyre = np.zeros((len(t), 3))
    for stint in stints.itertuples():
        mask = lap_no >= stint.lap_start
        tyre[mask, 0] = COMPOUND.get(stint.compound, 0)
        tyre[mask, 1] = (
            lap_no[mask] - stint.lap_start + 1 + np.nan_to_num(stint.tyre_age_at_start)
        )
        tyre[mask, 2] = stint.stint_number
    return np.column_stack((t, xyz, progress, analog, discrete, tyre))


def race_data(key, title, report=lambda text, percent=None: None):
    session = CURRENT.set(key)
    log = REPORT.set(report)
    try:
        return collect(title)
    finally:
        CURRENT.reset(session)
        REPORT.reset(log)


def optional(name, columns):
    df = read(name, optional=True)
    for c in columns.split():
        if c not in df:
            df[c] = np.nan
    return df


def parallel_drivers(tasks, start, end):
    """Overlap HTTP waits and array work while preserving caller context and order."""
    report = REPORT.get()
    report(f"Telemetry - 0/{len(tasks)} drivers", 12)
    pool = ThreadPoolExecutor(max_workers=4, thread_name_prefix="telemetry")
    futures = {}
    values = {}
    try:
        for number, rows, tyres in tasks:
            report(None)
            future = pool.submit(
                copy_context().run, driver_data, number, rows, tyres, start, end
            )
            futures[future] = number
        for count, future in enumerate(as_completed(futures), 1):
            number = futures[future]
            values[number] = future.result()
            report(
                f"Telemetry - {count}/{len(tasks)} complete - car {number}",
                12 + round(52 * count / len(tasks)),
            )
    finally:
        pool.shutdown(wait=True, cancel_futures=True)
    return values


def collect(title):
    report = REPORT.get()
    report("Loading lap timing", 2)
    laps = read("laps")
    start = pd.to_datetime(
        laps.loc[laps.lap_number == 1, "date_start"], utc=True, format="mixed"
    ).min()
    laps["t"] = seconds(laps.date_start, start)
    laps = laps.dropna(subset=["t"]).sort_values("t")
    # Exclude the winner's post-chequered out-lap.
    laps = laps[
        laps.lap_number <= laps.loc[laps.lap_duration.notna(), "lap_number"].max()
    ]
    end = float((laps.t + laps.lap_duration).max())
    if not np.isfinite(end) or end <= 0:
        raise ValueError("Lap times are incomplete. Try again later.")
    drivers = []
    inactive = []
    report("Loading race control and weather", 5)
    events = [[0, "flag", "GREEN"]]
    for row in optional("race_control", "date message scope flag").itertuples():
        t = (pd.Timestamp(row.date) - start).total_seconds()
        if not 0 <= t <= end:
            continue
        events.append([t, "control", row.message])
        if pd.isna(row.message):
            events.pop()
            continue
        if row.message in ("VIRTUAL SAFETY CAR DEPLOYED", "VSC DEPLOYED"):
            events.append([t, "flag", "VSC"])
        elif row.message in ("VIRTUAL SAFETY CAR ENDING", "VSC ENDING"):
            events.append([t, "flag", "VSC ENDING"])
        elif row.message == "SAFETY CAR DEPLOYED":
            events.append([t, "flag", "SAFETY CAR"])
        elif row.scope == "Track" and pd.notna(row.flag):
            events.append([t, "flag", "GREEN" if row.flag == "CLEAR" else row.flag])
    weather = optional(
        "weather",
        "date air_temperature track_temperature rainfall humidity wind_speed wind_direction",
    )
    weather["t"] = seconds(weather.date, start)
    weather = (
        weather[
            [
                "t",
                "air_temperature",
                "track_temperature",
                "rainfall",
                "humidity",
                "wind_speed",
                "wind_direction",
            ]
        ]
        .dropna()
        .to_numpy()
        .tolist()
    )
    report("Loading pit stops, tyres and results", 9)
    stops = optional("pit", "date driver_number stop_duration")
    if "lane_duration" not in stops:
        stops["lane_duration"] = stops.get("pit_duration", np.nan)
    stops["t"] = seconds(stops.date, start)
    stints = optional(
        "stints", "stint_number driver_number tyre_age_at_start"
    ).sort_values("stint_number")
    positions = optional("position", "date driver_number position")
    positions["t"] = seconds(positions.date, start)
    positions = positions.sort_values("t")
    results = optional("session_result", "driver_number dns dnf dsq")
    entries = read("drivers").drop_duplicates("driver_number")
    pending = []
    tasks = []
    for info in entries.itertuples():
        no = info.driver_number
        code = str(info.name_acronym) if pd.notna(info.name_acronym) else str(no)
        meta = {
            "code": code,
            "number": int(no),
            "name": str(info.full_name),
            "team": str(info.team_name),
            "color": "#"
            + (str(info.team_colour) if len(str(info.team_colour)) == 6 else "b4bbcd"),
        }
        result = results[results.driver_number == no]

        def marked(key, result=result):
            return not result.empty and str(result.iloc[0][key]).lower() in (
                "true",
                "1",
                "1.0",
            )

        rows = laps[laps.driver_number == no]
        if marked("dns") or rows.empty:
            inactive.append({**meta, "status": "DNS" if marked("dns") else "NO DATA"})
            continue
        tasks.append((no, rows, stints[stints.driver_number == no]))
        pending.append(
            (no, code, meta, rows, result.empty, marked("dnf"), marked("dsq"))
        )

    if METER.get():
        missing = sum(
            not (ROOT / str(CURRENT.get()) / f"{name}{number}.csv").exists()
            for number, _, _ in tasks
            for name in ("car_data", "location")
        )
        METER.get().plan(missing, int(np.ceil(end / 20)))
    telemetry = parallel_drivers(tasks, start, end)
    for no, code, meta, rows, no_result, dnf, dsq in pending:
        report(None)
        raw = telemetry[no]
        if raw is None:
            inactive.append({**meta, "status": "NO DATA"})
            continue
        windows = []
        for pit in stops[stops.driver_number == no].itertuples():
            a, b = pit.t - pit.lane_duration, pit.t
            if np.isfinite(a) and 0 <= a < b:
                windows.append((a, b, pd.notna(pit.stop_duration)))
                events.extend(
                    [[a, "pit", code + " PIT IN"], [b, "pit", code + " PIT OUT"]]
                )
        for lap in rows.itertuples():
            t = lap.t
            for i in range(1, 4):
                duration = getattr(lap, f"duration_sector_{i}")
                if pd.isna(duration):
                    break
                t += duration
                events.append([t, "sector", code, i, duration])
        history = (
            positions[positions.driver_number == no][["t", "position"]]
            .dropna()
            .to_numpy()
            .tolist()
        )
        retired = dnf or (no_result and pd.isna(rows.iloc[-1].lap_duration))
        meta.update(
            positions=history,
            status="DSQ" if dsq else "Retired" if retired else "Finished",
            lastTime=float(raw[-1, 0]),
        )
        if retired:
            events.append([float(raw[-1, 0]), "retirement", code])
        drivers.append((meta, raw, windows))
    if not drivers:
        raise ValueError("No usable position and car data available for this race.")
    report("Reconstructing circuit", 65)
    running = {d[0]["number"] for d in drivers}
    for best in (
        laps[laps.driver_number.isin(running)]
        .dropna(subset=["lap_duration"])
        .sort_values("lap_duration")
        .itertuples()
    ):
        loc = channel("location", int(best.driver_number), start)
        ref = loc[
            (loc.t >= best.t)
            & (loc.t < best.t + best.lap_duration)
            & ((loc.x != 0) | (loc.y != 0))
        ]
        track = ref[["x", "y", "z"]].dropna().to_numpy(float) / 10
        if len(track) > 40:
            length = np.linalg.norm(np.diff(track, axis=0), axis=1).sum()
            break
    else:
        raise ValueError("No complete reference lap")
    fastest_events(laps, events)
    # The fastest lap can have no DRS. Pool actual activations across the field.
    points = np.concatenate(
        [raw[np.isin(raw[:, 10], [10, 12, 14]), 1:3] for _, raw, _ in drivers]
    )
    distances, nearest = cKDTree(track[:, :2]).query(points)
    hits = np.bincount(nearest[distances < 20], minlength=len(track))
    drs = np.where(hits >= 5, 12, 0)
    drivers.sort(
        key=lambda d: next((v for t, v in reversed(d[0]["positions"]) if t <= 0), 99)
    )
    return (
        title,
        track,
        length,
        drs,
        drivers,
        events,
        weather,
        end,
    ), inactive


def fastest_events(laps, events):
    valid = laps.dropna(subset=["lap_duration"])
    best = float("inf")
    for lap in (
        valid.assign(finish=valid.t + valid.lap_duration)
        .sort_values("finish")
        .itertuples()
    ):
        if lap.lap_number > 1 and 0 < lap.lap_duration < best:
            best = lap.lap_duration
            events.append([lap.finish, "fastest", str(best)])
