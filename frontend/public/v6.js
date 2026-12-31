// 4-stroke crank degrees, alternating bank A/B. One cycle is two revolutions.
const gaps = [90, 150, 90, 150, 90, 150],
  cylinderGain = [1, 0.96, 1.035, 0.985, 0.975, 1.02];
const tau = 2 * Math.PI,
  rate = 4 * sampleRate;
const clean = (x) => (Math.abs(x) < 1e-15 ? 0 : x);
const coeff = (t) => 1 - Math.exp(-1 / (sampleRate * t));
const rpmLag = coeff(0.024),
  loadLag = coeff(0.012),
  spoolLag = coeff(0.14);
const dcPole = Math.exp((-tau * 34) / rate);
const bright = coeff(1 / (tau * 3200)),
  sprayLow = coeff(1 / (tau * 850)),
  sprayHigh = coeff(1 / (tau * 4200));
// Windowed sinc low-pass before 4:1 decimation. Unity passband gain.
const fir = new Float64Array(64);
let sum = 0;
for (let i = 0; i < 64; i++) {
  const x = i - 31.5;
  fir[i] =
    (Math.sin(0.21 * Math.PI * x) / (Math.PI * x)) *
    (0.42 -
      0.5 * Math.cos((tau * i) / 63) +
      0.08 * Math.cos((2 * tau * i) / 63));
  sum += fir[i];
}
for (let i = 0; i < 64; i++) fir[i] /= sum;
class Runner {
  constructor(delay, tuning) {
    this.pipe = new Float32Array(Math.round(delay * rate));
    this.tuning = tuning;
    this.head = this.front = this.x = this.y = this.reflection = 0;
    this.decay = Math.exp(-1 / (0.00145 * rate));
    this.edge = Math.exp(-1 / (0.000135 * rate));
    this.loss = 1 - Math.exp((-tau * 6300) / rate);
    this.c = 1;
    this.s = 0;
  }
  // Seed the decaying pressure modes at their exact age since ignition.
  ignite(age, rpm, amplitude) {
    const w = (tau * (310 + 0.039 * rpm) * this.tuning) / rate;
    this.c = Math.cos(w) * this.decay;
    this.s = Math.sin(w) * this.decay;
    // Integrate only the occupied fraction of the crossing sample.
    this.partial = amplitude * Math.pow(this.edge, age);
    this.front += this.partial * age;
    this.partial *= 1 - age;
    const body = amplitude * Math.pow(this.decay, age);
    this.x += body * Math.cos(w * age);
    this.y += body * Math.sin(w * age);
  }
  tick() {
    const pressure = this.front * 1.35 + this.y * 0.69;
    this.front = clean((this.front + (this.partial || 0)) * this.edge);
    this.partial = 0;
    const x = this.x;
    this.x = clean(x * this.c - this.y * this.s);
    this.y = clean(x * this.s + this.y * this.c);
    const echo = this.pipe[this.head];
    this.reflection = clean(
      this.reflection + this.loss * (echo - this.reflection),
    );
    this.pipe[this.head] = clean(pressure + 0.56 * this.reflection);
    if (++this.head === this.pipe.length) this.head = 0;
    return pressure * 0.67 + echo * 0.81;
  }
}
class V6 extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      ["rpm", 4000, 4000, 12800],
      ["load", 0, 0, 1],
      ["speed", 0, 0, 400],
      ["gear", 0, -1, 9],
      ["cold", 0, 0, 1],
      ["wet", 0, 0, 1],
      ["source", 0, 0, 1000000],
    ].map(([name, defaultValue, minValue, maxValue]) => ({
      name,
      defaultValue,
      minValue,
      maxValue,
      automationRate: name === "rpm" ? "a-rate" : "k-rate",
    }));
  }
  constructor() {
    super();
    this.a = new Runner(0.00172, 0.968);
    this.b = new Runner(0.00193, 1.045);
    this.buffer = new Float32Array(64);
    this.head = this.next = this.cylinder = this.count = 0;
    this.previous = this.dc = this.low = this.band = this.base = 0;
    this.turbo = this.motor = this.box = this.limit = this.spool = 0;
    this.cut = this.burst = this.cool = this.wet = this.speed = this.load = 0;
    this.flow = this.flutter = 0;
    // A damped intake resonance driven by the exhaust pulse train.
    this.inlet = this.intakeLow = this.vent = 0;
    this.inletRate = 2 * Math.sin((Math.PI * 365) / sampleRate);
    this.source = -1;
    this.rpm = 4000;
  }
  process(_, outputs, p) {
    const out = outputs[0][0],
      gear = p.gear[0],
      load = p.load[0];
    if (this.source !== p.source[0]) {
      this.source = p.source[0];
      this.vent = this.inlet = this.intakeLow = this.cut = this.burst = 0;
      this.load = this.lastLoad = load;
      this.rpm = p.rpm[0];
      this.speed = p.speed[0];
      this.gear = gear;
    }
    if (this.lastLoad - load > 0.32)
      this.vent = this.spool * (this.lastLoad - load);
    if (gear !== this.gear) {
      this.cut = Math.round(sampleRate * (gear > this.gear ? 0.036 : 0.021));
      this.burst = 1;
    } else if (this.lastLoad - load > 0.32)
      this.burst = Math.max(this.burst, 0.42);
    this.gear = gear;
    this.lastLoad = load;
    for (let i = 0; i < out.length; i++) {
      this.rpm += rpmLag * (p.rpm[p.rpm.length === 1 ? 0 : i] - this.rpm);
      this.load = clean(this.load + loadLag * (load - this.load));
      this.speed = clean(this.speed + rpmLag * (p.speed[0] - this.speed));
      this.cool = clean(this.cool + spoolLag * (p.cold[0] - this.cool));
      this.wet = clean(this.wet + spoolLag * (p.wet[0] - this.wet));
      const throttle = this.load,
        road = this.speed / 350;
      this.limit = (this.limit + 17 / sampleRate) % 1;
      const limiting = this.rpm > 12650;
      const rpm =
        this.rpm - (limiting ? 75 * (1 + Math.sin(tau * this.limit)) : 0);
      const step = (rpm * 6) / rate;
      const noise = Math.random() * 2 - 1;
      // Slow manifold pressure variation and broadband rush through the collectors.
      this.flutter = clean(
        this.flutter + (560 / sampleRate) * (noise - this.flutter),
      );
      this.flow = clean(this.flow + sprayHigh * (noise - this.flow));
      if (this.cut > 0) this.cut--;
      this.burst = clean(this.burst * (1 - 36 / sampleRate));
      const pop = this.burst * (noise > 0.962 ? 1.8 : noise * 0.23);
      for (let k = 0; k < 4; k++) {
        this.next -= step;
        if (this.next <= 0) {
          const n = this.cylinder,
            age = -this.next / step;
          if (!this.cut && !(limiting && this.count % 5 === 0)) {
            const amp =
              (0.5 + 0.68 * throttle) *
              cylinderGain[n] *
              (1 + 0.16 * noise + 0.26 * this.flutter);
            (n % 2 ? this.b : this.a).ignite(age, rpm, amp);
          }
          this.next += gaps[n];
          this.cylinder = (n + 1) % 6;
          this.count++;
        }
        const pulse = this.a.tick() + this.b.tick();
        const rush =
          this.flow * (0.045 + throttle * 0.13 + Math.abs(pulse) * 0.28);
        const pressure = pulse + rush + pop;
        const clipped = Math.tanh(pressure * (1.14 + 0.58 * throttle));
        this.dc = clean(clipped - this.previous + dcPole * this.dc);
        this.previous = clipped;
        this.buffer[this.head] = this.dc;
        this.head = (this.head + 1) & 63;
      }
      let body = 0;
      for (let j = 0; j < 64; j++)
        body += fir[j] * this.buffer[(this.head + j) & 63];
      this.low = clean(this.low + bright * (body - this.low));
      body += (0.4 + 0.15 * this.cool) * (body - this.low);
      const rev = rpm / 12800;
      this.spool = clean(
        this.spool + spoolLag * (rev * (0.32 + 0.68 * throttle) - this.spool),
      );
      this.turbo =
        (this.turbo + (1050 + 3180 * this.spool + 240 * road) / sampleRate) % 1;
      this.motor = (this.motor + (rpm * 0.195 + 460 * road) / sampleRate) % 1;
      this.box =
        (this.box + (480 + 2080 * road + rpm * 0.032) / sampleRate) % 1;
      const whine =
        0.01 * this.spool * Math.sin(tau * this.turbo) +
        0.005 * rev * (0.3 + 0.7 * throttle) * Math.sin(tau * this.motor) +
        0.008 * road * (1 - 0.45 * throttle) * Math.sin(tau * this.box);
      this.base += sprayLow * (noise - this.base);
      this.band += sprayHigh * (noise - this.band);
      this.intakeLow = clean(this.intakeLow + this.inletRate * this.inlet);
      this.inlet = clean(
        this.inlet +
          this.inletRate * (body - this.intakeLow - 0.65 * this.inlet),
      );
      this.vent = clean(this.vent * (1 - 10 / sampleRate));
      const hiss =
        (this.band - this.base) * (0.115 * this.wet * road + 0.18 * this.vent);
      const intake = 0.035 * throttle * this.inlet;
      out[i] = (0.39 + 0.125 * throttle) * body + intake + whine + hiss;
    }
    return true;
  }
}
registerProcessor("laprewind-v6", V6);
