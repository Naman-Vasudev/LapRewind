import assert from "node:assert/strict";
import { test } from "node:test";
import { cues } from "../src/Audio";
import type { Race } from "../src/useRaceStream";
test("commentary follows event time and preserves priority", () => {
  const data = {
    laps: 57,
    drivers: [{ code: "NOR", name: "Lando Norris" }],
    duration: 100,
    events: [
      [30, "pit", "NOR PIT IN"],
      [30, "flag", "SAFETY CAR"],
      [110, "flag", "GREEN"],
    ],
    weather: [
      [0, 0, 0, 0],
      [10, 0, 0, 1],
    ],
  } as Race;
  const lines = cues(data);
  assert.deepEqual(
    lines.map((l) => l.time),
    [0, 10, 30, 30],
  );
  assert.match(lines[2].text, /Norris/);
  assert.ok(lines[3].priority > lines[2].priority);
});
