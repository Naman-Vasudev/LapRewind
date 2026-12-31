import { test } from "node:test";
import assert from "node:assert/strict";
import { Vector3 } from "three";
import { Separation } from "../src/separation";

function setup() {
  const driver = { code: "A", team: "A", color: "red", status: "Finished" };
  const sep = new Separation({
    drivers: [
      driver,
      { ...driver, code: "B", status: "Retired", lastTime: 50 },
    ],
    track: [
      [-50, 0, 0],
      [50, 0, 0],
      [50, 100, 0],
      [-50, 100, 0],
    ],
    normals: Array.from({ length: 4 }, () => [0, 1, 0]),
  });
  const rows = [0, 1].map(() => {
    const r = Array(16).fill(0);
    r[15] = 1;
    r[4] = 160;
    return r;
  });
  const cars = rows.map(() => ({ visible: true, position: new Vector3() }));
  function run(z = 0, dx = 0, reset = true, time = 1, dt = 1 / 60) {
    cars[0].position.set(0, 0, z);
    cars[1].position.set(dx, 0, z);
    sep.apply(cars, rows, time, dt, reset);
    return cars.map((c) => c.position.z);
  }
  return { cars, rows, run };
}
test("wheel-to-wheel correction preserves longitudinal coordinates and recorded data", () => {
  const { cars, run, rows } = setup(),
    copy = structuredClone(rows);
  const [a, b] = run(0, 2);
  assert.ok(Math.abs(a - b) >= 2.54);
  assert.equal(cars[1].position.x, 2);
  assert.deepEqual(rows, copy);
  assert.deepEqual(run(0, 2, false, 1, 0), [a, b]);
  const [c] = run(0, 9, false);
  assert.ok(Math.abs(c) < Math.abs(a) && Math.abs(c) > 0);
  assert.deepEqual(run(0, 9), [0, 0]);
  assert.ok(
    run(5.7).every(
      (v) => Math.abs(v) <= 5.78 && Math.abs(v - 5.7) <= 1.45 + 1e-12,
    ),
  );
});
test("stopped, invalid, retired, pit and off-track cars are excluded", () => {
  const { run, rows } = setup();
  assert.deepEqual(run(0, 0, true, 51), [0, 0]);
  assert.deepEqual(run(9), [9, 9]);
  for (const [k, v] of [
    [4, 0],
    [15, 0],
    [13, 1],
  ]) {
    const old = rows[1][k];
    rows[1][k] = v;
    assert.deepEqual(run(), [0, 0]);
    rows[1][k] = old;
  }
});
test("offset damping is independent of refresh rate", () => {
  function measure(hz: number) {
    const { run } = setup();
    run(0, 10);
    let z = 0;
    for (let i = 0; i < hz / 4; i++) z = run(0, 0, false, 1, 1 / hz)[0];
    return z;
  }
  assert.ok(Math.abs(measure(60) - measure(144)) < 1e-10);
});
