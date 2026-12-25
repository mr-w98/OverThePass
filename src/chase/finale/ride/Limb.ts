import { Bone, BufferAttribute, BufferGeometry, DetachedBindMode, Group, type InterleavedBufferAttribute, Matrix4, Mesh, type MeshPhysicalMaterial, Quaternion, Skeleton, type SkinnedMesh, Vector3 } from 'three';
import { smoothstep } from '../../../core/math';
import type { RiderRig } from '../../../rider/RiderRig';
import type { Hand } from '../Hand';
import { Frame, frameOf } from '../frame';
import { createFleshMaterial, createLipMaterial } from './flesh';
import type { RideAssets } from './library';
import { RIDE as R } from './beats';
import { Sinew } from './Sinew';
import { createLimbUniforms, dressSleeve, EDGE, jag, type LimbUniforms, type SleeveOwn, TOUCHES } from './sleeve';
import { createSkinWeb } from './web';

export const BREAK = 0.155;
export const STRIPPED = 0.2;

const REACH = 0.15;
const RIGHT = 0.2;
const LIP = [[0.0002, 0, 0, 1, 0.1], [0.0007, -0.0004, 0.1, 0.6, 0.8], [0.0007, -0.0013, 0.25, -0.5, 0.85], [0, -0.0017, 0.5, -1, 0.1], [-0.008, -0.0019, 1, -1, 0], [-0.03, -0.0024, 1, -1, 0]] as const;

const point = new Vector3();
const local = new Vector3();
const from = new Vector3();
const to = new Vector3();
const turn = new Quaternion();
const matrix = new Matrix4();
const back = new Matrix4();
const pivot = new Matrix4();

const before = new Matrix4();
const carried = new Vector3();
const axis = new Vector3();
const hinge = new Vector3();
const bent = new Quaternion();
const SPASMS = [
  [[R.sever + 0.24, 0.3], [R.surge - 0.07, 0.4], [R.surge + 0.38, 0.2], [R.scrape + 0.14, 0.36], [11.9, 0.2], [R.cracks[2] + 0.2, 0.3], [R.cracks[3] + 0.36, 0.34]],
  [[R.sever + 0.21, 0.26], [R.surge - 0.05, 0.34], [R.surge + 0.42, 0.18], [R.scrape + 0.22, 0.26], [R.cracks[1] - 0.12, 0.32], [R.swallow + 0.24, 0.36]],
  [[R.sever + 0.19, 0.3], [R.surge - 0.1, 0.42], [R.surge + 0.14, 0.3], [R.surge + 0.34, 0.2], [R.scrape + 0.5, 0.2], [R.cracks[1] - 0.05, 0.36], [R.swallow + 0.3, 0.3]],
  [[R.sever + 0.17, 0.36], [R.surge - 0.12, 0.5], [R.surge + 0.11, 0.42], [R.surge + 0.3, 0.32], [R.scrape + 0.3, 0.4], [R.cracks[0] + 0.32, 0.36], [R.cracks[2] + 0.12, 0.4], [R.cracks[3] + 0.28, 0.44]],
] as const;

const straighten = (link: Matrix4, ease: number): Matrix4 => {
  bent.setFromRotationMatrix(link);
  if (bent.w < 0) bent.set(-bent.x, -bent.y, -bent.z, -bent.w);
  const sine = Math.hypot(bent.x, bent.y, bent.z);
  if (sine < 0.03) return link;

  const half = Math.atan2(sine, bent.w);
  axis.set(bent.x, bent.y, bent.z).divideScalar(sine);
  carried.setFromMatrixPosition(link);
  const along = carried.dot(axis);
  carried.addScaledVector(axis, -along);
  hinge.crossVectors(axis, carried).multiplyScalar(1 / Math.tan(half)).add(carried).multiplyScalar(0.5);
  bent.setFromAxisAngle(axis, half * 2 * (1 - ease));
  carried.copy(hinge).applyQuaternion(bent).negate().add(hinge).addScaledVector(axis, along);

  return link.makeRotationFromQuaternion(bent).setPosition(carried);
};

interface Cuts {
  readonly limb: BufferAttribute;
  readonly body: BufferGeometry;
  readonly rest: BufferGeometry;
}

type Points = BufferAttribute | InterleavedBufferAttribute;

export interface LimbState {
  twist: number;
  clench: number;
  wrung: number;
  parted: number;
  bleed: number;
  bare: boolean;
  web: number;
  spent: number;
}

export class Limb {
  readonly root = new Group();
  readonly uniforms: LimbUniforms = createLimbUniforms();
  readonly sinew: Sinew;
  readonly lump: Mesh;

