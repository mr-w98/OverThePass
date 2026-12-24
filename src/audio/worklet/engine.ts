import { Control, Layer } from './controls';
import { Drift, LayerBuffer, Line, RATE, Random, Svf, TAU, Tap, Voices, clamp, easing, smooth, soft, wave } from './dsp';

const FIRING = [0, 0.375];
const EXHAUST_OPENS = 0.194;
const EXHAUST_CLOSES = 0.515;
const INTAKE_OPENS = 0.487;
const INTAKE_CLOSES = 0.81;
const GEAR_TEETH = [0, 11.7, 14.9, 17.3, 19.4, 21.1, 22.6];
const GEAR_WHINE = [0, 1.9, 1.55, 1.25, 1, 0.82, 0.7];
const PIPE = 0.00235;
const CHAMBER_A = 0.0047;
const CHAMBER_B = 0.00303;
const IDLE = 1350;
const LIMIT = 9120;
const LIMIT_CYCLE = 0.096;
const CAUGHT = 700;

const TICKS: readonly [number, number][] = [
  [0.012, 1],
  [0.194, 0.55],
  [0.387, 0.9],
  [0.49, 0.5],
  [0.515, 1],
  [0.569, 0.6],
  [0.81, 0.85],
  [0.862, 0.5],
  [0.89, 0.95],
  [0.185, 0.7],
];

enum Life {
  Running = 0,
  Dying = 1,
  Dead = 2,
  Cranking = 3,
}

class Cylinder {
  local = 0;
  amplitude = 0;
  memory = 0;
  offset = 0;
  front = 0;
  back = 0;
  keep = 0.99;
  breath = 1;
  opened = false;
  combusted = false;
  popAt = 2;
  popSize = 0;
  pop = 0;
  loss = 0;
  arriving = 0;
  readonly forward: Line;
  readonly backward: Line;

  constructor(readonly phase: number, readonly tone: number, length: number) {
    this.forward = new Line(length);
    this.backward = new Line(length);
  }
}

export class Engine {
  private readonly cylinders = [new Cylinder(FIRING[0], 1.07, 0.00116), new Cylinder(FIRING[1], 0.84, 0.00142)];
  private readonly pipeForward = new Tap(512);
  private readonly pipeBack = new Tap(512);
  private readonly chamberA = new Tap(512);
  private readonly chamberB = new Tap(512);
  private readonly runner = new Line(0.00131);

  private readonly soften = new Svf(900, 0.7);
  private readonly packing = new Svf(2400, 0.6);
  private readonly boom = new Svf(112, 1.05);
  private readonly body = new Svf(258, 1.35);
  private readonly bark = new Svf(520, 1.5);
  private readonly rasp = new Svf(2300, 0.8);
  private readonly floor = new Svf(46, 0.72);
  private readonly shell = new Svf(1230, 6);

  private readonly airbox = new Svf(176, 2);
  private readonly throat = new Svf(395, 2.2);
  private readonly roar = new Svf(900, 0.75);
  private readonly sip = new Svf(2600, 0.7);

  private readonly tickLow = new Svf(1140, 5);
  private readonly tickMid = new Svf(2280, 7);
  private readonly tickHigh = new Svf(4100, 8);
  private readonly block = new Svf(104, 2.6);
  private readonly cases = new Svf(214, 3);
  private readonly camChain = new Svf(2450, 0.9);
  private readonly links = new Svf(1750, 1.1);
  private readonly motor = new Svf(1450, 3);

  private readonly breeze: Drift;
  private readonly slow: Drift;
  private readonly lash: Drift;

  private life = Life.Running;
  private lifeTime = 0;
  private flare = 0;
  private cooling = 0;
  private coolWait = 0.5;
  private previousMode = 0;

  private phase = 0;
  private rpm = IDLE;
  private open = 0;
  private load = 0;
  private cut = 0;
  private lift = 0;
  private previousThrottle = 0;
  private wander = 0;
  private limiter = 0;
  private temper = 0;
  private heat = 0.2;
  private stretch = 1;
  private surge = 0;
  private strain = 0;
  private started = false;
  private tickIndex = 0;
  private readonly tickOrder = [...TICKS].sort((a, b) => a[0] - b[0]);

  private turbulence = 0;
  private tailLoss = 0;
  private tailPrevious = 0;
  private tailSlow = 0;
  private flowPrevious = 0;
  private gearPhase = 0;
  private boxPhase = 0;
  private chainPhase = 0;
  private camPhase = 0;
  private starterPhase = 0;
  private starter = 0;
  private jitter = 0;
  private readonly ear = new Float32Array(32);
  private earIndex = 0;

