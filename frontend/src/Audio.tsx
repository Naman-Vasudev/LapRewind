import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Stream, Race } from "./useRaceStream";

const initial = {
  enabled: true,
  lights: true,
  captions: true,
  spatial: true,
  Master: 55,
  Engine: 65,
  Wind: 25,
  Nearby: 14,
  Crowd: 12,
};
type Settings = typeof initial;
const levels = ["Master", "Engine", "Wind", "Nearby", "Crowd"] as const;

class Voice {
  node: AudioWorkletNode;
  gain: GainNode;
  driver = -1;
  revision = -1;
  source = 0;
  constructor(
    private ctx: AudioContext,
    to: AudioNode,
  ) {
    this.node = new AudioWorkletNode(ctx, "laprewind-v6", {
      numberOfInputs: 0,
      outputChannelCount: [1],
    });
    this.gain = ctx.createGain();
    this.gain.gain.value = 0;
    this.node.connect(this.gain).connect(to);
  }
  update(
    p: number[],
    i: number,
    revision: number,
    weather: number[] | undefined,
    level: number,
    next: number[] | undefined,
    fraction: number,
  ) {
    const now = this.ctx.currentTime;
    const param = (name: string, value: number, smooth = 0) => {
      const control = this.node.parameters.get(name)!;
      if (smooth) control.setTargetAtTime(value, now, smooth);
      else control.value = value;
    };
    if (this.driver !== i || this.revision !== revision) {
      this.driver = i;
      this.revision = revision;
      param("source", ++this.source);
    }
    const blend = (k: number) =>
      next?.[15] ? p[k] + fraction * (next[k] - p[k]) : p[k];
    const revs =
      next?.[8] === p[8] && next[5] > 0 && p[5] > 0 ? blend(5) : p[5];
    param("rpm", Math.max(4000, Math.min(12800, revs || 4000)));
    param("gear", p[8] ?? 0);
    param("speed", blend(4), 0.045);
    param("load", blend(6) / 100, 0.035);
    param(
      "cold",
      Math.max(0, Math.min(1, (25 - (weather?.[1] ?? 25)) / 20)),
      0.2,
    );
    param("wet", weather?.[3] ? 1 : 0, 0.2);
    this.gain.gain.setTargetAtTime(level, now, 0.012);
  }
  silence() {
    this.driver = -1;
    this.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.012);
  }
}
class Motor {
  ctx = new AudioContext();
  output = this.ctx.createGain();
  main?: Voice;
  nearby?: Voice;
  ready: Promise<void>;
  noise(cutoff: number) {
    const ctx = this.ctx,
      buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate),
      channel = buf.getChannelData(0);
    for (let i = 0; i < channel.length; i++) channel[i] = Math.random() * 2 - 1;
    const source = ctx.createBufferSource(),
      filter = ctx.createBiquadFilter(),
      gain = ctx.createGain();
    source.buffer = buf;
    source.loop = true;
    filter.frequency.value = cutoff;
    gain.gain.value = 0;
    source.connect(filter).connect(gain).connect(this.output);
    source.start();
    return (level: number) =>
      gain.gain.setTargetAtTime(level, ctx.currentTime, 0.05);
  }
  pan = this.ctx.createStereoPanner();
  wind = this.noise(650);
  crowd = this.noise(1700);
  constructor() {
    this.output.gain.value = 0;
    this.pan.connect(this.output);
    this.output
      .connect(this.ctx.createDynamicsCompressor())
      .connect(this.ctx.destination);
    this.ready = this.ctx.audioWorklet
      .addModule(import.meta.env.BASE_URL + "v6.js?rev=5")
      .then(() => {
        if (this.ctx.state === "closed") return;
        this.main = new Voice(this.ctx, this.output);
        this.nearby = new Voice(this.ctx, this.pan);
      });
  }
  update(s: Stream, i: number, chase: boolean, o: Settings) {
    const frame = s.frame(),
      p = frame?.[i],
      now = this.ctx.currentTime;
    // Embedded browsers can report a hidden document during active playback.
    // A missing interpolation neighbour can use the current telemetry.
    const live = s.playing && !s.waiting && o.enabled && p?.[15];
    this.output.gain.setTargetAtTime(live ? o.Master / 100 : 0, now, 0.018);
    if (!live || !p || !frame) {
      this.main?.silence();
      this.nearby?.silence();
      return;
    }
    const weather = s.m.weather.findLast((w) => w[0] <= s.time);
    const power =
      (o.Engine / 100) *
      (chase ? 1 : 0.68) *
      (p[13] ? 0.55 : 1) *
      (p[7] ? 0.76 : 1);
    const speed = p[4] / 345;
    const next = s.frame(1);
    const fraction = (s.time * s.m.tickRate) % 1;
    this.main?.update(p, i, s.revision, weather, power, next?.[i], fraction);
    this.wind(speed * speed * o.Wind * 0.009);
    this.crowd(o.Crowd * 0.0012);
    let dist = 110,
      j = -1;
    frame.forEach((q, k) => {
      if (i === k || !q[15]) return;
      const d = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
      if (d < dist) {
        j = k;
        dist = d;
      }
    });
    if (j < 0) {
      this.nearby?.silence();
      return;
    }
    const near = frame[j];
    this.pan.pan.setTargetAtTime(
      o.spatial ? (near[0] - p[0]) / Math.max(1, dist) : 0,
      now,
      0.1,
    );
    this.nearby?.update(
      near,
      j,
      s.revision,
      weather,
      (o.Nearby * 0.006) / (1 + dist / 12),
      next?.[j],
      fraction,
    );
  }
  close() {
    void this.ctx.close();
  }
}

