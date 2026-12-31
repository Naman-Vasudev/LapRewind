import { test } from "node:test";
import assert from "node:assert/strict";
import { flapAngle, drsOpen } from "../src/Car";
import { readFileSync } from "node:fs";
import { CameraRig } from "../src/CameraRig";
import { Group, PerspectiveCamera } from "three";
test("Blender export has all four levels and animated parts", () => {
  const data = readFileSync(new URL("../public/laprewind03.glb", import.meta.url));
  const gltf = JSON.parse(
    data.subarray(20, 20 + data.readUInt32LE(12)).toString(),
  );
  const names = gltf.nodes.map((node: { name: string }) => node.name);
  for (let i = 0; i < 4; i++)
    for (const name of i < 2
      ? ["paint", "carbon", "rubber", "spinFront", "spinRear", "flap"]
      : ["paint", "carbon", "rubber"])
      assert.ok(names.includes("L" + i + "_" + name));
});
test("camera boom stays bounded at 4x, trackside is stationary and seek resets it", () => {
  const cam = new PerspectiveCamera(),
    car = new Group(),
    rig = new CameraRig();
  for (let i = 0; i < 90; i++) {
    car.position.z += 6;
    rig.update(cam, car, 1, 1 / 60, 324, 100, false, i === 0);
    assert.ok(cam.position.distanceTo(car.position) < 12);
  }
  rig.update(cam, car, 4, 0.016, 100, 0, false, true);
  const eye = cam.position.clone();
  car.position.z += 5;
  rig.update(cam, car, 4, 0.016, 100, 0, false, false);
  assert.ok(eye.equals(cam.position));
  car.position.z += 1000;
  rig.update(cam, car, 4, 0.016, 100, 0, false, true);
  assert.ok(cam.position.distanceTo(car.position) < 55);
});
test("flap opens only on active samples and settles independently of FPS", () => {
  for (const n of [0, 1, 8, 9, 11, 13]) assert.equal(drsOpen(n), false);
  for (const n of [10, 12, 14]) assert.equal(drsOpen(n), true);
  const closed = flapAngle(0, 8, 0, true);
  const open = flapAngle(closed, 12, 0, true);
  const halfway = flapAngle(closed, 12, 1 / 30, false);
  assert.ok(open < halfway && halfway < closed);
  assert.ok(
    Math.abs(
      halfway -
        flapAngle(flapAngle(closed, 12, 1 / 60, false), 12, 1 / 60, false),
    ) < 1e-8,
  );
});