  constructor(private readonly random: Random, private readonly voices: Voices) {
    this.breeze = new Drift(random, 0.19);
    this.slow = new Drift(random, 1.6);
    this.lash = new Drift(random, 0.03);
  }

  get revs(): number {
    return this.rpm;
  }

  private stepLife(c: Float32Array, seconds: number): number {
    const mode = c[Control.Mode];
    this.lifeTime += seconds;

    if (mode > 0 && this.previousMode === 0 && this.life !== Life.Dead) {
      this.life = Life.Dying;
      this.lifeTime = 0;
      this.flare = 1;
    }

    if (mode === 0 && this.previousMode > 0) {
      const restarting = c[Control.Rpm] < CAUGHT;
      this.life = restarting ? Life.Cranking : Life.Running;
      this.lifeTime = 0;
      this.cooling = 0;

      if (restarting) this.crankStart();
    }

    this.previousMode = mode;
    this.flare *= Math.exp(-seconds / 0.3);

    switch (this.life) {
      case Life.Dying: {
        const target = this.lifeTime < 0.32 ? Math.min(8200, this.rpm + 1100) : this.lifeTime < 2 ? Math.min(this.rpm, c[Control.Rpm]) : 0;

        if (this.lifeTime > 0.32 && this.rpm < 260) {
          this.life = Life.Dead;
          this.cooling = 1;
          this.coolWait = 0.7;
        }

        return target;
      }

      case Life.Dead:
        this.stepCooling(seconds);

        return 0;

      case Life.Cranking:
        if (c[Control.Rpm] > CAUGHT || this.lifeTime > 2) {
          this.life = Life.Running;
          this.lifeTime = 0;
          this.flare = 0.5;
        }

        return 250 + 30 * Math.sin(this.phase * 2 * TAU);

      default:
        return c[Control.Rpm] + this.flare * 900 * (1 - smooth(1500, 3000, c[Control.Rpm]));
    }
  }

  private crankStart(): void {
    this.voices.spawn(Layer.Mechanical, 0, 1450, 0.006, 0.12, 0.1, 0.8);
    this.voices.spawn(Layer.Mechanical, 200, 620, 0.012, 0.14, 0.1, 0.5);
  }

  private stepCooling(seconds: number): void {
    this.cooling *= Math.exp(-seconds / 16);
    this.coolWait -= seconds;

    if (this.coolWait > 0) return;

    const random = this.random;
    this.coolWait = random.wait(0.42 + (1 - this.cooling) * 1.6) + 0.05;
    const pitch = random.range(2100, 5200);
    const size = this.cooling * random.heavy() * 0.05;
    const pan = random.range(-0.4, 0.4);
    this.voices.spawn(Layer.Mechanical, 0, pitch, random.range(0.012, 0.045), size, pan, 0.1);
    this.voices.spawn(Layer.Mechanical, 0, pitch * 1.63, random.range(0.006, 0.018), size * 0.5, pan);
  }

  private ignite(cylinder: Cylinder, firing: number, overrun: number, idle: number, misfire: number): void {
    const random = this.random;
    const calm = smooth(1500, 3600, this.rpm);
    const spread = 0.21 - 0.03 * calm;
    const bond = idle > 0.5 ? -0.35 : 0.3;
    cylinder.memory = bond * cylinder.memory + Math.sqrt(1 - bond * bond) * random.gauss();

    const missed = random.next() < misfire;
    this.temper += (random.gauss() - this.temper) * 0.16;
    const strength = missed ? 0.05 : 1 + cylinder.memory * spread + this.temper * 0.5;
    cylinder.amplitude = Math.max(0.015, firing * cylinder.tone * strength);
    cylinder.offset = random.gauss() * (0.0038 - 0.0011 * calm);
    cylinder.breath = clamp(1 + random.gauss() * 0.22, 0.5, 1.6);
    cylinder.combusted = false;

    const afterfire = overrun * (0.07 + 0.55 * this.lift + 0.1 * this.strain) * smooth(2100, 3800, this.rpm) + (missed ? 0.3 : 0);
    cylinder.popAt = random.next() < afterfire ? 0.2 + random.next() * 0.32 : 2;
    cylinder.popSize = (0.24 + 0.85 * random.next() * random.next() + 0.3 * this.lift) * (missed ? 0.8 : 1);
  }

