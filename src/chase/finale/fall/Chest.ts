import { Bone, BufferAttribute, type BufferGeometry, DetachedBindMode, Group, Matrix4, type MeshPhysicalMaterial, Object3D, Quaternion, Skeleton as Bones, SkinnedMesh, Vector3 } from 'three';
import { clamp, hash2, lerp, noise2, saturate, smoothstep } from '../../../core/math';
import type { Creature } from '../../creature/Creature';
import type { Joint } from '../../creature/Skeleton';
import { ACT as FALL } from './beats';
import { BARS, type ChestUniforms, createCaulMaterial, createChestUniforms, createFrontMaterial, createPeopleMaterial, createTissueMaterial } from './chestMaterial';
import { type ChestAssets, type Organ, ORGANS } from './library';

const DEGREE = Math.PI / 180;
const ONE = new Vector3(1, 1, 1);
const RIBS = 7;
const PRESS_FROM = 3;
const PINNED = 5;
const PRESSED = [
  [-3, -82, -35, -18, 68],
  [8, -78, -34, -16, 77],
  [-1, -78, -39, -16, 74],
  [-4, -67, -18, -7, 81],
] as const;

const CAGE = [
  [69, -13, -26, -31, -36],
  [74, -19, -32, -27, -39],
  [57, 6, -34, -20, -52],
  [62, -7, -33, -20, -58],
  [40, 9, -62, -58, -24],
  [43, 10, -66, -56, -28],
  [26, 56, -16, -55, 16],
  [26, 53, -18, -54, 16],
  [21, 47, -21, -45, 5],
  [20, 47, -30, -36, 4],
  [47, -13, -17, -17, 40],
  [47, -13, -17, -17, 40],
  [47, -13, -17, -17, 40],
  [47, -13, -17, -17, 40],
] as const;

export const STABBERS = [6, 9, 7, 8, 10, 11] as const;

export const FINGERS = RIBS * 2 + 2;

interface Link {
  readonly at: Vector3;
  readonly axis: Vector3;
  readonly out: Vector3;
  readonly span: Vector3;
  readonly bone: Bone;
  readonly facing: Quaternion;
  readonly point: Vector3;
}

export interface Finger {
  readonly row: number;
  readonly side: number;
  readonly slot: number;
  readonly bend: Float32Array;
  fan: number;
  reach: number;
  open: number;
  readonly links: readonly Link[];
  readonly parent: Joint;
}

const turn = new Quaternion();
const fan = new Quaternion();
const spot = new Vector3();
const from = new Vector3();
const to = new Vector3();

const ORDER = [3, 2, 4, 1, 5, 0, 6] as const;

export const beatOf = (row: number, side: number): number => {
  if (row >= RIBS) return 0;

  const rank = ORDER.indexOf(row as (typeof ORDER)[number]);
  const pair = Math.floor((rank + 1) / 2);

  return pair * 2 + (side > 0 ? 1 : 0);
};

const trimmed = (body: BufferGeometry, hidden: readonly number[]): BufferGeometry => {
  const whole = body.getIndex();
  if (!whole) return body;

  const gone = new Uint8Array(whole.count / 3);

  for (let i = 0; i < hidden.length; i += 2) {
    gone.fill(1, hidden[i], hidden[i] + hidden[i + 1]);
  }

  const kept: number[] = [];

  for (let i = 0; i < gone.length; i++) {
    if (gone[i]) continue;

    kept.push(whole.getX(i * 3), whole.getX(i * 3 + 1), whole.getX(i * 3 + 2));
  }

  const geometry = body.clone();
  for (const name of Object.keys(body.attributes)) geometry.setAttribute(name, body.getAttribute(name));
  geometry.morphAttributes = body.morphAttributes;
  geometry.morphTargetsRelative = body.morphTargetsRelative;
  geometry.setIndex(new BufferAttribute(new Uint16Array(kept), 1));

  return geometry;
};

export class Chest {
  readonly root = new Group();
  readonly uniforms: ChestUniforms = createChestUniforms();
  readonly fingers: readonly Finger[];
  readonly meshes: Record<Organ, SkinnedMesh>;