type Cue = { time: number; text: string; priority: number };
export function cues(m: Race) {
  const lines: Cue[] = [];
  const add = (time: number, text: string, priority = 2) => {
    if (time >= 0 && time <= m.duration) lines.push({ time, text, priority });
  };
  const names = new Map(
    m.drivers.map((d) => [d.code, d.name?.split(" ").at(-1) ?? d.code]),
  );
  add(0, "The race is underway. " + m.laps + " laps to go.", 4);
  let best = Infinity;
  for (const [t, kind, msg] of m.events) {
    if (kind === "flag" && t > 1) {
      const texts: Record<string, string> = {
        "SAFETY CAR": "The safety car is out. The field will bunch up.",
        VSC: "Virtual safety car. Drivers must reduce speed.",
        GREEN: "Green flag. Racing resumes.",
        CHEQUERED: "The chequered flag is out.",
        RED: "Red flag. The race is suspended.",
        "RED FLAG": "Red flag. The race is suspended.",
        YELLOW: "Yellow flags. Watch for a hazard ahead.",
      };
      add(t, texts[msg] ?? msg, 5);
    }
    if (kind === "retirement")
      add(t, (names.get(msg) ?? msg) + " is out of the race.", 4);
    if (kind === "pit" && msg.endsWith(" PIT IN"))
      add(
        t,
        (names.get(msg.split(" ")[0]) ?? msg.split(" ")[0]) +
          " enters the pit lane.",
      );
    if (
      kind === "control" &&
      msg.includes("PENALTY") &&
      !msg.includes("INVESTIGATION")
    )
      add(t, msg, 3);
    if (kind === "control" && msg === "DRS ENABLED")
      add(t, "Race control has enabled DRS.", 3);
    if (kind === "fastest" && Number(msg) < best) {
      best = Number(msg);
      add(t, "A new fastest lap of " + best + " seconds.");
    }
  }
  for (let i = 1; i < m.weather.length; i++) {
    const w = m.weather[i];
    if (w[3] !== m.weather[i - 1][3])
      add(
        w[0],
        w[3]
          ? "Rain is being reported at the circuit."
          : "The rain has stopped.",
        3,
      );
  }
  return lines.sort((a, b) => a.time - b.time);
}

