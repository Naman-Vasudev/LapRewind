import type { Race } from "./useRaceStream";
export function finishCount(m: Race, t: number) {
  const flag = m.events.find((e) => e[1] === "flag" && e[2] === "CHEQUERED");
  if (flag && t < flag[0]) return 0;
  return m.drivers.filter(
    (d) =>
      /^(Finished|\+\d+ Lap)/i.test(d.status) &&
      d.lastTime != null &&
      d.lastTime <= t,
  ).length;
}