  private readonly body: SkinnedMesh;
  private readonly whole: BufferGeometry;
  private readonly carved: BufferGeometry;
  private shown = false;

  constructor(private readonly creature: Creature, assets: ChestAssets) {
    const { figure } = creature;
    this.body = figure.parts.body;
    this.whole = this.body.geometry;
    this.carved = trimmed(this.whole, assets.hidden);
    const known = new Map(figure.parts.body.skeleton.bones.map((bone) => [bone.name, bone]));
    const links = new Map<string, Link>();

    for (const { name, at, axis, out } of assets.ribs) {
      const bone = new Bone();
      bone.name = name;
      bone.matrixAutoUpdate = false;
      bone.matrixWorldAutoUpdate = false;
      known.set(name, bone);
      links.set(name, { at, axis, out, span: new Vector3(), bone, facing: new Quaternion(), point: new Vector3() });
    }

    this.fingers = Array.from({ length: FINGERS }, (_, slot) => {
      const row = Math.floor(slot / 2);
      const side = slot % 2 === 0 ? -1 : 1;
      const tag = side < 0 ? 'L' : 'R';
      const own = assets.ribs.filter(({ name }) => name.startsWith(row < RIBS ? `rib${row}${tag}` : `flap${tag}`));
      const chain = own.map(({ name }) => links.get(name) as Link);
      chain.forEach((link, k) => {
        if (k > 0) link.span.subVectors(link.at, chain[k - 1].at);
      });

      return { row, side, slot, bend: new Float32Array(chain.length), fan: 0, reach: 0, open: 0, links: chain, parent: figure.joint(own[0].parent) };
    });

    const bones = new Bones(
      assets.joints.map((name) => known.get(name) ?? new Bone()),
      assets.joints.map(() => new Matrix4()),
    );
    const { uniforms } = this;
    const { flesh, bone, well, caul } = assets.tissues;
    const materials = {
      front: createFrontMaterial(this.body.material as MeshPhysicalMaterial, creature.uniforms, uniforms),
      flesh: createTissueMaterial('flesh', flesh, uniforms),
      bone: createTissueMaterial('bone', bone, uniforms),
      well: createTissueMaterial('well', well, uniforms),
      people: createPeopleMaterial(uniforms),
      caul: createCaulMaterial(caul, uniforms),
    };

    this.meshes = Object.fromEntries(
      ORGANS.map((name) => {
        const mesh = new SkinnedMesh(assets.organs[name], materials[name]);
        mesh.name = `finale-${name}`;
        mesh.frustumCulled = false;
        mesh.bindMode = DetachedBindMode;
        mesh.bind(bones, new Matrix4());
        if (name === 'caul') mesh.renderOrder = 4;
        this.root.add(mesh);

        return [name, mesh];
      }),
    ) as Record<Organ, SkinnedMesh>;
    this.root.name = 'finale-chest';
  }

  show(shown: boolean): void {
    if (shown === this.shown) return;

    this.shown = shown;
    this.body.geometry = shown ? this.carved : this.whole;
    if (shown) this.creature.root.add(this.root);
    else this.root.removeFromParent();
  }

  get visible(): boolean {
    return this.shown;
  }

  tip(slot: number, out: Vector3, beyond = 0.03): Vector3 {
    const { links } = this.fingers[slot];
    const last = links[links.length - 1];

    return out.copy(last.span).setLength(last.span.length() * 0.92 + beyond).applyQuaternion(last.facing).add(last.point);
  }

  along(slot: number, share: number, out: Vector3): Vector3 {
    const { links } = this.fingers[slot];
    const at = clamp(share, 0, 0.999) * (links.length - 1);
    const k = Math.floor(at);

    return out.lerpVectors(links[k].point, links[k + 1].point, at - k);
  }

  gap(slot: number, point: Vector3): number {
    const { links } = this.fingers[slot];
    let near = 1;

    for (let k = 0; k < links.length - 1; k++) {
      const { point: base } = links[k];
      to.subVectors(links[k + 1].point, base);
      from.subVectors(point, base);
      const share = clamp(from.dot(to) / to.lengthSq(), 0, 1);
      near = Math.min(near, from.addScaledVector(to, -share).length() - lerp(0.0112, 0.0078, saturate(k - 0.5)));
    }

    return near;
  }

