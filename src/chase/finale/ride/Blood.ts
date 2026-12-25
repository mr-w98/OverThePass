import { DynamicDrawUsage, InstancedMesh, Matrix4, MeshPhysicalMaterial, Quaternion, SphereGeometry, Vector3 } from 'three';
import { clamp, lerp, saturate, smoothstep } from '../../../core/math';
import { useAtmosphere } from '../../../render/atmosphere';
import type { Frame } from '../frame';
import { DIM } from './flesh';
import { PANE } from './Glass';
import type { Smear } from './Smear';

const COUNT = 420;
const STEP = 1 / 120;
const LIFE = 1.5;
const SHUTTER = 1 / 260;

interface Drop {
  readonly at: Vector3;
  readonly pace: Vector3;
  size: number;
  long: number;
  age: number;
  alive: boolean;
}

interface Spurt {
  readonly from: Vector3;
  readonly way: Vector3;
  readonly count: number;
  readonly speed: number;
  readonly spread: number;
  readonly least: number;
  readonly most: number;
}

const ARC = [[0, 0], [0.026, 0.0263], [0.052, 0.0579], [0.078, 0.1032], [0.104, 0.17]] as const;

const spot = new Vector3();
const pace = new Vector3();
const way = new Vector3();
const scale = new Vector3();
const turn = new Quaternion();
const matrix = new Matrix4();
const FORE = new Vector3(0, 0, 1);

const arcAt = (x: number): number => {
  const wide = Math.min(Math.abs(x), 0.104);

  for (let i = 1; i < ARC.length; i++) {
    const [x0, a0] = ARC[i - 1];
    const [x1, a1] = ARC[i];
    if (wide <= x1) return Math.sign(x) * (a0 + ((a1 - a0) * (wide - x0)) / (x1 - x0));
  }

  return Math.sign(x) * 0.17;
};

export class Blood {
  readonly mesh: InstancedMesh;

  private readonly drops: Drop[] = Array.from({ length: COUNT }, () => ({ at: new Vector3(), pace: new Vector3(), size: 0, long: 1, age: 0, alive: false }));
  private slot = 0;
  private seed = 7;
  private owed = 0;

  constructor(private readonly smear: Smear) {
    const material = new MeshPhysicalMaterial({ color: 0x3a0304, metalness: 0, roughness: 0.22, clearcoat: 0.6, clearcoatRoughness: 0.08 });
    material.defines = { ...material.defines, CHASE: 1, CLOSE_SKIN: '' };
    useAtmosphere(
      material,
      (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_maps>', DIM);
      },
      'ride-blood',
    );
    this.mesh = new InstancedMesh(new SphereGeometry(1, 10, 8), material, COUNT);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.name = 'ride-blood';
    this.hide();
  }

  private hide(): void {
    matrix.makeScale(0, 0, 0);
    for (let i = 0; i < COUNT; i++) this.mesh.setMatrixAt(i, matrix);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.visible = false;
  }

  private random(): number {
    this.seed = (this.seed * 48271) % 2147483647;

    return this.seed / 2147483647;
  }

  spurt({ from, way: aim, count, speed, spread, least, most }: Spurt): void {
    for (let i = 0; i < count; i++) {
      const drop = this.drops[this.slot];
      this.slot = (this.slot + 1) % COUNT;
      const share = this.random();
      drop.at.copy(from).add(spot.set(this.random() - 0.5, this.random() - 0.5, this.random() - 0.5).multiplyScalar(0.022));
      drop.pace.copy(aim).multiplyScalar(speed * (0.35 + 0.9 * share)).add(spot.set(this.random() - 0.5, this.random() - 0.5, this.random() - 0.5).multiplyScalar(spread * speed));
      drop.size = least + (most - least) * this.random() ** 3;
      drop.long = 1 + 2.4 * this.random();
      drop.age = 0;
      drop.alive = true;
    }
  }

  step(dt: number, wind: number, head: Frame, spared: boolean): void {
    this.owed += dt;

    while (this.owed >= STEP) {
      this.owed -= STEP;
      this.fly(wind, head, spared);
    }

    this.draw(head);
  }

  private fly(wind: number, head: Frame, spared: boolean): void {
    for (const drop of this.drops) {
      if (!drop.alive) continue;

      drop.age += STEP;
      const drag = clamp(0.0075 / drop.size, 1.2, 14);
      const eddy = Math.sin(drop.age * 31 + drop.size * 9000) * 0.35;
      pace.set(eddy, 0.6 + eddy, wind).sub(drop.pace);
      drop.pace.addScaledVector(pace, 1 - Math.exp(-drag * STEP));
      drop.pace.y -= 9.8 * STEP;
      drop.at.addScaledVector(drop.pace, STEP);

      if (drop.age > LIFE || drop.at.z > 1.6 || drop.at.y < 0.2) {
        drop.alive = false;
        continue;
      }

      head.into(drop.at, spot);
      const wide = Math.abs(spot.x);
      const glass = -0.1045 + wide * wide * (5.4 + 58 * wide);
      if (wide > 0.1 || spot.y < PANE.low || spot.y > PANE.low + PANE.high || spot.z < glass || spot.z > glass + 0.06) continue;

      way.copy(drop.pace).applyQuaternion(turn.copy(head.turn).invert());
      drop.alive = false;
      if (spared && (spot.x / 0.062) ** 2 + (spot.y / 0.05) ** 2 < 1) continue;

      this.smear.hit(arcAt(spot.x), spot.y - (PANE.low + PANE.high / 2), saturate((drop.size / 0.0042) ** 3), way.x * 0.02, way.y * 0.02);
    }
  }

  private draw(head: Frame): void {
    const { mesh, drops } = this;
    let any = false;

    drops.forEach((drop, i) => {
      if (!drop.alive) {
        matrix.makeScale(0, 0, 0);
      } else {
        any = true;
        const speed = drop.pace.length();
        way.copy(drop.pace).normalize();
        const near = smoothstep(0.1, 0.34, drop.at.distanceTo(head.at));
        const stretch = 1 + Math.min(13, (speed * SHUTTER * drop.long) / drop.size);
        const thin = Math.max(0.3, 1 / Math.sqrt(stretch)) * lerp(0.35, 1, near);
        turn.setFromUnitVectors(FORE, way);
        scale.set(drop.size * thin, drop.size * thin, drop.size * stretch);
        matrix.compose(drop.at, turn, scale);
      }

      mesh.setMatrixAt(i, matrix);
    });
    mesh.visible = any;
    if (any) mesh.instanceMatrix.needsUpdate = true;
  }

  reset(): void {
    for (const drop of this.drops) drop.alive = false;
    this.owed = 0;
    this.seed = 7;
    this.slot = 0;
    this.hide();
  }
}