  private readonly own: { still: SleeveOwn; torn: SleeveOwn } = {
    still: { uBack: { value: new Matrix4() }, uCut: { value: BREAK } },
    torn: { uBack: { value: new Matrix4() }, uCut: { value: BREAK } },
  };
  private readonly bodies: readonly SkinnedMesh[];
  private readonly rests: readonly SkinnedMesh[];
  private readonly originals: readonly SkinnedMesh[];
  private readonly cuts = new WeakMap<BufferGeometry, Cuts>();
  private readonly bones: Bone[];
  private readonly loose: readonly number[];
  private readonly fingers: readonly { readonly hand: number; readonly chain: readonly number[]; readonly spasms: readonly (readonly [number, number])[] }[];
  private readonly near: Mesh;
  private readonly far: Mesh;
  private readonly lips: readonly [Mesh, Mesh];
  private readonly rag: Mesh;
  private readonly held = { value: new Matrix4() };
  private readonly web: Mesh;
  private readonly bind = new Frame();
  private shown = false;

  constructor(private readonly rig: RiderRig, assets: RideAssets) {
    const arm = rig.arms[1];
    from.subVectors(arm.bindElbow, arm.bindWrist).normalize();
    this.bind.set(arm.bindWrist, frameOf(from, arm.bindDorsal, new Quaternion()));
    this.originals = ['rider-glove', 'rider-jacket'].map((name) => rig.root.getObjectByName(name) as SkinnedMesh);

    const { skeleton } = this.originals[0];
    this.bones = skeleton.bones.map(({ name }) => {
      const bone = new Bone();
      bone.name = name;
      bone.matrixAutoUpdate = false;
      bone.matrixWorldAutoUpdate = false;

      return bone;
    });
    this.loose = this.bones.flatMap(({ name }, i) => (/^(delt|upper|elbow|fore|twistA|twistB)\.R$/.test(name) ? [i] : []));

    const slot = (name: string): number => this.bones.findIndex((bone) => bone.name === name);
    this.fingers = SPASMS.map((spasms, i) => ({ hand: slot('hand.R'), chain: [1, 2, 3].map((k) => slot(`f${i + 2}${k}.R`)), spasms }));

    const copy = new Skeleton(this.bones, this.bones.map(() => new Matrix4()));
    this.bodies = rig.double(dressSleeve(true, this.uniforms, this.own.torn));
    this.rests = rig.double(dressSleeve(false, this.uniforms, this.own.still));

    for (const mesh of this.rests) {
      mesh.bindMode = DetachedBindMode;
      mesh.bind(copy, new Matrix4());
    }

    for (const mesh of [...this.bodies, ...this.rests]) {
      mesh.receiveShadow = true;
    }

    const { uClock, uBleed } = this.uniforms;
    const flesh = createFleshMaterial(uClock, uBleed);
    const place = (geometry: BufferGeometry, name: string): Mesh => {
      const mesh = new Mesh(geometry, flesh);
      mesh.name = `ride-${name}`;
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;

      return mesh;
    };
    this.near = place(assets.pieces.near, 'near');
    this.far = place(assets.pieces.far, 'far');
    this.lump = place(assets.pieces.lump, 'lump');
    this.lips = [this.lip(false), this.lip(true)];
    this.rag = this.strip();
    this.sinew = new Sinew(uClock);
    this.web = createSkinWeb(this.uniforms);
    this.root.add(this.near, this.far, this.lump, ...this.lips, this.rag, this.web, this.sinew.mesh);
    this.root.name = 'ride-limb';
  }

  private lip(torn: boolean): Mesh {
    const own = torn ? this.own.torn : this.own.still;
    const way = torn ? -1 : 1;
    const geometry = new BufferGeometry();
    const lips = new Float32Array((EDGE + 1) * LIP.length * 4);
    const faces = new Float32Array((EDGE + 1) * LIP.length * 3);
    const index: number[] = [];

    for (let i = 0; i <= EDGE; i++) {
      const angle = (i / EDGE) * Math.PI * 2;

      LIP.forEach(([ahead, lift, lined, outward, onward], k) => {
        const at = i * LIP.length + k;
        lips.set([jag(((i % EDGE) / EDGE) * Math.PI * 2, 0) + ahead * way, angle, lift, lined], at * 4);
        faces.set([outward, onward, 0], at * 3);
        if (i === EDGE || k === LIP.length - 1) return;

        if (torn) index.push(at, at + 1, at + LIP.length, at + 1, at + LIP.length + 1, at + LIP.length);
        else index.push(at, at + LIP.length, at + 1, at + 1, at + LIP.length, at + LIP.length + 1);
      });
    }

    geometry.setAttribute('position', new BufferAttribute(new Float32Array((EDGE + 1) * LIP.length * 3), 3));
    geometry.setAttribute('normal', new BufferAttribute(faces, 3));
    geometry.setAttribute('lip', new BufferAttribute(lips, 4));
    geometry.setIndex(index);
    const mesh = new Mesh(geometry, createLipMaterial(torn, this.uniforms, own.uCut));
    mesh.name = `ride-lip-${torn ? 'torn' : 'still'}`;
    mesh.frustumCulled = false;

    return mesh;
  }

