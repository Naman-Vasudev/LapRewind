from pathlib import Path

import numpy as np
import pandas as pd

FLAGS = {
    "1": "GREEN",
    "2": "YELLOW",
    "4": "SAFETY CAR",
    "5": "RED FLAG",
    "6": "VSC",
    "7": "VSC ENDING",
}


def pits(entries, exits, end):
    exits = sorted(x for x in exits if np.isfinite(x))
    return [
        (a, next((b for b in exits if b > a), end)) for a in entries if np.isfinite(a)
    ]


def real(year, rnd):
    import fastf1

    cache = Path(__file__).parent / "cache"
    cache.mkdir(exist_ok=True)
    if hasattr(fastf1.Cache, "configure"):
        fastf1.Cache.configure(cache_dir=str(cache))
    else:
        fastf1.Cache.enable_cache(str(cache))
    session = fastf1.get_session(year, rnd, "R")
    session.load(telemetry=True, weather=True)
    try:
        from fastf1.exceptions import DataNotLoadedError
    except ImportError:
        from fastf1.core import DataNotLoadedError

    try:
        laps = session.laps
    except DataNotLoadedError:
        raise SystemExit(
            "FastF1 returned no laps. Check session availability, network and FastF1 login, then retry."
        ) from None

    def optional(name):
        try:
            return getattr(session, name).itertuples()
        except DataNotLoadedError:
            return ()

    ref = laps.pick_fastest()
    tel = ref.get_telemetry().dropna(subset=["X", "Y", "Z", "Distance"])
    track = tel[["X", "Y", "Z"]].to_numpy(float) / 10
    length = float(tel.Distance.max())
    start = laps.LapStartTime.min()
    end = (laps.Time.max() - start).total_seconds()

    def sec(value):
        if pd.isna(value):
            return np.nan
        if isinstance(value, pd.Timestamp):
            value = value - session.t0_date
        return (value - start).total_seconds()

    events, drivers, weather = [], [], []
    for row in optional("track_status"):
        events.append(
            [sec(row.Time), "flag", FLAGS.get(str(row.Status), str(row.Status))]
        )
    for row in optional("race_control_messages"):
        events.append([sec(row.Time), "control", str(row.Message)])
    for row in optional("weather_data"):
        weather.append(
            [
                sec(row.Time),
                *[
                    None if pd.isna(v) else round(float(v), 1)
                    for v in (
                        row.AirTemp,
                        row.TrackTemp,
                        row.Rainfall,
                        row.Humidity,
                        row.WindSpeed,
                        row.WindDirection,
                    )
                ],
            ]
        )
    for number in session.drivers:
        info = session.get_driver(number)
        code = info.Abbreviation
        rows = laps[laps.Driver == code].sort_values("LapNumber")
        windows = pits(rows.PitInTime.map(sec), rows.PitOutTime.map(sec), end)
        for a, b in windows:
            events.append([a, "pit", f"{code} PIT IN"])
            if b < end:
                events.append([b, "pit", f"{code} PIT OUT"])
        samples = []
        for _, lap in rows.iterlaps():
            if pd.isna(lap.LapStartTime) or pd.isna(lap.Time):
                continue
            try:
                data = lap.get_telemetry().dropna(
                    subset=["Distance", "X", "Y", "Z", "Speed"]
                )
            except (ValueError, KeyError, IndexError) as exc:
                print(code, lap.LapNumber, exc)
                continue
            if len(data) < 2 or data.Distance.iloc[-1] <= 0:
                continue
            t = (data.SessionTime - start).dt.total_seconds().to_numpy()
            progress = (
                lap.LapNumber - 1 + data.Distance.to_numpy() / data.Distance.iloc[-1]
            )
            compound = str(lap.Compound).upper()
            tyre = {"SOFT": 1, "MEDIUM": 2, "HARD": 3, "INTERMEDIATE": 4, "WET": 5}.get(
                compound, 0
            )
            samples.append(
                np.column_stack(
                    (
                        t,
                        data[["X", "Y", "Z"]].to_numpy() / 10,
                        progress,
                        data[["Speed", "RPM", "Throttle", "Brake", "nGear", "DRS"]]
                        .fillna(0)
                        .to_numpy(float),
                        np.tile(
                            [
                                tyre,
                                np.nan_to_num(lap.TyreLife),
                                np.nan_to_num(lap.Stint),
                            ],
                            (len(t), 1),
                        ),
                    )
                )
            )
            for i in range(1, 4):
                duration = lap.get(f"Sector{i}Time")
                when = sec(lap.get(f"Sector{i}SessionTime"))
                if pd.notna(duration) and np.isfinite(when):
                    events.append(
                        [when, "sector", code, i, round(duration.total_seconds(), 3)]
                    )
        if samples:
            color = str(info.TeamColor)
            drivers.append(
                (
                    {
                        "code": code,
                        "team": str(info.TeamName),
                        "color": "#" + (color if len(color) == 6 else "cccccc"),
                        "status": str(info.Status),
                        "place": int(info.Position) if pd.notna(info.Position) else None,
                    },
                    np.concatenate(samples),
                    windows,
                )
            )
    return (
        f"{year} {session.event.EventName}",
        track,
        length,
        tel.DRS.to_numpy(),
        drivers,
        events,
        weather,
        end,
    )


