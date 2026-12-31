import { useMemo, useState } from "react";
import type { Stream } from "./useRaceStream";
export function Tools({
  s,
  selected,
  select,
}: {
  s: Stream;
  selected: number;
  select: (i: number) => void;
}) {
  const { m } = s,
    d = m.drivers,
    f = s.frame();
  const [panel, set] = useState(""),
    [other, pick] = useState(1),
    [url, share] = useState("");
  const rival = other === selected ? (selected + 1) % d.length : other;
  const moments = useMemo(() => {
    const rows: [number, string, number][] = m.events
      .filter(([t, k]) => t >= 0 && t <= m.duration && k !== "sector")
      .map(([t, k, v]) => [t, k.toUpperCase() + " / " + v, -1]);
    d.forEach(({ positions, code }, i) =>
      positions?.forEach(([t, p], j) => {
        if (j && t > 0 && t <= m.duration && positions[j - 1][1] > p)
          rows.push([t, code + " gains P" + p, i]);
      }),
    );
    return rows.sort((a, b) => a[0] - b[0]);
  }, [m]);
  const close = d
    .map((_, i) => i)
    .filter((i) => {
      const r = f?.[i];
      return (
        r?.[15] &&
        !r[13] &&
        r[16] > 1 &&
        r[17] != null &&
        r[17] > 0 &&
        r[17] <= 1 &&
        f?.some((a) => a[15] && !a[13] && a[16] === r[16] - 1)
      );
    });
  const tabs = ["Compare", "Highlights", "Battles"];
  return (
    <>
      {tabs.map((k) => (
        <button
          key={k}
          className={panel === k ? "active" : ""}
          onClick={() => set(panel === k ? "" : k)}
        >
          {k}
        </button>
      ))}
      <button
        onClick={() => {
          const u = new URL(location.pathname, location.origin);
          u.search = new URLSearchParams({
            race: m.id,
            driver: d[selected].code,
            t: s.time.toFixed(2),
          }).toString();
          share(u.href);
          set("Share");
          navigator.clipboard?.writeText(u.href).catch(() => {});
        }}
      >
        Share
      </button>
      {panel && (
        <div className="analysisBox">
          <button style={{ float: "right" }} onClick={() => set("")}>
            Close
          </button>
          <h3>{panel}</h3>
          {panel === "Share" && (
            <>
              <p>
                Anyone with access to this server and replay can open this
                moment.
              </p>
              <a href={url}>{url}</a>
            </>
          )}
          {panel === "Compare" && (
            <>
              {d[selected].code} vs{" "}
              <select
                aria-label="Compare driver"
                value={rival}
                onChange={(e) => pick(+e.target.value)}
              >
                {d.map(
                  (v, i) =>
                    i !== selected && (
                      <option key={i} value={i}>
                        {v.code}
                      </option>
                    ),
                )}
              </select>
              {[
                "Speed km/h",
                "RPM",
                "Throttle %",
                "Brake",
                "Gear",
                "DRS",
                "Tyre",
                "Tyre age",
                "Stint",
                "In pit",
                "Stops",
              ].map((label, k) => (
                <div className="metric" key={k}>
                  <b>{label}</b>
                  {[selected, rival].map((i) => {
                    const r = f?.[i],
                      v = r?.[k + 4];
                    return (
                      <b key={i} style={{ color: d[i].color }}>
                        {!r?.[15] || v == null
                          ? "—"
                          : k === 6
                            ? ["—", "Soft", "Medium", "Hard", "Inter", "Wet"][v]
                            : k === 5
                              ? [10, 12, 14].includes(v)
                                ? "Open"
                                : "Closed"
                              : k === 3 || k === 9
                                ? v
                                  ? "Yes"
                                  : "No"
                                : v}
                      </b>
                    );
                  })}
                </div>
              ))}
            </>
          )}
          {panel === "Highlights" &&
            moments.map(([t, label, i], j) => (
              <button
                key={j}
                onClick={() => {
                  if (i >= 0) select(i);
                  s.seek(Math.max(0, t - 3));
                  set("");
                }}
              >
                {Math.floor(t / 60)}:
                {String(Math.floor(t % 60)).padStart(2, "0")} &nbsp; {label}
              </button>
            ))}
          {panel === "Battles" && (
            <>
              <p>Within one second of the car ahead · {close.length} now</p>
              {close.map((i) => {
                const r = f![i],
                  a = f!.findIndex((v) => v[16] === r[16] - 1);
                return (
                  <button
                    key={i}
                    onClick={() => {
                      select(i);
                      pick(a);
                      set("Compare");
                    }}
                  >
                    {d[i].code} behind {d[a].code} +{r[17].toFixed(3)}s
                  </button>
                );
              })}
            </>
          )}
        </div>
      )}
    </>
  );
}