  private strip(): Mesh {
    const rows = 14;
    const geometry = new BufferGeometry();
    const lips = new Float32Array((EDGE + 1) * rows * 2 * 4);
    const faces = new Float32Array((EDGE + 1) * rows * 2 * 3);
    const index: number[] = [];

    for (let i = 0; i <= EDGE; i++) {
      const angle = (i / EDGE) * Math.PI * 2;
      const wrapped = ((i % EDGE) / EDGE) * Math.PI * 2;
      const first = BREAK + 0.004 + jag(wrapped, 0);
      const last = STRIPPED + jag(wrapped, 0);

      for (let k = 0; k < rows * 2; k++) {
        const inner = k >= rows;
        const s = (inner ? rows * 2 - 1 - k : k) / (rows - 1);
        const at = i * rows * 2 + k;
        const edge = s === 0 || s === 1;
        lips.set([first + (last - first) * s, angle, inner ? -0.0017 : 0, inner ? (edge ? 0.2 : 1) : edge ? 0.1 : -1], at * 4);
        faces.set([inner ? -1 : 1, 0, 0], at * 3);
        if (i === EDGE) continue;

        const over = i * rows * 2 + ((k + 1) % (rows * 2));
        index.push(at, at + rows * 2, over, over, at + rows * 2, over + rows * 2);
      }
    }

    geometry.setAttribute('position', new BufferAttribute(new Float32Array((EDGE + 1) * rows * 2 * 3), 3));
    geometry.setAttribute('normal', new BufferAttribute(faces, 3));
    geometry.setAttribute('lip', new BufferAttribute(lips, 4));
    geometry.setIndex(index);
    const shared = { ...this.uniforms, uTorn: this.held, uParted: { value: 1 }, uTwist: { value: 0 }, uClench: { value: 1 }, uWrung: { value: 1 }, uBleed: { value: 1 }, uBare: { value: 0 } };
    const mesh = new Mesh(geometry, createLipMaterial(true, shared, { value: 0 }));
    mesh.name = 'ride-rag';
    mesh.frustumCulled = false;

    return mesh;
  }

  carry(frame: Frame): void {
    frame.matrix(this.held.value);
    this.lump.matrix.copy(this.held.value);
    this.lump.matrixWorldNeedsUpdate = true;
  }

  private split(geometry: BufferGeometry, glove: boolean): Cuts {
    const known = this.cuts.get(geometry);
    if (known) return known;

    const points = geometry.getAttribute('position') as Points;
    const index = geometry.getIndex() as BufferAttribute;
    const limb = new Float32Array(points.count);
    const along = new Float32Array(points.count);

    for (let i = 0; i < points.count; i++) {
      along[i] = -1;
      if (points.getX(i) < RIGHT) continue;

      this.bind.into(point.fromBufferAttribute(points, i), local);
      const wide = Math.hypot(local.y, local.z);
      if (local.x > 0.33 || wide > REACH) continue;

      along[i] = local.x;
      limb[i] = smoothstep(0.05, 0.085, local.x) * (1 - smoothstep(0.235, 0.285, local.x)) * (1 - smoothstep(0.13, REACH, wide));
    }

    const kept: number[] = [];
    const left: number[] = [];

    for (let i = 0; i < index.count; i += 3) {
      const corners = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
      const right = points.getX(corners[0]) > 0;
      const low = Math.min(...corners.map((at) => (along[at] < 0 ? 1 : along[at])));
      const high = Math.max(...corners.map((at) => along[at]));

      if (glove ? right : high >= 0 && low < 0.225) left.push(...corners);
      if (glove ? !right : high < 0 || high > 0.125) kept.push(...corners);
    }

    const mask = new BufferAttribute(limb, 1);
    const subset = (chosen: number[]): BufferGeometry => {
      const part = new BufferGeometry();
      for (const [name, attribute] of Object.entries(geometry.attributes)) part.setAttribute(name, attribute);
      part.setAttribute('limb', mask);
      part.setIndex(new BufferAttribute(new Uint32Array(chosen), 1));

      return part;
    };
    const cuts = { limb: mask, body: subset(kept), rest: subset(left) };
    this.cuts.set(geometry, cuts);

    return cuts;
  }

  show(shown: boolean): void {
    this.shown = shown;

    this.originals.forEach((own, i) => {
      own.visible = !shown;

      for (const mesh of [this.bodies[i], this.rests[i]]) {
        if (shown && mesh.parent !== this.rig.root) this.rig.root.add(mesh);
        mesh.visible = shown;
      }
    });
    this.dress();
    if (shown) this.rig.root.add(this.root);
    else this.root.removeFromParent();
  }

