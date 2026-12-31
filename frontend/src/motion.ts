import type { Vector3 } from "three";

// Uniform Catmull-Rom in tick time. Extrapolate missing outer samples
// at validity transitions rather than pulling a car toward invalid coordinates.
export function sampleCar(
  before: number[] | undefined,
  p: number[],
  q: number[] | undefined,
  after: number[] | undefined,
  t: number,
  position: Vector3,
  tangent: Vector3,
) {
  if (!q?.[15]) {
    position.set(p[0], p[2] + 0.14, -p[1]);
    tangent.set(0, 0, 0);
    return;
  }
  for (let j = 0; j < 3; j++) {
    const x = p[j],
      y = q[j],
      left = before?.[15] ? before[j] : 2 * x - y,
      right = after?.[15] ? after[j] : 2 * y - x;
    const m0 = (y - left) * 0.5,
      m1 = (right - x) * 0.5;
    const a = 2 * (x - y) + m0 + m1,
      b = 3 * (y - x) - 2 * m0 - m1;
    const axis = j === 0 ? 0 : j === 1 ? 2 : 1,
      sign = j === 1 ? -1 : 1;
    position.setComponent(axis, sign * (x + t * (m0 + t * (b + t * a))));
    tangent.setComponent(axis, sign * (m0 + t * (2 * b + 3 * a * t)));
  }
  position.y += 0.14;
}
export const chaseAlpha = (dt: number) => 1 - Math.exp(-8 * dt);
