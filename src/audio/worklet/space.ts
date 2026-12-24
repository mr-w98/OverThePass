import { Control, Layer } from './controls';
import { LayerBuffer, RATE, Svf, Tap, easing } from './dsp';

const SIZES = [1447, 1871, 2389, 2999];

export class Space {
  private readonly slap = new Tap(16384);
  private readonly walls = [0, 0];
  private readonly distance = [2600, 3400];
  private readonly soften = [new Svf(1500, 0.6), new Svf(1500, 0.6)];
  private readonly lines = SIZES.map((size) => new Float32Array(Math.round((size * RATE) / 48000)));
  private readonly heads = [0, 0, 0, 0];
  private readonly damp = [0, 0, 0, 0];
  private readonly input = new Svf(2600, 0.6);
  private readonly floor = new Svf(120, 0.7);
  private send = 0;
  private quiet = 2;

  render(c: Float32Array, layers: LayerBuffer[], frames: number): void {
    const seconds = frames / RATE;
    const roof = c[Control.Shelter];
    const forest = c[Control.Canopy] * (1 - roof);
    const left = c[Control.EchoLeft];
    const right = c[Control.EchoRight];
    const wanted = 0.36 * roof + 0.24 * forest + 0.1 * (left + right) + 0.035 * (1 - 0.7 * c[Control.Dusk]);
    this.send += (wanted - this.send) * easing(seconds, 0.12);
    this.walls[0] += (left * 0.78 + roof * 0.16 - this.walls[0]) * easing(seconds, 0.1);
    this.walls[1] += (right * 0.78 + roof * 0.3 - this.walls[1]) * easing(seconds, 0.1);
    this.floor.set(120 + 130 * roof, 0.7);
    const wantLeft = RATE * (roof > 0.5 ? 0.021 : 0.092 - 0.055 * left);
    const wantRight = RATE * (roof > 0.5 ? 0.0117 : 0.101 - 0.06 * right);

    const exhaust = layers[Layer.Exhaust];
    const intake = layers[Layer.Intake];
    const knock = layers[Layer.Knock];
    const scrape = layers[Layer.Scrape];
    const crash = layers[Layer.Crash];
    const skid = layers[Layer.Skid];
    const out = layers[Layer.Space];
    const sounding = exhaust.active || knock.active || scrape.active || crash.active || skid.active;
    this.quiet = sounding ? 0 : this.quiet + seconds;

    if (this.quiet > 1.6) return;

    out.active = true;
    const keep = 0.52 + 0.17 * roof + 0.1 * forest;
    const shade = 0.34 + 0.24 * roof;
    const slide = 1 / (RATE * 0.35);

    for (let i = 0; i < frames; i++) {
      let source = 0;
      if (exhaust.active) source += (exhaust.left[i] + exhaust.right[i]) * 0.6 + (intake.left[i] + intake.right[i]) * 0.25;
      if (knock.active) source += (knock.left[i] + knock.right[i]) * 0.3;
      if (scrape.active) source += (scrape.left[i] + scrape.right[i]) * 0.5;
      if (crash.active) source += (crash.left[i] + crash.right[i]) * 0.5;
      if (skid.active) source += (skid.left[i] + skid.right[i]) * 0.4;

      this.slap.write(source);
      this.distance[0] += (wantLeft - this.distance[0]) * slide;
      this.distance[1] += (wantRight - this.distance[1]) * slide;
      this.soften[0].tick(this.slap.read(this.distance[0]));
      this.soften[1].tick(this.slap.read(this.distance[1]));
      const slapLeft = this.soften[0].low * this.walls[0];
      const slapRight = this.soften[1].low * this.walls[1];

      this.input.tick(source);
      this.floor.tick(this.input.low);
      const feed = this.floor.high * this.send + (slapLeft + slapRight) * 0.3;
      let sum = 0;

      for (let k = 0; k < 4; k++) {
        const line = this.lines[k];
        const value = line[this.heads[k]];
        this.damp[k] += (value - this.damp[k]) * shade;
        sum += this.damp[k];
      }

      const share = sum * 0.5;

      for (let k = 0; k < 4; k++) {
        const line = this.lines[k];
        line[this.heads[k]] = feed + (this.damp[k] - share) * keep;
        this.heads[k] = this.heads[k] + 1 === line.length ? 0 : this.heads[k] + 1;
      }

      out.left[i] += (this.damp[0] - this.damp[2]) * 0.55 + slapLeft + slapRight * 0.18;
      out.right[i] += (this.damp[1] - this.damp[3]) * 0.55 + slapRight + slapLeft * 0.18;
    }
  }
}
