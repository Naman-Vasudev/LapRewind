import * as T from "three";
import type { Race, Frame } from "./useRaceStream";
import { compounds, flapAngle } from "./Car";

const colors: Record<string, string> = {
  carbon: "#161a22",
  rubber: "#25262b",
  alloy: "#c9d0dd",
  disc: "#303444",
  spinFront: "#9199a3",
  spinRear: "#9199a3",
  visor: "#237492",
};
const palette = compounds.map((c) => new T.Color(c));
const xAxis = new T.Vector3(1, 0, 0);
// A single shared wing decal, projected onto the underside facing Chase Cam.
function lettering() {
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 192;
  const ctx = c.getContext("2d")!;
  ctx.scale(2, 2);
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, 512, 96);
  ctx.fillStyle = "#141921";
  ctx.fillRect(0, 0, 512, 7);
  ctx.font = "italic 900 60px Arial";
  ctx.textAlign = "center";
  ctx.fillText("LAPREWIND", 256, 71, 362);
  ctx.transform(1, 0, -0.36, 1, 0, 0);
  for (const x of [45, 68, 466, 489]) ctx.fillRect(x, 10, 13, 86);
  const tex = new T.CanvasTexture(c);
  tex.anisotropy = 4;
  return tex;
}
function shadow() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  const ramp = ctx.createRadialGradient(32, 32, 2, 32, 32, 32);
  ramp.addColorStop(0, "#000e");
  ramp.addColorStop(0.6, "#0009");
  ramp.addColorStop(1, "#0000");
  ctx.fillStyle = ramp;
  ctx.fillRect(0, 0, 64, 64);
  return new T.CanvasTexture(canvas);
}
// Each part has one draw per visible detail level, regardless of field size.
export function makeFleet(model: T.Group, m: Race) {
  const n = m.drivers.length;
  const tint = m.drivers.map((d) => new T.Color(d.color));
  const root = new T.Group(),
    offset = new T.Matrix4(),
    mat = new T.Matrix4();
  const mask = shadow(),
    decal = lettering();
  const parts: {
    level: number;
    name: string;
    batch: T.InstancedMesh;
    ids: number[];
  }[] = [];
  function add(
    level: number,
    name: string,
    g: T.BufferGeometry,
    material: T.Material,
  ) {
    const batch = new T.InstancedMesh(g, material, n);
    batch.frustumCulled = false;
    batch.instanceMatrix.setUsage(T.DynamicDrawUsage);
    batch.count = 0;
    const ids: number[] = [];
    batch.userData.ids = ids;
    parts.push({ level, name, batch, ids });
    root.add(batch);
  }
  model.traverse((o) => {
    if (!(o instanceof T.Mesh)) return;
    const match = /^L([0-3])_(\w+)/.exec(o.name);
    if (!match) return;
    const name = match[2];
    if (name === "flap") {
      const pos = o.geometry.getAttribute("position"),
        uv = [];
      for (let j = 0; j < pos.count; j++)
        uv.push(0.5 - pos.getX(j) / 1.76, 1 - (pos.getZ(j) + 2.378) / 0.36);
      o.geometry.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
    }
    const material =
      name === "stripe"
        ? new T.MeshBasicMaterial({ side: T.DoubleSide })
        : new T.MeshStandardMaterial({
            map: name === "flap" ? decal : null,
            color: colors[name] ?? "white",
            roughness: name === "rubber" ? 0.94 : 0.38,
            metalness: name === "rubber" ? 0 : 0.13,
          });
    add(+match[1], name, o.geometry, material);
  });
  if (!parts.length) throw Error("Missing LapRewind car geometry");
  add(
    -1,
    "shadow",
    new T.PlaneGeometry(3.45, 6.7).rotateX(-Math.PI / 2).translate(0, 0.016, 0),
    new T.MeshBasicMaterial({
      map: mask,
      transparent: true,
      depthWrite: false,
    }),
  );
  add(
    -1,
    "brake",
    new T.BoxGeometry(0.145, 0.112, 0.06).translate(0, 0.389, -2.365),
    new T.MeshBasicMaterial({ color: "#ff2412" }),
  );
  const states = m.drivers.map(() => ({
    spin: 0,
    flap: 1.045,
    pitch: 0,
  }));
  function update(
    cars: (T.Group | null)[],
    frame: Frame,
    camera: T.Camera,
    dt: number,
    elapsed: number,
    reset: boolean,
    low: boolean,
    focus: number,
  ) {
    for (const p of parts) p.batch.count = 0;
    for (let i = 0; i < n; i++) {
      const car = cars[i],
        r = frame[i],
        v = states[i];
      if (!car?.visible) continue;
      const dist = camera.position.distanceTo(car.position);
      const level =
        dist > 300
          ? 3
          : dist > (low ? 33 : 68)
            ? 2
            : !low && dist < 23 && i === focus
              ? 0
              : 1;

      v.spin = reset
        ? 0
        : (v.spin + (elapsed * r[4]) / (3.6 * 0.39)) % (Math.PI * 2);
      v.flap = flapAngle(v.flap, r[9], dt, reset);
      const pitch = r[7] ? 0.012 : (-0.005 * r[6]) / 100;
      v.pitch = reset
        ? pitch
        : T.MathUtils.lerp(v.pitch, pitch, 1 - Math.exp(-12 * dt));
      car.updateMatrix();
      for (const p of parts) {
        if (p.level >= 0 ? p.level !== level : level >= 3) continue;
        const name = p.name;
        if (name === "brake" && !r[7]) continue;
        const j = p.batch.count++;
        p.ids[j] = i;
        mat.copy(car.matrix);
        if (name === "paint" || name === "flap" || name === "stripe")
          p.batch.setColorAt(
            j,
            name === "stripe" ? (palette[r[10]] ?? palette[0]) : tint[i],
          );
        if (
          name !== "shadow" &&
          name !== "rubber" &&
          name !== "stripe" &&
          name !== "disc" &&
          !name.startsWith("spin") &&
          level < 2
        )
          mat.multiply(offset.makeRotationX(v.pitch));
        if (name === "flap" || name.startsWith("spin")) {
          const flap = name === "flap",
            y = flap ? 1.219 : 0.39,
            z = flap ? -2.37 : name === "spinFront" ? 1.62 : -1.65;
          mat
            .multiply(offset.makeTranslation(0, y, z))
            .multiply(offset.makeRotationAxis(xAxis, flap ? v.flap : v.spin))
            .multiply(offset.makeTranslation(0, -y, -z));
        }
        p.batch.setMatrixAt(j, mat);
      }
    }
    for (const { batch } of parts) {
      batch.visible = batch.count > 0;
      if (!batch.visible) continue;
      batch.boundingSphere = null; // Recompute on the next pointer pick after cars move.
      batch.instanceMatrix.needsUpdate = true;
      if (batch.instanceColor) batch.instanceColor.needsUpdate = true;
    }
  }
  return {
    root,
    update,
    dispose() {
      mask.dispose();
      decal.dispose();
      for (const { batch, level } of parts) {
        batch.dispose();
        (batch.material as T.Material).dispose();
        if (level < 0) batch.geometry.dispose();
      }
    },
  };
}
