export const compounds = [
  "#626776",
  "#ff3548",
  "#ffcd24",
  "#fafafa",
  "#35de82",
  "#2baaff",
];
export const drsOpen = (status: number) =>
  status === 10 || status === 12 || status === 14;
export function flapAngle(
  angle: number,
  status: number,
  dt: number,
  snap: boolean,
) {
  const target = drsOpen(status) ? 0.065 : 1.045;
  return snap ? target : angle + (target - angle) * (1 - Math.exp(-23 * dt));
}