export function AudioPanel({
  s,
  selected,
  chase,
}: {
  s: Stream;
  selected: number;
  chase: boolean;
}) {
  const [busy, wait] = useState(false),
    [show, toggle] = useState(false),
    [options, set] = useState(initial),
    [line, say] = useState(""),
    [error, fail] = useState("");
  const motor = useRef<Motor | null>(null);
  const script = useMemo(() => cues(s.m), [s]);
  const latest = useRef({ selected, chase, options });
  latest.current = { selected, chase, options };

  useEffect(() => {
    let prev = -0.01,
      until = -1,
      priority = 0,
      lastLeader = "",
      lastPlace = 0,
      lastDriver = -1,
      lastLap = 0,
      lastTyre = 0,
      lastGap = 0;
    let signal = -1;
    let lights: AudioContext | undefined;
    function unlock(event: Event) {
      if (!window.AudioContext) return;
      if (
        event instanceof KeyboardEvent &&
        event.code !== "Space" &&
        event.code !== "Enter"
      )
        return;
      if (
        event instanceof MouseEvent &&
        !(event.target as Element)?.closest(".play")
      )
        return;
      if (latest.current.options.lights) {
        lights ??= new AudioContext();
        if (lights.state === "suspended") void lights.resume().catch(() => {});
      }
      if (!latest.current.options.enabled) return;
      motor.current ??= new Motor();
      const active = motor.current;
      void Promise.all([active.ctx.resume(), active.ready]).catch((e) => {
        if (motor.current === active) fail(String(e));
      });
    }
    document.addEventListener("click", unlock, true);
    document.addEventListener("keydown", unlock, true);
    const sync = () => {
      const { selected, chase, options } = latest.current;
      motor.current?.update(s, selected, chase, options);
      const next =
        s.lights >= 0
          ? Math.min(5, Math.floor(s.lights))
          : s.launchUntil > performance.now()
            ? 6
            : -1;
      const ctx = lights;
      if (
        ctx &&
        options.lights &&
        !document.hidden &&
        next > 0 &&
        signal !== next
      ) {
        const beep = ctx.createOscillator(),
          gain = ctx.createGain(),
          t = ctx.currentTime;
        beep.frequency.value = next === 6 ? 1050 : 610;
        gain.gain.setValueAtTime(0, t);
        gain.gain.linearRampToValueAtTime(options.Master * 0.0012, t + 0.008);
        const end = t + (next === 6 ? 0.34 : 0.14);
        gain.gain.linearRampToValueAtTime(0, end);
        beep.connect(gain).connect(ctx.destination);
        beep.start(t);
        beep.stop(end);
      }
      signal = next;
    };
    const audioTimer = setInterval(sync, 16);
    document.addEventListener("visibilitychange", sync);
    const timer = setInterval(() => {
      const { selected: i } = latest.current;

      const t = s.time,
        frame = s.frame();
      const jump = t < prev || t - prev > 1.2;
      if (jump || !s.playing || !frame || !s.frame(1)) {
        if (jump) {
          until = -1;
          lastLeader = "";
          lastDriver = -1;
          lastLap = 0;
          say("");
          prev = t;
        }
        if (!s.playing || !frame || !s.frame(1)) return;
      }

      const leader = frame.findIndex((p) => p[16] === 1);
      if (leader < 0) return;
      const p = frame[i],
        driver = s.m.drivers[i].code,
        lead = s.m.drivers[leader].code,
        lap = Math.min(s.m.laps, Math.floor(frame[leader][3]) + 1);
      let cue: Cue | undefined;
      function offer(text: string, rank: number) {
        if (!cue || rank > cue.priority)
          cue = { time: t, text, priority: rank };
      }
      for (const c of script)
        if (c.time > prev && c.time <= t) offer(c.text, c.priority);
      if (lastLeader && lead !== lastLeader)
        offer(lead + " takes the lead.", 4);
      if (lastLap && lap !== lastLap)
        offer(
          lap === s.m.laps
            ? "Final lap. " + lead + " leads the field."
            : lead + " leads as lap " + lap + " begins.",
          lap === s.m.laps ? 4 : 1,
        );
      if (lastDriver === i && p[15]) {
        if (p[16] < lastPlace)
          offer(driver + " moves up to position " + p[16] + ".", 2);
        if (p[10] !== lastTyre && p[10])
          offer(
            driver +
              " switches to " +
              ["", "soft", "medium", "hard", "intermediate", "wet"][p[10]] +
              " tyres.",
            3,
          );
        if (lastGap >= 1 && p[17] > 0 && p[17] < 1)
          offer(driver + " is within a second of the car ahead.", 1);
      }
      lastLeader = lead;
      lastLap = lap;
      lastPlace = p[16];
      lastTyre = p[10];
      lastDriver = i;
      lastGap = p[17];
      prev = t;
      const next = cue as Cue | undefined;
      if (next && (t >= until || next.priority > priority)) {
        priority = next.priority;
        until = t + 7;
        say(next.text);
      } else if (t >= until) say("");
    }, 50);
    return () => {
      clearInterval(timer);
      clearInterval(audioTimer);
      document.removeEventListener("visibilitychange", sync);
      document.removeEventListener("click", unlock, true);
      document.removeEventListener("keydown", unlock, true);
      void lights?.close();
      motor.current?.close();
      motor.current = null;
    };
  }, [s, script]);
  async function engine() {
    if (!options.enabled) {
      wait(true);
      try {
        motor.current ??= new Motor();
        await Promise.all([motor.current.ctx.resume(), motor.current.ready]);
        fail("");
      } catch {
        motor.current?.close();
        motor.current = null;
        toggle(true);
        fail("Engine audio needs AudioWorklet on localhost or HTTPS.");
        return;
      } finally {
        wait(false);
      }
    } else {
      motor.current?.close();
      motor.current = null;
    }
    set((prev) => ({ ...prev, enabled: !prev.enabled }));
  }
  return (
    <>
      <button
        aria-label="Toggle engine"
        aria-pressed={options.enabled}
        disabled={busy}
        onClick={engine}
        style={{ color: options.enabled ? "#46efbc" : undefined }}
      >
        {busy ? "LOADING" : options.enabled ? "ENGINE ON" : "ENGINE OFF"}
      </button>
      <button aria-expanded={show} onClick={() => toggle(!show)}>
        ♫ AUDIO
      </button>
      {show && (
        <div className="audio-panel">
          <label>
            Engine sound
            <input
              type="checkbox"
              disabled={busy}
              checked={busy || options.enabled}
              onChange={engine}
            />
          </label>
          {(["captions", "lights", "spatial"] as const).map((k) => (
            <label key={k}>
              {
                {
                  captions: "Commentary text",
                  lights: "Start lights",
                  spatial: "Stereo cars",
                }[k]
              }
              <input
                type="checkbox"
                checked={options[k]}

                onChange={() => {
                  set({ ...options, [k]: !options[k] });
                }}
              />
            </label>
          ))}
          {levels.map((k) => (
            <label key={k}>
              {k}
              <input
                type="range"
                min="0"
                max="100"
                value={options[k]}
                onChange={(e) => set({ ...options, [k]: +e.target.value })}
              />
            </label>
          ))}
          {error && <p>{error}</p>}
          <button onClick={() => toggle(false)}>Done</button>
        </div>
      )}
      {line &&
        options.captions &&
        createPortal(
          <div className="caption" aria-live="polite">
            <small>COMMENTARY</small>
            {line}
          </div>,
          document.body,
        )}
    </>
  );
}
