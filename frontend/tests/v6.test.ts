import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
const code = readFileSync(new URL("../public/v6.js", import.meta.url), "utf8");
for (const sampleRate of [44100, 48000, 96000]) {
  test("V6 crank timing, transients and headroom at " + sampleRate, () => {
    let engine: any;
    runInNewContext(code, {
      sampleRate,
      AudioWorkletProcessor: class {},
      registerProcessor(_: string, C: any) {
        engine = new C();
      },
    });
    const p = {
      rpm: [10321],
      load: [1],
      speed: [290],
      gear: [6],
      source: [1],
      cold: [1],
      wet: [1],
    };
    const out = new Float32Array(128);
    let tick = 0,
      peak = 0;
    const times: number[] = [];
    for (const runner of [engine.a, engine.b]) {
      const fire = runner.ignite.bind(runner);
      runner.ignite = (age: number, ...args: number[]) => {
        times.push(tick + 1 - age);
        fire(age, ...args);
      };
    }
    const step = engine.a.tick.bind(engine.a);
    engine.a.tick = () => {
      tick++;
      return step();
    };
    function render() {
      engine.process([], [[out]], p);
      for (const v of out) peak = Math.max(peak, Math.abs(v));
    }
    for (let i = 0; i < 30; i++) render();
    assert.ok(times.length > 12);
    for (let i = 1; i < times.length; i++) {
      const degrees =
        ((times[i] - times[i - 1]) * 10321 * 6) / (4 * sampleRate);
      assert.ok(Math.abs(degrees - (i % 2 ? 90 : 150)) < 1e-6);
    }
    p.gear = [7];
    render();
    assert.ok(engine.cut > 0 && engine.burst > 0);
    p.source = [2];
    p.gear = [3];
    render();
    assert.equal(engine.cut, 0);
    assert.equal(engine.burst, 0);
    p.load = [0];
    render();
    assert.ok(engine.burst > 0);
    p.rpm = [12800];
    render();
    assert.ok(engine.rpm > 10321 && engine.rpm < 12800);
    p.load = [1];
    for (let i = 0; i < sampleRate / 128; i++) render();
    assert.ok(times.length < engine.count - 50);
    assert.ok(peak > 0.1 && peak < 1, "peak " + peak);
  });
}
