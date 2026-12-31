import { test } from "node:test";
import assert from "node:assert/strict";
import { Stream, type Race, type Frame } from "../src/useRaceStream";
const m = {
  id: "demo",
  ticks: 3600,
  tickRate: 20,
  chunkCount: 9,
  chunkSize: 20,
  duration: 180,
} as Race;
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
test("evicts before prefetch and rejects stale responses", async () => {
  const requests = new Map<number, (f: Frame[]) => void>();
  const s = new Stream(
    m,
    (path) =>
      new Promise((resolve) => requests.set(+path.split("/").pop()!, resolve)),
  );
  s.seek(47);
  assert.deepEqual([...requests.keys()], [2, 3, 1]);
  s.seek(147);
  requests.forEach((resolve, n) => resolve([[[n]]]));
  await flush();
  assert.deepEqual([...s.chunks.keys()], [7, 8, 6]);
  s.seek(119);
  assert.deepEqual([...s.chunks.keys()], [6]);
  s.dispose();
});
test("interpolates across a boundary and clamps the end", async () => {
  const s = new Stream(m, async (path) =>
    Array.from({ length: 400 }, (_, i) => [
      [+path.split("/").pop()! * 400 + i],
    ]),
  );
  s.seek(19.98);
  await flush();
  assert.equal(s.frame()?.[0][0], 399);
  assert.equal(s.frame(1)?.[0][0], 400);
  s.playing = true;
  for (let i = 0; i < 4000; i++) {
    s.advance(0.1);
    await Promise.resolve();
    assert.ok(s.chunks.size <= 3);
  }
  assert.equal(s.frame()?.[0][0], 3599);
  assert.equal(s.playing, false);
});

import { Vector3 } from "three";
import { sampleCar, chaseAlpha } from "../src/motion";
function chunk(n: number) {
  return Array.from({ length: 400 }, (_, i) => {
    const x = n * 400 + i - 400;
    const r = [x, x * x, 3];
    r[15] = 1;
    return [r];
  });
}
test("spline position and tangent agree on both sides of a chunk seam", async () => {
  const s = new Stream(m, async (path) => chunk(+path.split("/").pop()!));
  s.seek(19.975);
  await flush();
  const pos = new Vector3(),
    dir = new Vector3();
  function sample(t: number) {
    sampleCar(
      s.frame(-1)![0],
      s.frame()![0],
      s.frame(1)![0],
      s.frame(2)![0],
      t,
      pos,
      dir,
    );
  }
  sample(0.5);
  assert.equal(pos.z, -0.25);
  sample(1);
  const end = pos.clone(),
    velocity = dir.clone();
  s.playing = true;
  s.advance(0.026);
  sample(0);
  assert.ok(end.equals(pos));
  assert.ok(velocity.equals(dir));
  assert.deepEqual(dir.toArray().map(Math.abs), [1, 0, 0]);
  assert.equal(s.frame(-2)?.[0][0], -2);
});
test("late prefetch holds 4x playback, then resumes with a clamped delta", () => {
  const s = new Stream(m, () => new Promise(() => {}));
  s.seek(19.85);
  s.chunks.set(0, chunk(0));
  s.rate = 4;
  s.playing = true;
  s.advance(1);
  assert.equal(s.time, 19.85);
  assert.ok(s.waiting);
  s.chunks.set(1, chunk(1));
  s.advance(1);
  assert.equal(s.time, 20.05);
  assert.ok(!s.waiting);
});
test("chase damping has the same settling time at 60 and 144 Hz", () => {
  for (const hz of [60, 144]) {
    let x = 0;
    for (let i = 0; i < hz; i++) x += (1 - x) * chaseAlpha(1 / hz);
    assert.ok(Math.abs(x - (1 - Math.exp(-8))) < 1e-12);
  }
});

import { finishCount } from "../src/finishCount";
test("start lights hold the replay at zero, skip releases, seek cancels", async () => {
  const s = new Stream(m, async () => chunk(0));
  s.seek(0);
  await flush();
  s.toggle();
  for (let i = 0; i < 101; i++) s.advance(0.05);
  assert.equal(Math.floor(s.lights), 5);
  assert.equal(s.time, 0);
  s.toggle();
  s.advance(0.05);
  assert.equal(s.time, 0.05);
  s.playing = false;
  s.seek(0);
  s.toggle();
  s.seek(2);
  assert.equal(s.lights, -1);
  assert.equal(s.playing, false);
});
test("finish shortcut counts five completed crossings, never a retirement", () => {
  const race = {
    ...m,
    events: [[9, "flag", "CHEQUERED"]],
    drivers: [1, 2, 3, 4, 5, 6].map((i) => ({
      status: i === 1 ? "Retired" : "Finished",
      lastTime: 8 + i,
    })),
  } as Race;
  assert.equal(finishCount(race, 8), 0);
  assert.equal(finishCount(race, 13.9), 4);
  assert.equal(finishCount(race, 14), 5);
});
