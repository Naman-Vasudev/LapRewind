import { useState, useEffect } from "react";
import { api, get, type Race } from "./useRaceStream";

type Round = {
  id: string;
  round: number;
  title: string;
  circuit: string;
  country: string;
  code: string;
  date: string;
  available: boolean;
};
const flags: Record<string, string> = {
  BRN: "bh",
  AUT: "at",
  AUS: "au",
  ESP: "es",
  HUN: "hu",
  JPN: "jp",
  SGP: "sg",
  CHN: "cn",
  USA: "us",
  BEL: "be",
  KSA: "sa",
  BRA: "br",
  NED: "nl",
  MEX: "mx",
  MON: "mc",
  GBR: "gb",
  ITA: "it",
  CAN: "ca",
  UAE: "ae",
  QAT: "qa",
  AZE: "az",
};
function bytes(n: number) {
  if (n >= 1e6) return (n / 1e6).toFixed(2) + " MB";
  if (n >= 1000) return (n / 1000).toFixed(1) + " KB";
  return n + " B";
}
function eta(t?: number | null) {
  if (!t) return "Estimating...";
  return "~ " + (t >= 60 ? Math.floor(t / 60) + "m " : "") + (t % 60) + "s";
}
type Job = {
  phase?: string;
  bytesPerSecond?: number;
  etaSeconds?: number | null;
  downloadedBytes?: number;
  state: string;
  message: string;
  percent: number;
  id: string;
};
export function Launcher({
  open,
  initialError,
}: {
  open: (m: Race) => void;
  initialError: string;
}) {
  const [support, setSupport] = useState(false);
  const [library, viewLibrary] = useState(false);
  const latest = new Date().getFullYear();
  const [year, season] = useState(
    Number(localStorage.getItem("laprewind.year")) || latest,
  );
  const [rounds, setRounds] = useState<Round[]>([]),
    [saved, setSaved] = useState<Race[]>([]);
  const [job, setJob] = useState<Job>(),
    [error, fail] = useState(initialError),
    [pending, setPending] = useState(false);
  const [query, search] = useState(""),
    [loading, load] = useState(true),
    [refresh, retry] = useState(0);
  const busy = job?.state === "running";
  useEffect(() => {
    const ctrl = new AbortController();
    load(true);
    get<Round[]>(
      "/calendar/" + year + (refresh ? "?refresh=true" : ""),
      ctrl.signal,
    )
      .then(setRounds)
      .catch((e) => {
        if (!ctrl.signal.aborted)
          fail("Calendar unavailable. Check your connection and refresh. " + e);
      })
      .finally(() => {
        if (!ctrl.signal.aborted) load(false);
      });
    return () => ctrl.abort();
  }, [year, refresh]);
  useEffect(() => {
    let stop = false;
    async function poll() {
      try {
        const j = await get<Job>("/import");
        if (!stop) setJob(j);
      } catch {
        if (!stop)
          fail(
            "Preview API unavailable. Double-click start.pyw and open port 8018.",
          );
      }
    }
    poll();
    const id = setInterval(poll, 1000);
    return () => {
      stop = true;
      clearInterval(id);
    };
  }, []);
  useEffect(() => {
    get<Race[]>("/races")
      .then(setSaved)
      .catch((e) => fail(String(e)));
  }, [job?.state, job?.id]);
  async function run(r?: Round) {
    setPending(true);
    fail("");
    try {
      const res = await fetch(
        api + "/import" + (r ? "/" + year + "/" + r.round : ""),
        { method: r ? "POST" : "DELETE", headers: { "X-LapRewind": "launcher" } },
      );
      const data = await res.json();
      if (!res.ok) throw Error(data.detail);
      setJob(data);
    } catch (e) {
      fail(String(e));
    } finally {
      setPending(false);
    }
  }
  function play(id: string) {
    get<Race>("/race/" + id + "/manifest")
      .then((m) => {
        history.replaceState(null, "", "?race=" + id);
        open(m);
      })
      .catch((e) => fail(String(e)));
  }
  const visible = rounds.filter((r) =>
    (r.title + " " + r.country + " " + r.circuit + " " + r.round)
      .toLowerCase()
      .includes(query.toLowerCase()),
  );
  return (
    <div className="hub">
      <nav>
        <strong>
          <i className="slashes" />
          LAP<em>REWIND</em>
        </strong>
        <div className="tabs">
          <button aria-pressed={!library} onClick={() => viewLibrary(false)}>
            Calendar
          </button>
          <button aria-pressed={library} onClick={() => viewLibrary(true)}>
            Saved replays <small>{saved.length}</small>
          </button>
        </div>
        <button className="coffee" onClick={() => setSupport(true)}>
          &#9749; Buy me a coffee <small>SOON</small>
        </button>
      </nav>
      <div className="intro">
        <div>
          <small>V0.1.0 RC6 &nbsp; / &nbsp; COMPLETED RACES ONLY</small>
          <h1>{library ? "Saved replays" : "Race calendar"}</h1>
        </div>
        {!library && (
          <div className="tools">
            <input
              type="search"
              aria-label="Search rounds"
              placeholder="Search race or circuit"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            <button
              title="Refresh calendar"
              aria-label="Refresh"
              disabled={loading || busy}
              onClick={() => {
                fail("");
                retry(refresh + 1);
              }}
            >
              &#8635;
            </button>
            <select
              aria-label="Season"
              value={year}
              onChange={(e) => {
                season(+e.target.value);
                localStorage.setItem("laprewind.year", e.target.value);
                setRounds([]);
                fail("");
                retry(0);
                search("");
              }}
            >
              {Array.from({ length: latest - 2022 }, (_, i) => (
                <option key={i}>{latest - i}</option>
              ))}
            </select>
          </div>
        )}
      </div>
      {job && job.state !== "idle" && (
        <div className="job" role="status">
          <div>
            <b>
              {job.id.replace("_", " · R")}　{job.message}
            </b>
            {busy && (
              <>
                <div className="stats">
                  <span>
                    {job.phase ?? "Preparing"} <strong>{job.percent}%</strong>
                  </span>
                  <span>
                    Download{" "}
                    <strong>
                      {job.phase === "Exporting" || job.phase === "Processing"
                        ? "Complete"
                        : bytes(job.bytesPerSecond ?? 0) + "/s"}
                    </strong>
                  </span>
                  <span>
                    Transferred{" "}
                    <strong>{bytes(job.downloadedBytes ?? 0)}</strong>
                  </span>
                  <span>
                    Remaining{" "}
                    <strong>
                      {job.phase === "Preparing"
                        ? "Checking files"
                        : job.phase === "Downloading" && !job.etaSeconds
                          ? "Measuring transfer"
                          : eta(job.etaSeconds)}
                    </strong>
                  </span>
                </div>
                {job.phase === "Preparing" && (
                  <p>
                    Loading race details. The time estimate starts after two
                    telemetry files. Speed includes pauses between requests.
                  </p>
                )}
                <progress value={job.percent} max="100" />
              </>
            )}
          </div>
          {busy ? (
            <button disabled={pending} onClick={() => run()}>
              Cancel
            </button>
          ) : job.state === "ready" ? (
            <button onClick={() => play(job.id)}>Play race →</button>
          ) : null}
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {support && (
        <div
          className="supportBox"
          role="dialog"
          aria-label="Support LapRewind"
        >
          <button onClick={() => setSupport(false)}>Close</button>
          <h2>Support LapRewind</h2>
          <p>
            Built by a fan, for fans. Optional contributions will help cover
            hosting and development. Replays stay free.
          </p>
          <strong>Coming soon &middot; Payments are disabled</strong>
        </div>
      )}
      {!library &&
        !query &&
        saved.some((m) => m.id === "demo") &&
        !saved.some((m) => m.id !== "demo") && (
          <button className="readyRace" onClick={() => play("demo")}>
            Try the offline demo &rarr;
          </button>
        )}
      {!library && saved.some((m) => m.id !== "demo") && !query && (
        <button
          className="readyRace"
          onClick={() => play(saved.find((m) => m.id !== "demo")!.id)}
        >
          Play now &nbsp; / &nbsp; {saved.find((m) => m.id !== "demo")?.title}{" "}
          &nbsp; &rarr;
        </button>
      )}
      {library ? (
        <>
          {" "}
          <div className="library">
            {saved.map((m) => (
              <button key={m.id} onClick={() => play(m.id)}>
                {" "}
                <span>Play</span>
                <div>
                  <small>
                    {m.id === "demo" ? "OFFLINE DEMO" : "READY TO PLAY"}　 /　{" "}
                    {m.laps} LAPS
                  </small>
                  <h3>{m.title}</h3>
                </div>
              </button>
            ))}
          </div>
          {!saved.length && (
            <p>Import a race from the calendar to start your library.</p>
          )}
        </>
      ) : (
        <>
          {loading ? (
            <p>Loading calendar…</p>
          ) : !visible.length ? (
            <p>No matching rounds.</p>
          ) : null}
          <div className="rounds">
            {visible.map((r) => {
              const ready = saved.some((m) => m.id === r.id);
              return (
                <button
                  key={r.id}
                  className={ready ? "downloaded" : ""}
                  disabled={!ready && (!r.available || busy || pending)}
                  onClick={() => (ready ? play(r.id) : run(r))}
                >
                  <div className="cardtop">
                    <small>ROUND {String(r.round).padStart(2, "0")}</small>
                    <time>
                      {new Date(r.date + "T12:00:00").toLocaleDateString(
                        "en-GB",
                        { month: "short", day: "numeric" },
                      )}
                    </time>
                  </div>
                  <h2>
                    {flags[r.code] && (
                      <img alt="" src={"/flags/" + flags[r.code] + ".png"} />
                    )}
                    {r.country || r.title}
                  </h2>
                  <p>{r.title}</p>
                  <div className="cardbottom">
                    <span>{r.circuit}</span>
                    <b>
                      {ready
                        ? "Replay"
                        : !r.available
                          ? "Awaiting finish"
                          : busy && job.id === r.id
                            ? "Importing…"
                            : job?.id === r.id &&
                                ["cancelled", "error"].includes(job.state)
                              ? "↻ Retry import"
                              : "↓ Import race"}
                    </b>
                  </div>
                </button>
              );
            })}
          </div>
        </>
      )}
      <p className="legal">
        Independent fan project for personal use. Unaffiliated with Formula 1,
        the FIA and participating teams. Historical data from{" "}
        <a href="https://openf1.org/" target="_blank" rel="noreferrer">
          OpenF1
        </a>
        . Timing gaps and DRS zones are estimates. Engine sound and commentary
        are generated locally.
      </p>
    </div>
  );
}
