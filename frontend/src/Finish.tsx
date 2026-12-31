import "./finish.css";
import { useState } from "react";
import type { Standing } from "./useRaceStream";
import type { Race, Frame, ResultDriver } from "./useRaceStream";
export { finishCount } from "./finishCount";
function gap(d: ResultDriver) {
  if (d.status !== "Finished") return d.status;
  if (d.place === 1) return "Winner";
  if (!d.resultGap) return "Finished";
  return Number.isFinite(+d.resultGap)
    ? "+" + Number(d.resultGap).toFixed(3) + " s"
    : d.resultGap;
}
function Championship({
  rows,
  drivers,
}: {
  rows?: Standing[];
  drivers: boolean;
}) {
  if (!rows?.length)
    return (
      <p className="noStandings">
        Championship standings are unavailable for this replay.
      </p>
    );
  return (
    <table className="champTable">
      <thead>
        <tr>
          <th>Pos</th>
          <th>{drivers ? "Driver" : "Constructor"}</th>
          {drivers && <th>Team</th>}
          <th>Race pts</th>
          <th>Gap</th>
          <th>Points</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => {
          const change =
            r.previous && r.previous > 0 ? r.previous - r.rank : null;
          const earned = r.before == null ? null : r.total - r.before;
          const movement =
            change === null
              ? "Previous position unavailable"
              : change === 0
                ? "Unchanged"
                : (change > 0 ? "Gained " : "Lost ") +
                  Math.abs(change) +
                  (Math.abs(change) === 1 ? " place" : " places");
          return (
            <tr key={r.rank}>
              <td>
                <span className="standingRank">{r.rank}</span>
                <sub
                  className={
                    change === null || change === 0
                      ? "steady"
                      : change > 0
                        ? "gained"
                        : "lost"
                  }
                  aria-label={movement}
                  title={movement}
                >
                  {change ? (change > 0 ? "▲" : "▼") + Math.abs(change) : "—"}
                </sub>
              </td>
              <td>
                <b style={{ borderLeft: "4px solid " + r.color }}>{r.label}</b>
              </td>
              {drivers && <td>{r.team ?? "—"}</td>}
              <td>{earned == null ? "—" : (earned > 0 ? "+" : "") + earned}</td>
              <td>{r.rank === 1 ? "—" : r.total - rows[0].total}</td>
              <td>
                <strong>{r.total}</strong>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
const tabs = ["Race results", "WDC", "WCC"];
export function Results({
  m,
  frame,
  back,
  review,
  restart,
}: {
  m: Race;
  frame?: Frame;
  back: () => void;
  review: () => void;
  restart: () => void;
}) {
  const [page, show] = useState(0);
  const ranked = m.drivers.some((d) => d.place != null);
  const rows = m.drivers.map((d, i) => ({
    ...d,
    place: ranked ? d.place : (frame?.[i][16] ?? d.positions?.at(-1)?.[1]),
  }));
  const all: ResultDriver[] = [...rows, ...(m.inactive ?? [])];
  all.sort(
    (a, b) =>
      (a.place ?? 999) - (b.place ?? 999) ||
      (b.completed ?? -1) - (a.completed ?? -1),
  );
  return (
    <div
      className="finishScreen"
      role="dialog"
      aria-label={tabs[page]}
      aria-modal="true"
    >
      <div className="finishCard">
        <div className="raceStripe" />
        <div className="resultTitle">
          <small>
            {page === 1
              ? "WORLD DRIVERS’ CHAMPIONSHIP"
              : page === 2
                ? "WORLD CONSTRUCTORS’ CHAMPIONSHIP"
                : ranked
                  ? "SESSION RESULTS"
                  : "REPLAY ORDER · ESTIMATED"}
          </small>
          <h1>{m.title}</h1>
        </div>
        <div
          className="resultTabs"
          role="group"
          aria-label="Results and standings"
        >
          {tabs.map((tab, i) => (
            <button key={tab} aria-pressed={i === page} onClick={() => show(i)}>
              {tab}
            </button>
          ))}
        </div>
        <div className="finishTable" key={page}>
          {page ? (
            <Championship
              drivers={page === 1}
              rows={
                page === 1 ? m.championships?.drivers : m.championships?.teams
              }
            />
          ) : (
            <table>
              <thead>
                <tr>
                  {["Pos", "Driver", "Team", "Laps", "Result", "Pts"].map(
                    (h) => (
                      <th key={h}>{h}</th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {all.map((d) => (
                  <tr key={d.code}>
                    <td>{d.place ?? "—"}</td>
                    <td>
                      <b style={{ borderLeft: "4px solid " + d.color }}>
                        {d.code}
                      </b>
                    </td>
                    <td>{d.team}</td>
                    <td>{d.completed ?? "—"}</td>
                    <td>{gap(d)}</td>
                    <td>{d.points ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <div className="resultButtons">
          <button onClick={back}>Race calendar</button>
          <button onClick={review}>Review finish</button>
          <button onClick={restart}>Replay start</button>
          {page < 2 && (
            <button autoFocus onClick={() => show(page + 1)}>
              Next · {tabs[page + 1]} →
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
export function Lights({ time, skip }: { time: number; skip: () => void }) {
  return (
    <div className="gridStart">
      <small>RACE START</small>
      <div className="gantry">
        {[1, 2, 3, 4, 5].map((i) => (
          <div key={i} className={time >= i ? "lit" : ""}>
            <i />
            <i />
            <i />
            <i />
          </div>
        ))}
      </div>
      <button onClick={skip}>Skip lights</button>
    </div>
  );
}
