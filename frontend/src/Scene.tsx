import TrackDetails from "./TrackDetails";
import { laneHeight, nearLane, pitPath } from "./PitLane";
import { Separation } from "./separation";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { sampleCar } from "./motion";
import { memo, useMemo, useEffect, useRef } from "react";
import * as T from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { useLoader } from "@react-three/fiber";
import { CameraRig } from "./CameraRig";
import { makeFleet } from "./Fleet";
import type { Race, Stream } from "./useRaceStream";

function ribbon(
  m: Race,
  a: number,
  b: number,
  h: number,
  from = 0,
  to = m.track.length,
  extrude = false,
) {
  const vertices: number[] = [],
    indices: number[] = [];
  for (let i = from; i <= to; i++) {
    const j = i % m.track.length,
      [x, y, z] = m.track[j],
      [nx, ny] = m.normals[j];
    for (const w of [a, b]) vertices.push(x + w * nx, z + h, -y - w * ny);
    if (extrude)
      for (const w of [a, b]) vertices.push(x + w * nx, z + h - 2, -y - w * ny);
    if (i === to) break;

    const stride = extrude ? 4 : 2,
      k = (i - from) * stride;
    function quad(u: number, v: number) {
      indices.push(
        k + u,
        k + stride + u,
        k + v,
        k + v,
        k + stride + u,
        k + stride + v,
      );
    }
    quad(0, 1);
    if (extrude) {
      quad(2, 0);
      quad(1, 3);
      quad(3, 2);
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(vertices, 3));
  if (extrude) {
    const uv: number[] = [];
    let dist = 0;
    for (let i = 0; i <= m.track.length; i++) {
      const [x, y] = m.track[i % m.track.length],
        prev = m.track[Math.max(0, i - 1)];
      dist += Math.hypot(x - prev[0], y - prev[1]);
      uv.push(0, dist / 9, 1, dist / 9, 0, dist / 9, 1, dist / 9);
    }
    g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  }
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}
// Distance-spaced track markers and a lightly mottled racing surface
// provide optical flow without world-space camera shake.
function verge(m: Race) {
  const lane = pitPath(m);
  const points: number[] = [];
  let step = 0;
  for (let i = 0; i < m.track.length; i++) {
    const [x, y, z] = m.track[i],
      [u, v, w] = m.track[(i + 1) % m.track.length],
      [nx, ny] = m.normals[i];
    const len = Math.hypot(u - x, v - y);
    if (!len) continue;
    for (; step < len; step += 24) {
      const t = step / len;
      for (const k of [-1, 1]) {
        if (nearLane(lane, x+(u-x)*t+nx*k*10.7,y+(v-y)*t+ny*k*10.7)) continue;
        points.push(
          x + (u - x) * t + nx * k * 10.7,
          z + (w - z) * t,
          -(y + (v - y) * t + ny * k * 10.7),
        );
      }
    }
    step -= len;
  }
  const mat = new T.Matrix4();
  return [0, 1].map((i) => {
    const mesh = new T.InstancedMesh(
      new T.BoxGeometry(0.22, i ? 0.21 : 0.73, 0.22),
      new T.MeshBasicMaterial({ color: i ? "#ef4735" : "#e6e9eb" }),
      points.length / 3,
    );
    for (let j = 0; j < points.length; j += 3)
      mesh.setMatrixAt(
        j / 3,
        mat.makeTranslation(
          points[j],
          points[j + 1] + (i ? 0.79 : 0.32),
          points[j + 2],
        ),
      );
    return mesh;
  });
}
function asphalt() {
  const N = 256,
    data = new Uint8Array(N * N * 4);
  for (let j = 0; j < N * N; j++) {
    const x = (j % N) / N;
    const g =
      202 + Math.random() * 51 - 14 * Math.pow(Math.cos(x * 4 * Math.PI), 8);
    data.set([g, g, g, 255], j * 4);
  }
  const tex = new T.DataTexture(data, N, N);
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.magFilter = T.LinearFilter;
  tex.minFilter = T.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}
function Track({ m }: { m: Race }) {
  const markers = useMemo(() => verge(m), [m]);
  const map = useMemo(asphalt, []);
  useEffect(
    () => () => {
      map.dispose();
      for (const mesh of markers) {
        mesh.dispose();
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
    },
    [markers, map],
  );
  const parts = useMemo(
    () =>
      [
        [ribbon(m, -7, 7, 0, 0, m.track.length, true), "#444d61"],
        ...[-15, 7].map(
          (w) => [ribbon(m, w, w + 8, -0.09), "#355e48"] as const,
        ),
        ...[-7, 6.65].map(
          (w) => [ribbon(m, w, w + 0.35, 0.08), "#d0d9e8"] as const,
        ),
        ...m.drsZones.map(
          ([s, e]) => [ribbon(m, 8.05, 8.56, 0.15, s, e), "#24e6a8"] as const,
        ),
      ] as const,
    [m],
  );
  return (
    <>
      <TrackDetails m={m} />
      {markers.map((mesh) => (
        <primitive key={mesh.uuid} object={mesh} />
      ))}
      {parts.map(([g, c], i) => (
        <mesh key={i} geometry={g}>
          <meshBasicMaterial
            color={c}
            map={i === 0 ? map : null}
            side={T.DoubleSide}
          />
        </mesh>
      ))}
    </>
  );
}
type Props = {
  s: Stream;
  selected: number;
  chase: boolean;
  mode: number;
  exact: boolean;
  quality: string;
  select: (i: number) => void;
};
function World({ s, selected, chase, mode, select, exact, quality }: Props) {
  const { camera, gl, setDpr } = useThree();
  const perf = useRef({ frames: 0, seconds: 0 });
  const auto = quality === "Auto";
  useEffect(() => {
    if (!auto) return;
    const ceiling = Math.min(devicePixelRatio, 1.25);
    setDpr(ceiling);
    const timer = setInterval(() => {
      const stats = perf.current;
      if (stats.seconds < 1) return;
      const fps = stats.frames / stats.seconds,
        current = gl.getPixelRatio();
      if (fps < 46 && current > 0.7) setDpr(Math.max(0.7, current - 0.2));
      else if (fps > 58 && current < ceiling)
        setDpr(Math.min(ceiling, current + 0.1));
      stats.seconds = stats.frames = 0;
    }, 1600);
    return () => clearInterval(timer);
  }, [auto, setDpr, gl]);
  const separation = useMemo(() => new Separation(s.m), [s]);
  const lane = useMemo(() => pitPath(s.m), [s]);
  const { scene } = useLoader(
    GLTFLoader,
    import.meta.env.BASE_URL + "laprewind03.glb",
  );
  const fleet = useMemo(() => makeFleet(scene, s.m), [scene, s]);
  useEffect(() => () => fleet.dispose(), [fleet]);
  const rig = useMemo(() => new CameraRig(), []);
  const cars = useMemo(() => s.m.drivers.map(() => new T.Group()), [s]);
  const marker = useRef<T.Mesh>(null);
  const elapsedRef = useRef(s.time);
  const controls = useMemo(
    () => new OrbitControls(camera, gl.domElement),
    [camera, gl],
  );
  const extent = useMemo(
    () => Math.max(...s.m.track.map(([x, y]) => Math.hypot(x, y))),
    [s],
  );
  const last = useRef({
    revision: -1,
    selected: -1,
    chase: false,
    mode: 0,
    tracking: false,
    exact,
  });

  const previous = useMemo(() => new T.Quaternion(), []);
  const [target, dir] = useMemo(() => [new T.Vector3(), new T.Vector3()], []);
  useEffect(() => () => controls.dispose(), [controls]);
  useEffect(() => {
    controls.enabled = !chase;
    if (!chase) {
      if (camera instanceof T.PerspectiveCamera) {
        camera.fov = 48;
        camera.updateProjectionMatrix();
      }
      camera.position.set(0, extent * 2.38, extent * 1.26);
      controls.target.set(0, 0, 0);
      controls.maxPolarAngle = 1.52;
      controls.minDistance = 9;
      controls.update();
    }
  }, [chase, controls, camera, extent]);
  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    s.advance(dt);
    if (auto && s.playing && delta < 0.25) {
      const stats = perf.current;
      stats.frames++;
      stats.seconds += delta;
    }
    const before = s.frame(-1),
      a = s.frame(),
      b = s.frame(1),
      after = s.frame(2);
    const f = (s.time * s.m.tickRate) % 1;
    const state = last.current;
    const seek = state.revision !== s.revision || state.exact !== exact;
    const reset =
      seek ||
      state.selected !== selected ||
      state.chase !== chase ||
      (state.mode !== mode && !(state.mode <= 2 && mode <= 2)) ||
      !state.tracking;
    state.tracking = false;
    if (!a || !b || !before || !after) {
      if (seek) {
        fleet.root.visible = false;
        if (marker.current) marker.current.visible = false;
      }
      return;
    }
    state.revision = s.revision;
    state.exact = exact;
    state.selected = selected;
    state.chase = chase;
    state.mode = mode;
    cars.forEach((car, i) => {
      if (!car) return;
      const snap = seek || !car.visible;
      car.visible = !!a[i]?.[15];
      if (!car.visible) return;
      const p = a[i],
        q = b[i];
      sampleCar(before[i], p, q, after[i], exact ? 0 : f, car.position, dir);
      if (lane && !exact) laneHeight(lane, car.position, dir, !!p[13]);
      // At rest the spline can have a zero tangent. Initialise from the
      // nearest centreline instead of inheriting a heading from a prior seek.
      if (snap && (dir.lengthSq() <= 0.0004 || p[4] < 2)) {
        const track = s.m.track;
        let closest = Infinity,
          k = 0;
        for (let j = 0; j < track.length; j++) {
          const [x, y, z] = track[j];
          const distance = (x - p[0]) ** 2 + (y - p[1]) ** 2 + (z - p[2]) ** 2;
          if (distance < closest) {
            closest = distance;
            k = j;
          }
        }
        const prev = track[(k + track.length - 1) % track.length],
          next = track[(k + 1) % track.length];
        dir.set(next[0] - prev[0], next[2] - prev[2], prev[1] - next[1]);
      }
      if ((snap || p[4] >= 2) && dir.lengthSq() > 0.0004) {
        target.copy(car.position).add(dir);
        previous.copy(car.quaternion);
        car.lookAt(target);
        if (!snap) car.quaternion.slerp(previous, Math.exp(-22 * dt));
      }
      car.scale.setScalar(
        chase
          ? 1
          : T.MathUtils.clamp(
              camera.position.distanceTo(car.position) / 110,
              1,
              9,
            ),
      );
    });
    if (!exact)
      separation.apply(cars, a, s.time, s.playing && !s.waiting ? dt : 0, seek);
    const car = cars[selected];
    if (car?.visible && chase) {
      const p = a[selected],
        q = b[selected];
      state.tracking = true;
      const speed = T.MathUtils.lerp(p[4], q?.[15] ? q[4] : p[4], f);
      rig.update(camera, car, mode, dt, speed, p[6], !!p[7], reset);
    }
    if (marker.current) {
      marker.current.visible = !chase && car.visible;
      marker.current.position.copy(car.position);
      marker.current.scale.copy(car.scale);
    }
    fleet.root.visible = true;
    fleet.update(
      cars,
      a,
      camera,
      dt,
      Math.max(0, s.time - elapsedRef.current),
      seek,
      quality === "Low",
      selected,
    );
    elapsedRef.current = s.time;
    if (!chase) controls.update();
  });
  return (
    <>
      {chase && <fog attach="fog" args={["#192939", 75, 460]} />}
      <ambientLight intensity={1.65} />
      <directionalLight position={[100, 300, 150]} intensity={2.2} />
      <gridHelper
        args={[10000, 200, "#203044", "#182536"]}
        position={[0, -100, 0]}
      />
      <Track m={s.m} />
      <primitive
        object={fleet.root}
        onClick={(e: import("@react-three/fiber").ThreeEvent<MouseEvent>) => {
          const id = e.object.userData.ids?.[e.instanceId ?? -1];
          if (id !== undefined) {
            e.stopPropagation();
            select(id);
          }
        }}
      />
      <mesh ref={marker} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[3, 3.24, 48]} />
        <meshBasicMaterial color="white" side={T.DoubleSide} />
      </mesh>
    </>
  );
}
function Scene(props: Props) {
  return (
    <Canvas
      dpr={
        props.quality === "Low"
          ? 0.75
          : props.quality === "Medium"
            ? 1
            : props.quality === "High"
              ? [1, 2]
              : [1, 1.6]
      }
      gl={{ powerPreference: "high-performance" }}
      camera={{ fov: 48, near: 0.15, far: 18000 }}
    >
      <World {...props} />
    </Canvas>
  );
}

export default memo(Scene);
