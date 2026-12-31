import { useEffect, useRef } from "react";
import windows from "./pitWindows.json";
import paths from "./pitPaths.json";
type PitTable = Record<string, [number[][], [number, number[]][]]>;
export type Point = [number, number, number];
export type ResultDriver = {
  code: string;
  team: string;
  color: string;
  status: string;
  place?: number;
  completed?: number;
  points?: number;
  resultGap?: string;
};
export type Standing = {
  label: string;
  team?: string | null;
  color: string;
  rank: number;
  previous: number | null;
  total: number;
  before: number | null;
};
export type Race = {
  source?: string;
  championships?: { drivers?: Standing[]; teams?: Standing[] };
  id: string;
  title: string;
  duration: number;
  laps: number;
  ticks: number;
  tickRate: number;
  chunkSize: number;
  chunkCount: number;
  segments?: [number, number, number][];
  inactive?: ResultDriver[];
  drivers: (ResultDriver & {
    name?: string;
    positions?: [number, number][];
    lastTime?: number;
  })[];
  track: Point[];
  normals: Point[];
  drsZones: [number, number][];
  events: [number, string, string, number?, number?][];
  weather: number[][];
};
export type Frame = number[][];
export const api = import.meta.env?.VITE_API_URL ?? "/api";
export async function get<T>(
  path: string,
  signal?: AbortSignal,
  range?: [number, number],
): Promise<T> {
  const hosted = import.meta.env?.MODE === "hosted";
  if (hosted) {
    if(path.startsWith("/race/") && "caches" in window){
      const cached=await caches.match("/local-replay"+path,{cacheName:"laprewind-v1"}).catch(()=>undefined);
      if(cached)return cached.json();
    }
    for (let attempt = 0; ; attempt++) {
      try {
        const res = await fetch("/library" + path + ".bin", {
          headers: range
            ? { Range: "bytes=" + range[0] + "-" + range[1] }
            : undefined,
          signal,
          cache: attempt ? "reload" : "default",
        });
        if (!res.ok || !res.body)
          throw Error("HTTP " + res.status + " · " + path);
        // Some caches return the whole pack instead of honoring Range.
        const data =
          range && res.status === 200
            ? (await res.blob()).slice(range[0], range[1] + 1).stream()
            : res.body;
        return await new Response(
          data.pipeThrough(new DecompressionStream("gzip")),
        ).json();
      } catch (error) {
        if (signal?.aborted || attempt >= 2) throw error;
        await new Promise((resolve) =>
          setTimeout(resolve, 400 * (attempt + 1)),
        );
        signal?.throwIfAborted();
      }
    }
  }
  const res = await fetch(api + path, { signal });
  if (!res.ok) throw Error("HTTP " + res.status + " · " + path);
  return res.json();
}