def demo():
    angle = np.linspace(0, 2 * np.pi, 1000, endpoint=False)
    track = np.column_stack(
        (
            480 * np.cos(angle) + 180 * np.sin(2 * angle),
            310 * np.sin(angle) + 85 * np.sin(4 * angle),
            12 * np.sin(3 * angle),
        )
    )
    dist = np.r_[0, np.linalg.norm(np.diff(track, axis=0), axis=1).cumsum()]
    length = dist[-1]
    drs = np.where((angle > 2.4) & (angle < 3.2), 12, 0)
    drivers = []
    events = [
        [0, "flag", "GREEN"],
        [38, "flag", "YELLOW"],
        [45, "flag", "VSC"],
        [57, "flag", "GREEN"],
        [68, "control", "DRS ENABLED"],
        [93, "pit", "SOL PIT IN"],
        [110, "pit", "SOL PIT OUT"],
    ]
    t = np.arange(0, 180.1, 0.2)
    for i, code in enumerate(["VEX", "SOL", "KAI", "RIO", "FOX", "LYN", "ASH", "NOV"]):
        p = (t - i * 1.2 - 0.45 * np.sin(t / 3 + i) - np.clip(t - 45, 0, 12) * 0.5) / 58
        if i == 1:
            p -= np.clip(t - 93, 0, 17) * 0.65 / 58
        x, y, z = (np.interp(p % 1 * length, dist, c) for c in track.T)
        speed = np.gradient(p, t) * length * 3.6
        data = np.column_stack(
            (
                t,
                x,
                y,
                z,
                p,
                speed,
                speed * 27 + 4200,
                50 + 49 * np.sin(t + i),
                np.sin(t + i) < -0.7,
                np.clip(speed // 40, 1, 8),
                drs[np.searchsorted(dist, p % 1 * length)],
                np.where((i == 1) & (t >= 110), 3, i % 3 + 1),
                np.maximum(1, np.floor(p) + 1 - ((i == 1) & (t >= 110))),
                1 + ((i == 1) & (t >= 110)),
            )
        )
        previous = 0
        for sector in range(1, 10):
            crossed = np.flatnonzero(p >= sector / 3)
            if len(crossed):
                when = float(t[crossed[0]])
                events.append(
                    [
                        when,
                        "sector",
                        code,
                        (sector - 1) % 3 + 1,
                        round(when - previous, 3),
                    ]
                )
                previous = when
        drivers.append(
            (
                {
                    "code": code,
                    "team": ["Vector", "Solstice", "Orion", "Nova"][i // 2],
                    "color": ["#ff454e", "#21e6bb", "#ff9922", "#608cff"][i // 2],
                    "status": "Finished",
                },
                data,
                [(93, 110)] if i == 1 else [],
            )
        )
    return (
        "LapRewind Circuit · Synthetic demo",
        track,
        length,
        drs,
        drivers,
        events,
        [[0, 24, 37, 0, 50, 2, 90]],
        180,
    )
