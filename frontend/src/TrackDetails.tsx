import { useMemo, useEffect } from "react";
import * as T from "three";
import { pitGeometry, pitPath, nearLane } from "./PitLane";
import type { Race } from "./useRaceStream";

// Distances follow the reference lap rather than the source's uneven sampling.
export function distances(m: Race) {
  const d = [0];
  m.track.forEach(([x, y], i) => {
    const q = m.track[(i + 1) % m.track.length];
    d.push(d[i] + Math.hypot(q[0] - x, q[1] - y));
  });
  return d;
}
function texture(kind: string) {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 256;
  const g = canvas.getContext("2d")!;
  if (kind === "kerb") {
    g.fillStyle = "#eb4a39";
    g.fillRect(0, 0, 512, 256);
    g.fillStyle = "#f3eee3";
    g.fillRect(0, 0, 512, 128);
    for (let i = 0; i < 512; i += 128) {
      g.fillStyle = "#0002";
      g.fillRect(i, 0, 8, 256);
    }
  } else if (kind === "wall") {
    g.fillStyle = "#344253";
    g.fillRect(0, 0, 512, 256);
    g.fillStyle = "#d2d9dc";
    g.fillRect(0, 0, 512, 19);
    g.fillRect(0, 231, 512, 13);
    for (let i = 0; i < 512; i += 128) {
      g.fillStyle = "#141b25";
      g.fillRect(i, 0, 4, 256);
    }
    g.fillStyle = "#f44331";
    g.beginPath();
    g.moveTo(40, 40);
    g.lineTo(95, 40);
    g.lineTo(55, 216);
    g.lineTo(0, 216);
    g.fill();
    g.fillStyle = "white";
    g.font = "italic 900 119px Arial";
    g.fillText("LAPREWIND", 100, 170, 390);
  } else if (kind === "flag") {
    for (let i = 0; i < 32; i++)
      for (let j = 0; j < 3; j++) {
        g.fillStyle = (i + j) % 2 ? "#fff" : "#111";
        g.fillRect(i * 16, j * 86, 16, 86);
      }
  } else {
    g.fillStyle = "#13181e";
    g.fillRect(0, 0, 512, 256);
    g.fillStyle = "white";
    g.fillRect(7, 7, 498, 242);
    g.fillStyle = "#10151c";
    g.font = "italic 900 195px Arial";
    g.textAlign = "center";
    g.fillText(kind, 250, 200);
  }
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  map.wrapS = map.wrapT = T.RepeatWrapping;
  return map;
}
function details(m: Race) {
  const lane = pitPath(m);
  const d = distances(m),
    n = m.track.length,
    length = d[n];
  const objects: T.Mesh<T.BufferGeometry, T.MeshBasicMaterial>[] = pitGeometry(m);
  function strip(kind: string, side: number) {
    const positions: number[] = [],
      uv: number[] = [],
      idx: number[] = [];
    for (let i = 0; i <= n; i++) {
      const [x, y, z] = m.track[i % n],
        [a, b] = m.normals[i % n];
      const wall = kind === "wall",
        u = (d[i] / length) * Math.max(1, Math.round(length / (wall ? 6 : 4)));
      for (let j = 0; j < 2; j++) {
        const w = side * (wall ? 13.8 : 7 + j);
        positions.push(
          x + a * w,
          z + (wall ? j * 1.08 - 0.1 : 0.036),
          -y - b * w,
        );
        if (wall) uv.push(side * u, j);
        else uv.push(j, u);
      }
      if (i < n) {
        const k = i * 2;
        const w = side * (wall ? 13.8 : 7.5);
        const next = (i+1)%n;
        const [px,py] = m.track[next], [nx,ny] = m.normals[next];
        if (lane && [0,0.25,0.5,0.75,1].some(t=>nearLane(lane,
          T.MathUtils.lerp(x+a*w,px+nx*w,t),
          T.MathUtils.lerp(y+b*w,py+ny*w,t)))) continue;
        idx.push(k, k + 1, k + 2, k + 2, k + 1, k + 3);
      }
    }
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
    g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    objects.push(
      new T.Mesh(
        g,
        new T.MeshBasicMaterial({ map: texture(kind), side: T.DoubleSide }),
      ),
    );
  }
  for (const s of [-1, 1]) {
    strip("kerb", s);
    strip("wall", s);
  }
  const line = new T.Mesh(
    new T.PlaneGeometry(14, 1.32).rotateX(-Math.PI / 2),
    new T.MeshBasicMaterial({ map: texture("flag"), side: T.DoubleSide }),
  );
  const [x, y, z] = m.track[0];
  line.position.set(x, z + 0.058, -y);
  line.rotation.y = Math.atan2(m.normals[0][1], m.normals[0][0]);
  objects.push(line);
  function point(t: number) {
    t = (((t % length) + 1) % 1) * length;
    const i = Math.max(
      0,
      d.findLastIndex((v) => v <= t && v < length),
    );
    const [x, y, z] = m.track[i],
      q = m.track[(i + 1) % n];
    const f = (t - d[i]) / Math.max(0.0001, d[i + 1] - d[i]);
    return new T.Vector3(
      x + (q[0] - x) * f,
      z + (q[2] - z) * f,
      -y - (q[1] - y) * f,
    );
  }
  const bends: { t: number; angle: number }[] = [];
  for (let t = 0; t < length; t += 10) {
    const a = point(t).sub(point(t - 32)),
      b = point(t + 32).sub(point(t));
    const angle = Math.atan2(a.x * b.z - a.z * b.x, a.x * b.x + a.z * b.z);
    if (Math.abs(angle) > 0.62) bends.push({ t, angle });
  }
  const kept: number[] = [];
  const boards = [new T.Object3D(), new T.Object3D()];
  const poses: T.Matrix4[][] = [[], []];
  for (const { t, angle } of bends.sort(
    (a, b) => Math.abs(b.angle) - Math.abs(a.angle),
  )) {
    if (
      kept.some(
        (k) => Math.min(Math.abs(t - k), length - Math.abs(t - k)) < 175,
      )
    )
      continue;
    kept.push(t);
    [100, 50].forEach((dist, i) => {
      const p = point(t - dist),
        dir = point(t - dist + 2)
          .sub(point(t - dist - 2))
          .normalize();
      const b = boards[i];
      b.position
        .copy(p)
        .addScaledVector(
          new T.Vector3(dir.z, 0, -dir.x),
          Math.sign(angle) * 9.3,
        );
      b.position.y += 0.58;
      if (nearLane(lane, b.position.x, -b.position.z)) return;
      b.lookAt(p.copy(b.position).sub(dir));
      b.updateMatrix();
      poses[i].push(b.matrix.clone());
    });
  }
  poses.forEach((matrices, i) => {
    if (!matrices.length) return;
    const mesh = new T.InstancedMesh(
      new T.PlaneGeometry(2.12, 1.06),
      new T.MeshBasicMaterial({ map: texture(i ? "50" : "100") }),
      matrices.length,
    );
    matrices.forEach((matrix, j) => mesh.setMatrixAt(j, matrix));
    objects.push(mesh);
  });
  return objects;
}
export default function TrackDetails({ m }: { m: Race }) {
  const items = useMemo(() => details(m), [m]);
  useEffect(
    () => () => {
      for (const item of items) {
        if (item instanceof T.InstancedMesh) item.dispose();
        item.geometry.dispose();
        item.material.map?.dispose();
        item.material.dispose();
      }
    },
    [items],
  );
  return (
    <>
      {items.map((o) => (
        <primitive object={o} key={o.uuid} />
      ))}
    </>
  );
}