export class Stream {
  chunks = new Map<number, Frame[]>();
  pending = new Map<number, AbortController>();
  time = 0;
  playing = false;
  lights = -1;
  launchUntil = 0;
  private release = 0;
  toggle() {
    if (this.time >= this.m.duration) this.seek(0);
    if (this.lights >= 0) {
      this.start();
      return;
    }
    if (!this.playing && this.time === 0) {
      this.lights = 0;
      this.release = 5.2 + Math.random() * 2.8;
    } else this.playing = !this.playing;
  }
  start() {
    this.lights = -1;
    this.playing = true;
    this.launchUntil = performance.now() + 1800;
  }
  rate = 1;
  error = "";
  center = -1;
  private pits?: PitTable;
  constructor(
    public m: Race,
    private read = get<Frame[]>,
  ) {
    if (m.tickRate !== 4 || !m.source?.startsWith("OpenF1")) return;
    this.pits = windows[m.id as keyof typeof windows] as unknown as PitTable;
    if (!this.pits) return;
    m.events = m.events.filter(e => e[1] !== "pit");
    for (const [code, [spans]] of Object.entries(this.pits))
      for (const [start,end] of spans)
        m.events.push([start,"pit",code+" PIT IN"],[end,"pit",code+" PIT OUT"]);
    m.events.sort((a,b)=>a[0]-b[0]);
  }
  private correctPits(frames: Frame[], first: number) {
    if (!this.pits) return;
    const points = paths[this.m.id as keyof typeof paths].points;
    this.m.drivers.forEach(({code},j)=>{
      const entry = this.pits?.[code];
      if (!entry) return;
      const [spans, repairs] = entry;
      frames.forEach((frame,i)=>{
        const row = frame[j], tick = first+i, time = tick/4;
        if (!row) return;
        row[13] = Number(!!row[15] && spans.some(([a,b])=>a<=time && time<b));
        row[14] = spans.filter(([,end])=>end<=time).length;
        // Shanghai GPS gaps: fractional lane indices from integrated speed.
        for (const [start, indexes] of repairs) {
          const p = indexes[tick-start];
          if (p === undefined) continue;
          const a = points[Math.floor(p)], b = points[Math.ceil(p)];
          for (let axis=0;axis<3;axis++)
            row[axis] = a[axis]+(b[axis]-a[axis])*(p-Math.floor(p));
        }
      });
    });
  }
  window(n: number) {
    if (this.center === n) return;
    this.center = n;
    for (const i of this.chunks.keys())
      if (Math.abs(i - n) > 1) this.chunks.delete(i);
    for (const [i, c] of this.pending)
      if (Math.abs(i - n) > 1) {
        c.abort();
        this.pending.delete(i);
      }
    for (const i of [n, n + 1, n - 1]) {
      if (
        i < 0 ||
        i >= this.m.chunkCount ||
        this.chunks.has(i) ||
        this.pending.has(i)
      )
        continue;
      const c = new AbortController();
      this.pending.set(i, c);
      const segment = this.m.segments?.[i];
      const part = segment ? "/pack/" + segment[0] : "/chunk/" + i;
      this.read(
        "/race/" + this.m.id + part,
        c.signal,
        segment ? [segment[1], segment[2]] : undefined,
      )
        .then((frames) => {
          if (c.signal.aborted) return;
          this.correctPits(frames, i*this.m.chunkSize*this.m.tickRate);
          this.chunks.set(i, frames);
        })
        .catch((e) => {
          if (!c.signal.aborted) this.error = String(e);
        })
        .finally(() => {
          if (this.pending.get(i) === c) this.pending.delete(i);
        });
    }
  }
  revision = 0;
  waiting = false;
  seek(t: number) {
    this.lights = -1;
    this.launchUntil = 0;
    this.waiting = false;
    this.revision++;
    if (t >= this.m.duration) this.playing = false;
    this.move(t);
  }
  private move(t: number) {
    this.time = Math.max(0, Math.min(this.m.duration, t));
    this.window(
      Math.min(this.m.chunkCount - 1, Math.floor(this.time / this.m.chunkSize)),
    );
  }
  frame(offset = 0, time = this.time) {
    const tick = Math.min(
      this.m.ticks - 1,
      Math.max(0, Math.floor(time * this.m.tickRate) + offset),
    );
    const size = this.m.tickRate * this.m.chunkSize;
    return this.chunks.get(Math.floor(tick / size))?.[tick % size];
  }
  advance(dt: number) {
    if (this.lights >= 0) {
      if (this.frame() && this.frame(2)) {
        this.lights += Math.min(dt, 0.05);
        if (this.lights >= this.release) this.start();
      }
      return;
    }
    if (this.playing && this.frame()) {
      const destination = Math.min(
        this.m.duration,
        this.time + Math.min(0.05, dt) * this.rate,
      );
      // Validate the entire destination stencil before changing the window.
      this.waiting =
        !this.frame(-1, destination) ||
        !this.frame(0, destination) ||
        !this.frame(1, destination) ||
        !this.frame(2, destination);
      if (this.waiting) return;
      this.move(destination);
      if (this.time >= this.m.duration) this.playing = false;
    }
  }
  dispose() {
    this.pending.forEach((c) => c.abort());
    this.pending.clear();
    this.chunks.clear();
    this.center = -1;
  }
}
export function useRaceStream(m: Race) {
  // One mutable playback clock shared by the render loop, HUD and audio.
  const ref = useRef<Stream | null>(null);
  if (!ref.current || ref.current.m !== m) ref.current = new Stream(m);
  const stream = ref.current;
  useEffect(() => {
    const t = Number(new URLSearchParams(location.search).get("t"));
    stream.seek(Number.isFinite(t) ? t : 0);
    return () => stream.dispose();
  }, [stream]);
  return stream;
}