  solve(): void {
    const { uOpen, uBarA, uBarB, uBars } = this.uniforms;
    let bar = 0;

    for (const { row, side, slot, bend, fan: spread, reach, open, links, parent } of this.fingers) {
      uOpen.value[slot] = open;

      links.forEach((link, k) => {
        turn.setFromAxisAngle(link.axis, bend[k] * DEGREE);
        if (k === 0) turn.premultiply(fan.setFromAxisAngle(link.out, spread * DEGREE * side));

        if (k === 0) {
          link.facing.copy(parent.facing);
          parent.carry(link.at, link.point);
        } else {
          const before = links[k - 1];
          link.facing.copy(before.facing);
          link.point.copy(link.span).multiplyScalar(1 + reach).applyQuaternion(before.facing).add(before.point);
        }

        link.facing.multiply(turn);
        const matrix = link.bone.matrixWorld.compose(link.point, link.facing, ONE);
        const e = matrix.elements;
        const { x, y, z } = link.at;
        e[12] -= e[0] * x + e[4] * y + e[8] * z;
        e[13] -= e[1] * x + e[5] * y + e[9] * z;
        e[14] -= e[2] * x + e[6] * y + e[10] * z;
      });

      if (row >= RIBS || bar + 2 > BARS) continue;

      const { matrixWorld } = this.creature.root;
      from.copy(links[1].point).applyMatrix4(matrixWorld);
      uBarA.value[bar].set(from.x, from.y, from.z, 0.0085);
      to.copy(links[3].point).applyMatrix4(matrixWorld);
      uBarB.value[bar++].copy(to);
      uBarA.value[bar].set(to.x, to.y, to.z, 0.0045);
      this.tip(slot, spot).applyMatrix4(matrixWorld);
      uBarB.value[bar++].copy(spot);
    }

    uBars.value = bar;
  }

  part(time: number): void {
    const { uSeep } = this.uniforms;
    uSeep.value = smoothstep(FALL.seam, FALL.seam + 2.5, time);

    for (const finger of this.fingers) {
      const { row, side, bend } = finger;
      const own = hash2(row * 7 + (side > 0 ? 3 : 0), 5, 71);
      const other = hash2(row * 5 + (side > 0 ? 1 : 0), 9, 83);
      const high = row / RIBS;
      const split = smoothstep(FALL.seam + 0.02 + 0.3 * high, FALL.seam + 0.16 + 0.34 * high, time);
      const at = row < RIBS ? FALL.ribs[beatOf(row, side)] : FALL.seam + 0.34 + (side > 0 ? 0.09 : 0);
      const snap = smoothstep(at - 0.01, at + 0.07, time);
      const swing = smoothstep(at + 0.04, at + 0.62, time);
      const settle = Math.exp(-Math.max(0, time - at - 0.07) * 6) * Math.sin(Math.max(0, time - at - 0.07) * 26) * snap;
      const idle = smoothstep(at + 0.5, at + 1.2, time);
      const crawl = (seed: number, pace: number): number => (noise2(time * pace + seed * 13, row * 3.1 + side, 57) - 0.5) * 2 * idle;

      if (row >= RIBS) {
        bend[0] = 7 * split + (84 + 10 * own) * smoothstep(at, at + 0.5, time) + 2 * crawl(1, 0.7);
        bend[1] = 22 * swing + 3 * crawl(2, 0.8);
        bend[2] = 16 * swing;
        finger.fan = -12 * swing;
        finger.reach = 0;
        finger.open = saturate(0.04 * split + 0.96 * swing);
        continue;
      }

      bend[0] = 5.5 * split + 46 * snap + (50 + 8 * other) * swing + 7 * settle + 3.2 * crawl(1, 0.6);
      bend[1] = -20 * snap + (35 + 9 * own) * swing - 5 * settle + 5 * crawl(2, 0.9);
      bend[2] = -26 * snap + (38 + 8 * other) * swing + 7 * crawl(3, 1.1);
      bend[3] = -22 * snap + (6 - 14 * own) * swing + 9 * crawl(4, 1.3);
      finger.fan = ((3 - row) * 6.2 + (own - 0.5) * 6) * (0.25 * snap + 0.75 * swing) + 1.6 * crawl(5, 0.5);
      finger.reach = 0.2 * swing;
      finger.open = saturate(0.05 * split + 0.4 * snap + 0.55 * swing);
    }
  }

