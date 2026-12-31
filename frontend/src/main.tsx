import "@fontsource/titillium-web/latin-400.css";
import "@fontsource/titillium-web/latin-600.css";
import "@fontsource/titillium-web/latin-700.css";
import "@fontsource/titillium-web/latin-700-italic.css";
import "@fontsource/titillium-web/latin-900.css";
import { useEffect, useState, useReducer, useRef } from "react";
import { createRoot } from "react-dom/client";
const views = ["Orbit", "Chase", "Close Chase", "T-Cam", "Trackside"];
import { finishCount, Lights, Results } from "./Finish";
import { Tools } from "./Tools";
import { lazy, Suspense } from "react";
const Scene = lazy(() => import("./Scene"));
import { useRaceStream, get, type Race } from "./useRaceStream";
import "./style.css";
import "./preview.css";
import { PublicLibrary } from "./PublicLibrary";
import { Launcher } from "./Launcher";
import { AudioPanel } from "./Audio";

const clock = (t: number) =>
  Math.floor(t / 60) + ":" + String(Math.floor(t % 60)).padStart(2, "0");
const tyres = ["–", "S", "M", "H", "I", "W"],
  colors = ["gray", "#ff4659", "#ffd039", "white", "#3bdd9d", "#369dff"];
function Playback({ m, back }: { m: Race; back: () => void }) {
  const s = useRaceStream(m);
  const settings = useRef<HTMLDialogElement>(null);
  const [exact, raw] = useState(
    () => localStorage.getItem("laprewind.ticks") === "true",
  );
  const [quality, qualitySet] = useState(
    () => localStorage.getItem("laprewind.graphics") || "Auto",
  );
  const [fullscreenError, report] = useState(false);
  function fullscreen() {
    const action = document.fullscreenElement
      ? document.exitFullscreen()
      : document.documentElement.requestFullscreen?.();
    if (action) action.catch(() => report(true));
    else report(true);
  }
  useEffect(() => {
    localStorage.setItem("laprewind.ticks", String(exact));
    localStorage.setItem("laprewind.graphics", quality);
  }, [exact, quality]);
  const [selected, select] = useState(
      Math.max(
        0,
        m.drivers.findIndex(
          (d) => d.code === new URLSearchParams(location.search).get("driver"),
        ),
      ),
    ),
    [mode, cam] = useState(0),
    [towerOpen, showTower] = useState(true),
    [gap, toggle] = useState(false);
  const chase = mode !== 0;
  const [, update] = useReducer((n) => n + 1, 0);
  useEffect(() => {
    const timer = setInterval(update, 100);
    function key(e: KeyboardEvent) {
      if (s.time >= m.duration) return;
      if (e.altKey || e.ctrlKey || e.metaKey || settings.current?.open) return;
      if (e.code === "KeyC" && !e.repeat) {
        cam((v) => (v + 1) % views.length);
        return;
      }
      if (e.key === "?") {
        settings.current?.showModal();
        return;
      }
      if (e.code === "KeyF" && !e.repeat) {
        fullscreen();
        return;
      }
      if (
        e.target instanceof HTMLSelectElement ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLButtonElement
      )
        return;
      if (e.code === "Space") {
        e.preventDefault();
        s.toggle();
      }
      if (e.key === "ArrowRight" || e.key === "ArrowLeft")
        s.seek(s.time + (e.key === "ArrowRight" ? 5 : -5));
    }
    window.addEventListener("keydown", key);
    return () => {
      clearInterval(timer);
      window.removeEventListener("keydown", key);
    };
  }, [s]);
  const frame = s.frame(),
    car = frame?.[selected],
    driver = m.drivers[selected];
  const flag =
    m.events.findLast((e) => e[0] <= s.time && e[1] === "flag")?.[2] ?? "GREEN";
  const msg = m.events.findLast(
    (e) => e[0] <= s.time && e[1] === "control" && s.time - e[0] < 12,
  );
  const weather = m.weather.findLast((w) => w[0] <= s.time);
  const pitEntry = car?.[13] && m.events.findLast(
    ([time, type, label]) =>
      time <= s.time && type === "pit" && label === driver.code + " PIT IN",
  );
  const order = m.drivers
    .map((_, i) => i)
    .sort((a, b) => (frame?.[a][16] ?? a) - (frame?.[b][16] ?? b));
  const leader = frame?.[order[0]];
  const finished = finishCount(m, s.time);
  const progress = (s.time / m.duration) * 100;
  return (
    <main>
      <Suspense fallback={<div className="message">Loading circuit...</div>}>
        <Scene
          exact={exact}
          quality={quality}
          mode={mode}
          s={s}
          chase={chase}
          selected={selected}
          select={select}
        />
      </Suspense>
      <dialog ref={settings} className="preferences">
        <button
          style={{ float: "right" }}
          onClick={() => settings.current?.close()}
        >
          Done
        </button>
        <h2>Replay settings</h2>
        <label>
          Graphics{" "}
          <select value={quality} onChange={(e) => qualitySet(e.target.value)}>
            {["Auto", "Low", "Medium", "High"].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        <label>
          <input
            type="checkbox"
            checked={exact}
            onChange={(e) => raw(e.target.checked)}
          />{" "}
          Show exported tick positions
        </label>
        <p>
          Shows the 20 Hz replay samples without curved interpolation or visual
          car separation. These samples are resampled from source telemetry.
          Gaps and track boundaries are estimates.
        </p>
        <h3>Controls</h3>
        <p>
          Select a driver in the tower. Use the camera button to cycle through
          Orbit, Chase, Close Chase, T-Cam and Trackside. Drag to orbit and
          scroll to zoom.
        </p>
        <p>
          C &nbsp; Change camera
          <br />
          Space &nbsp; Play or pause
          <br />
          Left / Right &nbsp; Seek five seconds
          <br />F &nbsp; Fullscreen
          <br />? &nbsp; Open settings
        </p>
        <button onClick={fullscreen}>Toggle fullscreen</button>
        {fullscreenError && (
          <p>Fullscreen unavailable. Try your browser's fullscreen control.</p>
        )}
      </dialog>
      <header>
        <div className="raceBrand">
          <i className="slashes" />
          LAP<em>REWIND</em>
        </div>
        <button onClick={back}>‹ &nbsp; RACES</button>
        <strong>{m.title}</strong>
        <span>
          LAP{" "}
          <b>
            {leader
              ? Math.min(m.laps, Math.max(1, Math.floor(leader[3]) + 1))
              : "–"}
          </b>{" "}
          / {m.laps}
        </span>
        <b
          style={{
            color:
              flag === "GREEN"
                ? "#46efbc"
                : flag.includes("RED")
                  ? "#ff4659"
                  : "#ffcc43",
          }}
        >
          ● {flag}
        </b>
        {weather && (
          <span className="weather">
            {weather[3] ? "RAIN" : "NO RAIN"}　 AIR {weather[1] ?? "–"}°　 TRACK{" "}
            {weather[2] ?? "–"}°
          </span>
        )}
        <AudioPanel s={s} selected={selected} chase={chase} />
        <button
          onClick={() => {
            cam((mode + 1) % views.length);
          }}
        >
          {views[mode].toUpperCase()} ⇄
        </button>
      </header>
      <aside className={towerOpen ? "tower" : "tower collapsed"}>
        <div className="towerHead">
          {towerOpen && (
            <button className="line title" onClick={() => toggle(!gap)}>
              CLASSIFICATION <span>{gap ? "GAP" : "INTERVAL"} ⇄</span>
            </button>
          )}
          <button
            className="towerToggle"
            aria-label={towerOpen ? "Hide leaderboard" : "Show leaderboard"}
            title={towerOpen ? "Hide leaderboard" : "Show leaderboard"}
            aria-expanded={towerOpen}
            onClick={() => showTower((open) => !open)}
          >
            {towerOpen ? "‹" : "›"}
          </button>
        </div>
        {towerOpen && (
          <>
            {order.map((i) => {
              const d = m.drivers[i],
                r = frame?.[i],
                delta = r?.[gap ? 18 : 17];
              return (
                <button
                  className={"line " + (selected === i ? "active" : "")}
                  key={d.code}
                  title={`${d.name ?? d.code} · ${d.team}`}
                  aria-label={`${r?.[16] ?? "Unclassified"}, ${d.name ?? d.code}, ${d.team}, ${tyres[r?.[10] ?? 0]} tyre`}
                  onClick={() => select(i)}
                >
                  <small>{r?.[16] ?? "–"}</small>
                  <b style={{ borderLeft: "3px solid " + d.color }}>{d.code}</b>
                  <em style={{ color: colors[r?.[10] ?? 0] }}>
                    {tyres[r?.[10] ?? 0]}
                  </em>
                  <span>
                    {r && !r[15] && s.time >= (d.lastTime ?? Infinity)
                      ? d.status === "Retired"
                        ? "OUT"
                        : d.status === "DSQ"
                          ? "DSQ"
                          : "FIN"
                      : !r?.[15]
                        ? "—"
                        : r[13]
                          ? "PIT"
                          : r[16] === 1
                            ? "LEADER"
                            : delta == null
                              ? "—"
                              : "+" + delta.toFixed(3)}
                  </span>
                </button>
              );
            })}
            {m.inactive?.map((d) => (
              <div className="line" key={d.code}>
                <small>&ndash;</small>
                <b style={{ borderLeft: "3px solid " + d.color }}>{d.code}</b>
                <span>{d.status}</span>
              </div>
            ))}
          </>
        )}
      </aside>
      {msg && <div className="message">RACE CONTROL　{msg[2]}</div>}
      {s.error ? (
        <button
          className="message"
          onClick={() => {
            s.center = -1;
            s.error = "";
            s.seek(s.time);
          }}
        >
          {s.error} · Retry
        </button>
      ) : s.waiting || !frame || !s.frame(-1) || !s.frame(2) ? (
        <div className="message">BUFFERING…</div>
      ) : null}
      <section style={{ borderTop: "3px solid " + driver.color }}>
        <strong>{driver.code}</strong>　{driver.team}
        {pitEntry ? <div className="split">PIT LANE <b>{(s.time-pitEntry[0]).toFixed(1)} s</b></div> : null}
        {car?.[15] ? (
          <>
            <div className="speed">
              <strong>{car[4]}</strong> KM/H <b>{car[8] || "N"}</b>
            </div>
            <div className="split">
              {car[5]} RPM{" "}
              <b
                style={{
                  color: [10, 12, 14].includes(car[9]) ? "#46efbc" : "#8791a5",
                }}
              >
                DRS
              </b>
            </div>
            {["THROTTLE", "BRAKE"].map((label, i) => (
              <div className="bar" key={label}>
                {label}
                <div>
                  <div
                    style={{
                      width: Math.min(100, car[6 + i] * (i ? 100 : 1)) + "%",
                      background: i ? "#ff4659" : "#46efbc",
                    }}
                  />
                </div>
              </div>
            ))}
            <div className="split">
              {tyres[car[10]]} · {car[11]} LAPS{" "}
              <span>
                STINT {car[12]}　 PIT {car[14]}
              </span>
            </div>
            <div className="split">
              {[1, 2, 3].map((n) => (
                <span key={n}>
                  S{n}{" "}
                  {m.events
                    .findLast(
                      (e) =>
                        e[0] <= s.time &&
                        e[1] === "sector" &&
                        e[2] === driver.code &&
                        e[3] === n,
                    )?.[4]
                    ?.toFixed(3) ?? "—"}
                </span>
              ))}
            </div>
          </>
        ) : (
          <p>Telemetry unavailable</p>
        )}
      </section>
      {s.lights >= 0 ? (
        <Lights time={s.lights} skip={() => s.start()} />
      ) : s.launchUntil > performance.now() ? (
        <div className="goText">LIGHTS OUT &nbsp;·&nbsp; HERE WE GO!</div>
      ) : null}
      {s.time >= m.duration && frame ? (
        <Results
          m={m}
          frame={frame}
          back={back}
          restart={() => {
            s.seek(0);
            s.toggle();
          }}
          review={() => {
            const finish =
              m.events.find((e) => e[2] === "CHEQUERED")?.[0] ?? m.duration;
            s.seek(Math.max(0, finish - 10));
          }}
        />
      ) : finished >= 5 ? (
        <button
          className="skipResults"
          onClick={() => {
            s.playing = false;
            s.seek(m.duration);
          }}
        >
          {finished} finished &nbsp; / &nbsp; Skip to results →
        </button>
      ) : null}
      <footer>
        <div className="timeline">
          <input
            aria-label="Seek"
            type="range"
            min="0"
            max={m.duration}
            step=".001"
            value={s.time}
            onInput={(e) => {
              const t = e.currentTarget.valueAsNumber;
              s.seek(m.duration - t < 0.001 ? m.duration : t);
              update();
            }}
            style={{
              background:
                "linear-gradient(to right,#ff404e " +
                progress +
                "%,#384253 " +
                progress +
                "%)",
            }}
          />
          {m.events.map(
            ([t, type, label], i) =>
              type !== "sector" &&
              type !== "fastest" &&
              t >= 0 && (
                <button
                  key={i}
                  className={"marker " + type}
                  style={{ left: (t / m.duration) * 100 + "%" }}
                  title={clock(t) + " " + label}
                  aria-label={label}
                  onClick={() => s.seek(t)}
                />
              ),
          )}
        </div>
        <div className="buttons">
          <button
            className="play"
            onClick={() => {
              s.toggle();
            }}
          >
            {s.lights >= 0
              ? "SKIP"
              : s.playing
                ? "Ⅱ PAUSE"
                : s.time === 0
                  ? "START"
                  : "PLAY"}
          </button>
          {[1, 2, 4].map((v) => (
            <button
              key={v}
              className={s.rate === v ? "active" : ""}
              onClick={() => (s.rate = v)}
            >
              {v}×
            </button>
          ))}
          <span>
            {clock(s.time)} / {clock(m.duration)}
          </span>
          <button
            aria-label="Replay settings"
            title="Replay settings (?)"
            onClick={() => settings.current?.showModal()}
          >
            {exact ? "Ticks" : "Settings"}
          </button>
          <Tools s={s} selected={selected} select={select} />{" "}
          <small>
            ● FLAG　 <b>● PIT</b>　 ● CONTROL
          </small>
        </div>
      </footer>
    </main>
  );
}
function App() {
  const [race, open] = useState<Race>(),
    [error, fail] = useState("");
  useEffect(() => {
    const id = new URLSearchParams(location.search).get("race");
    if (id && /^(demo|[0-9]{4}_[0-9]{2})$/.test(id)) {
      get<Race>("/race/" + id + "/manifest")
        .then(open)
        .catch((e) => fail(String(e)));
    }
  }, []);
  if (race)
    return (
      <Playback
        m={race}
        back={() => {
          history.replaceState(null, "", location.pathname);
          open(undefined);
        }}
      />
    );
  if (import.meta.env.MODE === "hosted")
    return <PublicLibrary initialError={error} open={open} />;
  return <Launcher initialError={error} open={open} />;
}
createRoot(document.getElementById("root")!).render(<App />);
import "./calendar.css";