  private crack(size: number): void {
    const random = this.random;
    this.voices.spawn(Layer.Exhaust, 0, random.range(150, 210), 0.022, size * 0.13, 0.28, 0.6);
    this.voices.spawn(Layer.Exhaust, 0, random.range(620, 940), 0.009, size * 0.1, 0.28, 1);
    this.voices.spawn(Layer.Exhaust, 6, random.range(1500, 2300), 0.004, size * 0.05, 0.28, 1.4);
  }

  render(c: Float32Array, layers: LayerBuffer[], frames: number, whiteA: Float32Array, whiteB: Float32Array): void {
    const seconds = frames / RATE;
    const random = this.random;

    if (!this.started) {
      this.started = true;
      this.previousMode = c[Control.Mode];
      this.rpm = this.previousMode > 0 ? 0 : c[Control.Rpm];
      this.life = this.previousMode > 0 ? Life.Dead : Life.Running;
      this.previousThrottle = c[Control.Throttle];
    }

    const rpmTarget = this.stepLife(c, seconds);
    const alive = this.life === Life.Running || (this.life === Life.Dying && this.lifeTime < 0.32);

    if (this.life === Life.Dead && this.rpm < 5) {
      this.rpm = 0;

      return;
    }

    const throttleTarget = this.life === Life.Dying ? 0.5 * this.flare : c[Control.Throttle];
    const loadTarget = this.life === Life.Dying ? 0.1 : c[Control.Load];
    const speed = this.previousMode > 0 ? 0 : c[Control.Speed];
    const damage = c[Control.EngineDamage];
    const gear = Math.round(clamp(c[Control.Gear], 0, 6));

    this.lift = Math.max(this.lift * Math.exp(-seconds / 0.85), clamp((this.previousThrottle - throttleTarget) * 6, 0, 1));
    this.surge = Math.max(this.surge * Math.exp(-seconds / 0.42), clamp((throttleTarget - this.previousThrottle) * 4, 0, 1));
    this.previousThrottle += (throttleTarget - this.previousThrottle) * easing(seconds, 0.12);

    const idle = 1 - smooth(1500, 2300, this.rpm);
    this.wander += (random.gauss() * (0.05 * idle + 0.078 * (1 - 0.35 * smooth(5200, 8200, this.rpm)) + 0.09 * damage * idle) - this.wander) * 0.02;

    this.limiter -= seconds;

    if (this.rpm > LIMIT && this.open > 0.25 && this.limiter <= 0) {
      this.limiter = LIMIT_CYCLE * random.range(0.88, 1.14);
    }

    const limiting = this.limiter > LIMIT_CYCLE * 0.42 ? 1 : 0;
    const cutTarget = Math.max(c[Control.Cut], limiting, alive ? 0 : 1);

    const revsNorm = clamp(this.rpm / 8500, 0, 1.2);
    const running = smooth(180, 700, this.rpm) * (alive ? 1 : 0);
    const turning = smooth(60, 500, this.rpm);
    const overrun = smooth(1750, 2700, this.rpm) * (1 - smooth(0.015, 0.11, this.open));
    const effort = clamp(0.62 * Math.pow(Math.max(0, this.open), 0.75) + 0.38 * Math.max(0, this.load), 0, 1);
    const climb = c[Control.Climb];
    const labour = Math.max(0, climb) * Math.max(0, this.load) * running;
    const coast = Math.max(0, -climb) * overrun;
    const lug = smooth(4300, 2300, this.rpm) * Math.max(0, this.load) * (gear > 0 ? 0.55 + 0.09 * gear : 0);
    const tall = gear > 0 ? (gear - 3) * Math.max(0, this.load) : 0;
    const ahead = smooth(13, 30, speed);
    const presence = 1.2 * (1 + 1.15 * idle + (0.4 + 0.35 * coast) * overrun + 0.24 * labour) * (1 + 0.34 * ahead * (1 - 0.6 * effort));
    const firing = running * (overrun * 0.17 + (1 - overrun) * (0.36 + 0.12 * idle + 0.64 * effort));
    const misfire = clamp(0.02 * idle + damage * (0.07 + 0.16 * idle) + 0.55 * c[Control.Traction], 0, 0.8);
    const hump = (0.05 + 0.25 * revsNorm) * (0.85 + 0.15 * effort) * turning;
    const drive = 0.85 + 1.35 * effort;
    const inverseDrive = 0.9 / soft(drive * 0.9);

    const riseKeep = Math.exp(-1 / ((0.00034 - 0.00016 * effort) * RATE));
    const fallTime = (0.0021 - 0.00085 * effort - 0.0005 * smooth(3000, 8000, this.rpm)) * RATE;

    const sway = this.slow.step(seconds);
    const gusting = this.breeze.step(seconds, 0.6 + speed * 0.05);
    const airing = 1 + gusting * (0.05 + 0.15 * smooth(5, 26, speed)) + sway * 0.09;
    const slack = this.lash.step(seconds, 1);

    this.strain = coast;
    this.heat += (clamp(0.1 + 0.95 * effort * revsNorm + 0.12 * revsNorm, 0, 1) - this.heat) * easing(seconds, 0.75);
    const stretch = 1.14 - 0.27 * this.heat + 0.012 * gusting;
    const stretchStep = (stretch - this.stretch) / frames;

    this.soften.set(500 + 1900 * effort + 700 * revsNorm + 500 * this.surge - 110 * tall, 0.7);
    this.packing.set((1450 + 2700 * effort + 900 * this.surge) * (1 - 0.22 * lug), 0.6);
    this.boom.set((104 + 26 * revsNorm + 3 * sway) * (1 - 0.12 * lug), 1.05);
    this.body.set(212 + 74 * revsNorm + 34 * this.heat + 9 * gusting, 0.85);
    this.bark.set(455 + 330 * revsNorm + 170 * effort + 90 * this.surge + 22 * gusting, 1.15);
    this.airbox.set(166 + 44 * revsNorm, 2);
    this.throat.set(355 + 150 * revsNorm + 60 * this.open, 2.1);
    this.roar.set(640 + 1050 * revsNorm, 0.8);
    this.links.set(1350 + speed * 22, 1.1);

    const area = 0.035 + 0.965 * Math.pow(Math.max(0, this.open), 1.05);
    const intakeLevel = area * (0.4 + 0.75 * revsNorm - 0.42 * revsNorm * revsNorm) * turning * (1 - 0.35 * this.cut) * (1 + 0.55 * this.surge + 0.25 * labour + 0.3 * ahead);
    const vacuum = (1 - smooth(0.05, 0.5, this.open)) * smooth(1200, 6000, this.rpm);
    const tickLevel = turning * (0.46 + 0.72 * revsNorm) * (1 + 1.6 * damage);
    const thump = turning * (0.3 + 0.7 * effort + 0.35 * lug + 0.25 * labour) * (0.5 + 0.5 * running);
    const whineLevel = running * (0.0013 + 0.007 * Math.abs(this.load) + (0.004 + 0.003 * coast) * overrun) * smooth(1700, 5400, this.rpm);
    const boxLevel = gear > 0 ? running * (0.0022 + 0.0105 * Math.abs(this.load) + 0.002 * coast) * GEAR_WHINE[gear] * smooth(2, 9, speed) : 0;
    const camLevel = turning * (0.04 + 0.075 * revsNorm) * (1 + damage);
    const chainLevel = smooth(1.5, 13, speed) * (0.012 + 0.02 * Math.abs(this.load) + 0.016 * overrun + 0.012 * labour);
    const crackle = effort * effort * (0.25 + 0.75 * revsNorm) * (0.5 + 0.3 * this.surge);
    const plain = 0.62 + 0.12 * revsNorm;
    const depth = 0.42 - 0.22 * revsNorm + 0.24 * lug + 0.26 * labour + 0.032 * tall;
    const hollow = 0.44 - 0.14 * idle - 0.12 * revsNorm;
    const growl = 0.2 + 0.56 * effort + 0.4 * revsNorm + 0.22 * this.surge;
    const breath = 0.72 - 0.36 * revsNorm;
    this.starter += ((this.life === Life.Cranking ? 1 : 0) - this.starter) * easing(seconds, 0.022);
    const cranking = this.starter > 0.01 ? this.starter : 0;

    const rpmRate = easing(1 / RATE, this.life === Life.Running ? 0.014 : this.life === Life.Cranking ? 0.03 : 0.16);
    const controlRate = easing(1 / RATE, 0.016);
    const cutRate = easing(1 / RATE, 0.005);

    const exhaust = layers[Layer.Exhaust];
    const intake = layers[Layer.Intake];
    const mechanical = layers[Layer.Mechanical];
    exhaust.active = true;
    intake.active = true;
    mechanical.active = true;

    const a = this.cylinders[0];
    const b = this.cylinders[1];

    for (let i = 0; i < frames; i++) {
      this.rpm += (rpmTarget - this.rpm) * rpmRate;
      this.open += (throttleTarget - this.open) * controlRate;
      this.load += (loadTarget - this.load) * controlRate;
      this.cut += (cutTarget - this.cut) * cutRate;

      const crank = this.phase * 2;
      const revs = Math.max(0, this.rpm * (1 + this.wander + 0.02 * idle * wave(crank + 0.1))) / 120;
      const step = revs / RATE;
      this.phase += step;

      if (this.phase >= 1) {
        this.phase -= 1;
        this.tickIndex = 0;
      }

      const white = whiteA[i];
      this.turbulence += (white - this.turbulence) * 0.4;

      let flow = 0;
      let gas = 0;
      let impact = 0;

      for (let k = 0; k < 2; k++) {
        const cylinder = k === 0 ? a : b;
        let local = this.phase - cylinder.phase;
        if (local < 0) local += 1;

        if (local < cylinder.local) {
          cylinder.opened = false;
          this.ignite(cylinder, firing * (1 - 0.95 * this.cut), overrun, idle, misfire);
        }

        cylinder.local = local;

        if (!cylinder.combusted && local > 0.012) {
          cylinder.combusted = true;
          impact += cylinder.amplitude * thump;
        }

        if (!cylinder.opened && local > EXHAUST_OPENS + cylinder.offset) {
          cylinder.opened = true;
          cylinder.front = cylinder.amplitude * 1.5;
          cylinder.back = cylinder.front;
          cylinder.keep = Math.exp(-1 / (fallTime * cylinder.breath));
        }

        if (local >= cylinder.popAt) {
          cylinder.popAt = 2;
          cylinder.pop = cylinder.popSize;

          if (cylinder.popSize > 0.45) this.crack(cylinder.popSize);
        }

        cylinder.front *= cylinder.keep;
        cylinder.back *= riseKeep;
        const blow = cylinder.front - cylinder.back;
        let source = blow * (1 + this.turbulence * (0.8 + 0.5 * cylinder.breath));
        gas += blow;

        const stroke = local - 0.25;
        if (stroke > 0 && stroke < 0.25) {
          const push = 64 * stroke * (0.25 - stroke);
          source += push * push * hump * cylinder.breath * (1 + this.turbulence * 1.7);
        }

        if (cylinder.pop > 0.0005) {
          source += cylinder.pop * (0.6 + this.turbulence * 1.1);
          cylinder.pop *= 0.9932;
        }

        source = soft(source * drive) * inverseDrive;

        const returned = cylinder.backward.read();
        cylinder.loss += (returned - cylinder.loss) * 0.55;
        const open = local > EXHAUST_OPENS && local < EXHAUST_CLOSES;
        cylinder.arriving = cylinder.forward.read();
        cylinder.forward.write(source + cylinder.loss * (open ? 0.42 : 0.83));

        const suction = (local - INTAKE_OPENS) / (INTAKE_CLOSES - INTAKE_OPENS);
        if (suction > 0 && suction < 1) {
          const lobe = 4 * suction * (1 - suction);
          flow += lobe * lobe * cylinder.tone * (0.55 + 0.45 * cylinder.breath);
        }
      }

      this.stretch += stretchStep;
      const pipeReach = PIPE * RATE * this.stretch - 1;
      const pipeReturn = this.pipeBack.read(pipeReach);
      const junction = (2 * (a.arriving + b.arriving + 1.7 * pipeReturn)) / 3.7;
      a.backward.write((junction - a.arriving) * 0.97);
      b.backward.write((junction - b.arriving) * 0.97);

      const tail = this.pipeForward.read(pipeReach);
      this.pipeForward.write((junction - pipeReturn) * 0.98);
      this.tailLoss += (tail - this.tailLoss) * 0.2;
      this.pipeBack.write(-0.5 * this.tailLoss);

      this.tailSlow += (tail - this.tailSlow) * 0.0042;
      const radiated = (tail - this.tailSlow) * 0.3 + (tail - this.tailPrevious) * (5 + 5.4 * effort);
      this.tailPrevious = tail;

      this.soften.tick(radiated);
      const echoA = this.chamberA.read(CHAMBER_A * RATE * this.stretch - 1);
      const echoB = this.chamberB.read(CHAMBER_B * RATE * this.stretch - 1);
      const inside = this.soften.low;
      this.chamberA.write(inside + echoA * 0.17);
      this.chamberB.write(inside - echoB * 0.14);
      this.packing.tick(inside * 0.82 + echoA * 0.26 - echoB * 0.2);
      const muffled = this.packing.low;
      this.boom.tick(muffled);
      this.body.tick(muffled);
      this.bark.tick(muffled);
      this.rasp.tick(this.turbulence * gas * crackle + (white - this.turbulence) * gas * crackle * 0.6);
      this.shell.tick(muffled);
      this.floor.tick(muffled * plain + this.boom.band * depth + this.body.band * hollow + this.bark.band * growl + this.shell.band * 0.07 + this.rasp.band * 0.6);
      const voice = soft(this.floor.high * presence * airing) * 0.8;

      this.ear[this.earIndex] = voice;
      exhaust.right[i] += voice;
      exhaust.left[i] += this.ear[(this.earIndex + 32 - 15) & 31] * 0.86;
      this.earIndex = (this.earIndex + 1) & 31;

      const gulp = (flow - this.flowPrevious) * RATE * 0.0011;
      this.flowPrevious = flow;
      const rush = this.turbulence * flow;
      const pressure = (gulp * 0.95 + (flow - 0.31) * 0.3) * intakeLevel + rush * intakeLevel * 0.75;
      const bounce = this.runner.read();
      this.runner.write(pressure - bounce * 0.42);
      this.airbox.tick(pressure + bounce * 0.5);
      this.throat.tick(pressure + bounce * 0.8);
      this.roar.tick(rush * intakeLevel);
      this.sip.tick(rush * vacuum);
      const induction = soft(this.airbox.band * breath + this.throat.band * (0.34 + 0.24 * this.open) + this.roar.band * (0.62 + 0.4 * revsNorm) + this.sip.band * 0.05) * 0.7;
      intake.left[i] += induction;
      intake.right[i] += induction * 0.94;

      let tick = 0;

      while (this.tickIndex < this.tickOrder.length && this.phase >= this.tickOrder[this.tickIndex][0]) {
        tick += (0.45 + random.next() * 0.95) * tickLevel * this.tickOrder[this.tickIndex][1];
        this.tickIndex++;
      }

      this.tickLow.tick(tick);
      this.tickMid.tick(tick);
      this.tickHigh.tick(tick * 0.8);
      this.block.tick(impact);
      this.cases.tick(impact + tick * 0.25);

      const rough = whiteB[i];
      this.jitter += (rough - this.jitter) * 0.012;
      this.camPhase += step * 34 * (1 + this.jitter * 0.8);
      if (this.camPhase >= 1) this.camPhase -= 1;
      const cam = this.camPhase < 0.3 ? 1 - this.camPhase * 3.333 : 0;
      this.camChain.tick(rough * cam * camLevel);

      this.gearPhase += step * 2 * 31 * (1 + this.jitter * 0.22);
      if (this.gearPhase >= 1) this.gearPhase -= 1;
      this.boxPhase += step * 2 * GEAR_TEETH[gear] * (1 + this.jitter * 0.3);
      if (this.boxPhase >= 1) this.boxPhase -= 1;
      this.chainPhase += (speed * 21.6 * (1 + this.jitter * 0.5)) / RATE;
      if (this.chainPhase >= 1) this.chainPhase -= 1;

      const link = this.chainPhase < 0.22 ? 1 - this.chainPhase * 4.545 : 0;
      this.links.tick(rough * link * chainLevel * (1 + slack * 0.6) + link * chainLevel * 0.12);
      const pulseLoad = 0.72 + 0.28 * wave(crank + 0.25) + this.jitter;
      const whine = wave(this.gearPhase) * whineLevel * pulseLoad + wave(this.boxPhase) * boxLevel * (1 + this.jitter * 3 + slack * 0.35);
      let metal = this.tickLow.band * 0.46 + this.tickMid.band * 0.34 + this.tickHigh.band * 0.22;
      metal += this.block.band * 1.35 + this.cases.band * 0.62 + this.camChain.band * 1.5 + this.links.band * 1.7 + whine;

      if (cranking > 0) {
        this.starterPhase += (196 + 26 * wave(crank * 2 + 0.25)) / RATE;
        if (this.starterPhase >= 1) this.starterPhase -= 1;
        const strain = 0.62 + 0.38 * wave(crank * 2 + 0.25);
        this.motor.tick(rough * 0.5 + (this.starterPhase * 2 - 1) * 0.6);
        metal += (this.motor.band * 0.32 + (this.starterPhase - 0.5) * 0.12) * cranking * strain;
      }

      mechanical.left[i] += metal;
      mechanical.right[i] += metal * 0.95;
    }
  }
}
