import * as T from "three";
export class CameraRig {
  heading = new T.Quaternion();
  aim = new T.Vector3();
  eye = new T.Vector3();
  anchor = new T.Vector3();
  offset = new T.Vector3();
  forward = new T.Vector3();
  last = new T.Vector3();
  tvOrigin = new T.Vector3();
  ready = false;
  update(
    camera: T.Camera,
    car: T.Group,
    mode: number,
    dt: number,
    speed: number,
    load: number,
    braking: boolean,
    reset: boolean,
  ) {
    const pos = car.position,
      q = car.quaternion;
    const cut = reset || !this.ready || pos.distanceToSquared(this.last) > 625;
    this.last.copy(pos);
    this.ready = true;
    const damp = (rate: number) => (cut ? 1 : 1 - Math.exp(-dt * rate));
    this.heading.slerp(q, damp(5.6));
    // Bound lag through fast hairpins, even at 4x.
    const lag = this.heading.angleTo(q);
    if (lag > 0.57) this.heading.slerp(q, 1 - 0.57 / lag);
    this.forward.set(0, 0, 1).applyQuaternion(q);
    const fast = T.MathUtils.smoothstep(speed, 85, 315);
    const close = mode === 2;
    let fov = 50 + fast * (7 + (3 * load) / 100);
    if (cut) this.aim.set(0, 0, 0);
    if (mode === 3) {
      this.eye.set(0, 1.485, -0.54).applyQuaternion(q).add(pos);
      this.aim.set(0, 0.81, 8).applyQuaternion(q).add(pos);
      fov = 71;
    } else if (mode === 4) {
      // Hold the camera in world space between cuts.
      if (cut || this.tvOrigin.distanceToSquared(pos) > 68 ** 2) {
        this.tvOrigin.copy(pos);
        this.eye.set(11, 3.9, 48).applyQuaternion(q).add(pos);
      }
      this.aim.copy(pos).addScaledVector(this.forward, 1.3);
      this.aim.y += 0.55;
      fov = T.MathUtils.clamp(
        580 / Math.max(1, this.eye.distanceTo(pos)),
        15,
        54,
      );
    } else {
      // Dampen the boom in car-relative coordinates. World-space damping alone
      // adds speed-dependent lag, particularly in accelerated replays.
      const back = (close ? 6.85 : 9.45) + 0.85 * fast - (braking ? 0.5 : 0);
      this.offset
        .set(0, (close ? 1.88 : 3.13) + fast * 0.21, -back)
        .applyQuaternion(this.heading);
      this.anchor.lerp(this.offset, damp(13));
      this.eye.copy(pos).add(this.anchor);
      this.offset.set(0, 0.59, close ? 2.8 : 4.3).applyQuaternion(q);
      this.aim.lerp(this.offset, damp(9));
    }
    if (mode === 1 || mode === 2) this.offset.copy(this.aim).add(pos);
    else this.offset.copy(this.aim);
    camera.position.copy(this.eye);
    camera.lookAt(this.offset);
    if (
      camera instanceof T.PerspectiveCamera &&
      Math.abs(fov - camera.fov) > 0.001
    ) {
      camera.fov += damp(mode === 4 ? 16 : 6) * (fov - camera.fov);
      camera.updateProjectionMatrix();
    }
  }
}