  private dress(): void {
    this.originals.forEach(({ geometry }, i) => {
      const cuts = this.split(geometry, i === 0);
      this.bodies[i].geometry = cuts.body;
      this.rests[i].geometry = cuts.rest;
    });
  }

  remember(): void {
    const { bones } = this.originals[0].skeleton;

    this.bones.forEach((bone, i) => {
      bone.matrixWorld.copy(bones[i].matrixWorld);
    });
  }

  sag(still: Frame, droop: number): void {
    if (droop === 0) return;

    from.set(1, 0, 0).applyQuaternion(still.turn);
    to.set(0, -1, 0).cross(from).negate().normalize();
    turn.setFromAxisAngle(to, -droop);
    pivot.makeTranslation(still.at.x, still.at.y, still.at.z);
    matrix.makeRotationFromQuaternion(turn).premultiply(pivot).multiply(back.copy(pivot).invert());

    for (const i of this.loose) {
      this.bones[i].matrixWorld.premultiply(matrix);
    }

    still.turn.premultiply(turn);
  }

  twitch(time: number): void {
    for (const { hand, chain, spasms } of this.fingers) {
      let ease = 0;

      for (const [at, strength] of spasms) {
        const since = time - at;
        if (since > 0 && since < 0.6) ease = Math.max(ease, strength * smoothstep(0, 0.035, since) * Math.exp(-Math.max(0, since - 0.05) * 11));
      }

      if (ease < 0.002) continue;

      let parent = this.bones[hand].matrixWorld;
      before.copy(parent);

      for (const slot of chain) {
        const own = this.bones[slot].matrixWorld;
        matrix.copy(before).invert().multiply(own);
        before.copy(own);
        own.multiplyMatrices(parent, straighten(matrix, ease));
        parent = own;
      }
    }
  }

  pose(still: Frame, torn: Frame, state: LimbState, hand: Hand, time: number, dt: number): void {
    const { uniforms, own, near, far, lump, lips } = this;
    if (this.shown) this.dress();

    still.matrix(uniforms.uStill.value);
    torn.matrix(uniforms.uTorn.value);
    own.still.uBack.value.copy(uniforms.uStill.value).invert();
    own.torn.uBack.value.copy(uniforms.uTorn.value).invert();
    uniforms.uTwist.value = state.twist;
    uniforms.uClench.value = state.clench;
    uniforms.uWrung.value = state.wrung;
    uniforms.uParted.value = state.parted;
    uniforms.uBleed.value = state.bleed;
    uniforms.uClock.value = time;
    uniforms.uBare.value = state.bare ? smoothstep(0, 1, state.spent) : 0;
    own.torn.uCut.value = state.bare ? STRIPPED : BREAK + 0.004 * state.parted;
    own.still.uCut.value = BREAK - 0.004 * state.parted;

    const open = state.parted > 0;
    near.visible = open;
    far.visible = open;
    lump.visible = state.bare;
    this.rag.visible = state.bare;
    lips[0].visible = open;
    lips[1].visible = open;
    this.web.visible = open && state.web < 1;
    (this.web.material as MeshPhysicalMaterial).userData.uTear.value = state.web;
    const spun = matrix.makeRotationX(state.twist * smoothstep(0.095, 0.186, BREAK));
    near.matrix.multiplyMatrices(uniforms.uStill.value, spun);
    far.matrix.multiplyMatrices(uniforms.uTorn.value, spun);
    near.matrixWorldNeedsUpdate = true;
    far.matrixWorldNeedsUpdate = true;
    this.sinew.pull(still, torn, state.twist, open, time, dt);
    this.touch(hand, state.clench);
  }

  private touch(hand: Hand, share: number): void {
    const { uTouchA, uTouchB, uTouchCount } = this.uniforms;
    let slot = 0;

    const put = (a: Vector3, b: Vector3, radius: number): void => {
      if (slot >= TOUCHES) return;

      uTouchA.value[slot].set(a.x, a.y, a.z, radius);
      uTouchB.value[slot].set(b.x, b.y, b.z, 1);
      slot++;
    };

    for (const { points, radius } of hand.digits) {
      for (let k = 0; k < 3; k++) put(points[k], points[k + 1], radius[k]);
    }

    for (const i of [1, 3, 4]) put(hand.wrist, hand.digits[i].points[0], 0.0125);

    uTouchCount.value = share > 0 || slot > 0 ? slot : 0;
  }

  get doubles(): readonly SkinnedMesh[] {
    return [...this.bodies, ...this.rests];
  }

  get solids(): readonly Mesh[] {
    return [this.near, this.far, this.lump, ...this.lips, this.rag, this.web, this.sinew.mesh];
  }

  rehearse(): void {
    this.dress();
  }

  reset(): void {
    if (this.shown) this.show(false);
    this.sinew.reset();
  }
}
