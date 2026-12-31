import type { Vector3 } from "three";
import type { Frame, Race } from "./useRaceStream";

// Render-space metres. The mesh spans 2.43 m across its tyres.
const spacing = 2.55,
  maxShift = 1.45,
  edge = 7 - 1.22;
type Car = { position: Vector3; visible: boolean };
type Circuit = Pick<Race, "track" | "normals" | "drivers">;

export class Separation {
  private lanes;
  private sides: Int8Array;
  constructor(private circuit: Circuit) {
    this.lanes = circuit.drivers.map(() => ({
      active: false,
      nx: 0,
      nz: 0,
      lateral: 0,
      goal: 0,
      shift: 0,
    }));
    this.sides = new Int8Array(this.lanes.length ** 2);
  }

  // Find the nearest ribbon segment. Blend its vertex normals so the
  // lateral correction follows bends without changing direction at vertices.
  private project(i: number, pos: Vector3) {
    const lane = this.lanes[i],
      { track, normals } = this.circuit;
    let best = 49;
    for (let k = 0; k < track.length; k++) {
      const j = (k + 1) % track.length,
        a = track[k],
        b = track[j];
      const x = b[0] - a[0],
        z = a[1] - b[1],
        u = pos.x - a[0],
        v = pos.z + a[1];
      const length2 = x * x + z * z;
      if (length2 < 1e-8) continue;
      const t = Math.max(0, Math.min(1, (x * u + z * v) / length2));
      const dx = u - t * x,
        dz = v - t * z,
        d2 = dx * dx + dz * dz;
      if (d2 >= best) continue;
      const nx = (1 - t) * normals[k][0] + t * normals[j][0],
        nz = -(1 - t) * normals[k][1] - t * normals[j][1];
      const len = Math.hypot(nx, nz);
      if (len < 0.5) continue;
      lane.nx = nx / len;
      lane.nz = nz / len;
      lane.lateral = dx * lane.nx + dz * lane.nz;
      best = d2;
    }
    return best < 49;
  }

  // Skip ribbon searches for isolated cars once their correction has faded.
  private nearby(i: number, cars: (Car | null)[], pos: Vector3) {
    for (let j = 0; j < cars.length; j++) {
      const other = cars[j];
      if (
        i !== j &&
        other?.visible &&
        other.position.distanceToSquared(pos) < 64
      )
        return true;
    }
    return false;
  }

  apply(
    cars: (Car | null)[],
    frame: Frame,
    time: number,
    dt: number,
    reset: boolean,
  ) {
    const lanes = this.lanes,
      n = lanes.length;
    if (reset) this.sides.fill(0);
    for (let i = 0; i < n; i++) {
      const car = cars[i],
        row = frame[i],
        lane = lanes[i],
        driver = this.circuit.drivers[i];
      lane.goal = 0;
      lane.active = !!(
        car?.visible &&
        row?.[15] &&
        !row[13] &&
        row[4] > 3 &&
        !(
          driver.status === "Retired" && time >= (driver.lastTime ?? Infinity)
        ) &&
        (Math.abs(lane.shift) > 0.0001 || this.nearby(i, cars, car.position)) &&
        this.project(i, car.position)
      );
      if (!lane.active || reset) lane.shift = 0;
    }
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        const a = lanes[i],
          b = lanes[j],
          key = i * n + j;
        const prior = this.sides[key];
        this.sides[key] = 0;
        if (!a.active || !b.active || a.nx * b.nx + a.nz * b.nz < 0.9) continue;
        const p = cars[i]!.position,
          q = cars[j]!.position;
        if (Math.abs(p.y - q.y) > 1.8) continue;
        const dx = q.x - p.x,
          dz = q.z - p.z;
        const along = Math.abs(dx * a.nz - dz * a.nx),
          across = dx * a.nx + dz * a.nz;
        if (along >= 6.4 || Math.abs(across) >= spacing + 0.25) continue;
        // Lock the chosen side through noisy near-coincident GPS samples.
        const side =
          prior && prior * across > -0.55 ? prior : across < 0 ? -1 : 1;
        this.sides[key] = side;
        const t = Math.min(1, (6.4 - along) / 1.6);
        const need = Math.max(0, spacing - side * across) * t * t * (3 - 2 * t);
        const roomA = Math.min(maxShift, Math.max(0, edge + side * a.lateral));
        const roomB = Math.min(maxShift, Math.max(0, edge - side * b.lateral));
        a.goal -= side * Math.min(roomA, Math.max(need * 0.5, need - roomB));
        b.goal += side * Math.min(roomB, Math.max(need * 0.5, need - roomA));
      }
    for (let i = 0; i < n; i++) {
      const lane = lanes[i];
      if (!lane.active) continue;
      const low = Math.max(-maxShift, Math.min(0, -edge - lane.lateral)),
        high = Math.min(maxShift, Math.max(0, edge - lane.lateral));
      const goal = Math.max(low, Math.min(high, lane.goal));
      const alpha = reset ? 1 : 1 - Math.exp(-(goal === 0 ? 8 : 22) * dt);
      lane.shift = Math.max(
        low,
        Math.min(high, lane.shift + (goal - lane.shift) * alpha),
      );
      const pos = cars[i]!.position;
      pos.x += lane.shift * lane.nx;
      pos.z += lane.shift * lane.nz;
    }
  }
}