  swallow(time: number): void {
    const { stuffs } = FALL;
    const grip = 0.3 * smoothstep(stuffs[0], stuffs[0] + 0.24, time) + 0.35 * smoothstep(stuffs[1], stuffs[1] + 0.24, time) + 0.35 * smoothstep(stuffs[2], stuffs[2] + 0.2, time);
    if (grip <= 0) return;

    for (const finger of this.fingers) {
      const { row, side, bend } = finger;
      const own = hash2(row * 7 + (side > 0 ? 3 : 0), 5, 71);

      if (row >= RIBS) {
        bend[0] = lerp(bend[0], 100, grip);
        continue;
      }

      bend[0] = lerp(bend[0], 66 + 5 * own, grip);
      bend[1] = lerp(bend[1], -8, grip);
      bend[2] = lerp(bend[2], -26 - 8 * own, grip);
      bend[3] = lerp(bend[3], -30, grip);
    }
  }

  cage(share: number, time: number, breath: number): void {
    for (const finger of this.fingers) {
      const { row, side, bend, slot } = finger;
      const tense = (noise2(time * 1.7 + row * 3.3, side * 2.7, 91) - 0.5) * 2;

      if (row >= RIBS) {
        bend[0] = lerp(bend[0], 100 + 3 * breath, share);
        bend[1] = lerp(bend[1], -4, share);
        bend[2] = lerp(bend[2], -4, share);
        finger.fan = lerp(finger.fan, 0, share);
        continue;
      }

      const set = CAGE[slot];
      bend[0] = lerp(bend[0], set[0] + 2.2 * breath + 1.2 * tense, share);
      bend[1] = lerp(bend[1], set[1] + 1.5 * tense, share);
      bend[2] = lerp(bend[2], set[2] + 2 * tense, share);
      bend[3] = lerp(bend[3], set[3] + 2 * tense, share);
      finger.fan = lerp(finger.fan, set[4] + 0.8 * tense, share);
      finger.reach = lerp(finger.reach, 0.3, share);
      finger.open = lerp(finger.open, 1, share);
      const held = this.thrust(slot, row, time);
      if (held <= 0) continue;

      const press = PRESSED[row - PRESS_FROM];

      for (let k = 0; k < 4; k++) {
        bend[k] = lerp(bend[k], press[k] + (k === 0 ? 0.8 * breath : 0), held);
      }

      finger.fan = lerp(finger.fan, press[4], held);
    }
  }

  private thrust(slot: number, row: number, time: number): number {
    if (row < PRESS_FROM) return 0;

    const order = STABBERS.indexOf(slot as (typeof STABBERS)[number]);
    const at = order < 0 ? FALL.skewers[2] + 0.06 : FALL.skewers[Math.floor(order / 2)];
    const leave = row >= PINNED ? 0 : smoothstep(FALL.close - 0.04, FALL.close + 0.42, time);

    return (0.86 * smoothstep(at - 0.55, at - 0.1, time) + 0.19 * smoothstep(at - 0.02, at + 0.05, time) - 0.05 * smoothstep(at + 0.05, at + 0.25, time)) * (1 - leave);
  }

  get bodies(): Object3D[] {
    const group = new Group();

    for (const name of ORGANS) {
      const own = this.meshes[name];
      const mesh = new SkinnedMesh(own.geometry, own.material);
      mesh.frustumCulled = false;
      mesh.bindMode = DetachedBindMode;
      mesh.bind(own.skeleton, new Matrix4());
      group.add(mesh);
    }

    return [group];
  }
}
