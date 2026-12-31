import { useState, useEffect, lazy, Suspense } from "react";
import { get, type Race } from "./useRaceStream";
const Requests = lazy(() =>
  import("./Requests").then((m) => ({ default: m.Requests })),
);
const Credits = lazy(() =>
  import("./About").then((m) => ({ default: m.Credits })),
);
const tabs = ["Races", "On demand", "Vote", "Credits"];
function recordClick() {
  void fetch("/community/coffee", {
    method: "POST",
    headers: { "X-LapRewind": "library" },
    keepalive: true,
  }).catch(() => {});
}
type Entry = Pick<Race, "id" | "title" | "laps" | "duration"> & {
  cars: number;
  outline: string;
};
export function PublicLibrary({
  open,
  initialError,
}: {
  open: (m: Race) => void;
  initialError: string;
}) {
  const [page, view] = useState("Races");
  const [rows, set] = useState<Entry[] | undefined>(() => {
      const data = document.getElementById("race-catalog")?.textContent;
      return data ? JSON.parse(data) : undefined;
    }),
    [error, fail] = useState(initialError);
  const [q, query] = useState(""),
    [year, season] = useState(""),
    [limit, show] = useState(12),
    [busy, load] = useState("");
  useEffect(() => {
    if (!rows)
      get<Entry[]>("/catalog")
        .then(set)
        .catch(() =>
          fail("Could not load the race library. Refresh to retry."),
        );
  }, []);
  const filtered = rows?.filter(
    (r) =>
      r.id.startsWith(year) &&
      r.title.toLowerCase().includes(q.toLowerCase().trim()),
  );
  async function play(id: string) {
    load(id);
    fail("");
    try {
      const race = await get<Race>("/race/" + id + "/manifest");
      history.replaceState(null, "", "?race=" + id);
      open(race);
    } catch {
      load("");
      fail("Could not load that replay. Please retry.");
    }
  }
  return (
    <div className="hub publicHub">
      <nav>
        <strong>
          <i className="slashes" />
          LAP<em>REWIND</em>
        </strong>
        <div className="publicLinks">
          {tabs.map((t) => (
            <button key={t} aria-pressed={page === t} onClick={() => view(t)}>
              {t}
            </button>
          ))}
          <a href="https://github.com/Naman-Vasudev/LapRewind" target="_blank" rel="noopener noreferrer">GitHub</a>
        </div>
        <a
          onClick={recordClick}
          onAuxClick={(e) => {
            if (e.button === 1) recordClick();
          }}
          className="publicCoffee"
          href="https://buymeacoffee.com/naman_v"
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Buy me a coffee (opens in a new tab)"
        >
          Buy me a coffee
        </a>
      </nav>
      {page === "Races" ? (
        <>
          <div className="intro">
            <h1>Instant replays</h1>
            <div className="tools">
              <input
                aria-label="Search races"
                type="search"
                placeholder="Search races"
                value={q}
                onChange={(e) => {
                  query(e.target.value);
                  show(12);
                }}
              />
              <select
                aria-label="Season"
                value={year}
                onChange={(e) => {
                  season(e.target.value);
                  show(12);
                }}
              >
                <option value="">All seasons</option>
                {Array.from({length: new Date().getFullYear()-2017}, (_,i)=> new Date().getFullYear()-i).map(
                  (y) => (
                    <option key={y}>{y}</option>
                  ),
                )}
              </select>
            </div>
          </div>
          {error && <p role="alert">{error}</p>}
          {!rows && !error && <p>Loading races…</p>}
          {year && Number(year)<2023 ? <p>FastF1 support for 2018–2022 is in development. Coming soon.</p> : filtered?.length === 0 && (
            <p>No matching instant replays. Try another season or check on demand.</p>
          )}
          <div className="publicGrid">
            {filtered?.slice(0, limit).map((r) => (
              <button key={r.id} disabled={!!busy} onClick={() => play(r.id)}>
                <small>
                  {r.id.replace("_", "  /  ROUND ")} · {r.cars} CARS
                </small>
                <svg viewBox="0 0 300 130" aria-hidden="true">
                  <polyline
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="3"
                    strokeLinejoin="round"
                    points={r.outline}
                  />
                </svg>
                <strong>{r.title.slice(5)}</strong>
                <span>
                  {r.laps} laps · {Math.round(r.duration / 60)} min{" "}
                  <b>{busy === r.id ? "Loading…" : "Watch now"}</b>
                </span>
              </button>
            ))}
          </div>
          {filtered && filtered.length > limit && (
            <button onClick={() => show(limit + 12)}>Show more races</button>
          )}
          {(!year || Number(year)>=2023) && <button className="requestLink" onClick={() => view("On demand")}>
            More races on demand · Allow several minutes
          </button>}
        </>
      ) : (
        <Suspense fallback={<p>Loading…</p>}>
          {page === "Vote" || page === "On demand" ? (
            <Requests key={page} year={Number(year)>=2023?year:""} open={page==="Vote"?undefined:open} />
          ) : (
            <Credits />
          )}
        </Suspense>
      )}
      <p className="legal">
        Independent fan project. Unaffiliated with Formula 1, the FIA or teams.
        Reconstructed from <a href="https://openf1.org/">OpenF1</a> data.
        Positions and gaps are approximate. Engine sound and commentary are
        generated. We use Cloudflare Web Analytics and count coffee link clicks
        in aggregate.
      </p>
    </div>
  );
}
import "./community.css";

