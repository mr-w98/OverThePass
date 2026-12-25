import { Group, Mesh, MeshPhysicalMaterial, type Object3D, Quaternion, SphereGeometry, Vector3 } from 'three';
import { lerp, noise2, smoothstep } from '../../../core/math';
import { useAtmosphere } from '../../../render/atmosphere';
import type { FreeArm } from '../../../rider/RiderArm';
import type { RiderTwin } from '../../../rider/RiderTwin';
import type { Creature } from '../../creature/Creature';
import type { Joint } from '../../creature/Skeleton';
import { ACT as FALL } from './beats';
import type { ChestUniforms } from './chestMaterial';

const DIGITS = 5;
const FINGER = 0.0145;
const PALM = 0.031;

const spot = new Vector3();
const way = new Vector3();
const turn = new Quaternion();
const along = new Vector3();
const back = new Vector3();
const goal = new Vector3();
const held = new Vector3();
const held2 = new Vector3();
const other = new Vector3();
const NONE = new Quaternion();

const IRIS = /* glsl */ `
#include <map_fragment>
{
  float out1 = length(vLook.xy);
  float angle = atan(vLook.y, vLook.x);
  float fibre = fract(sin(floor(angle * 38.0) * 12.9898) * 43758.5453);
  vec3 white = mix(vec3(0.52, 0.42, 0.36), vec3(0.42, 0.10, 0.08), smoothstep(0.55, 1.0, out1) * (0.35 + 0.65 * smoothstep(0.35, 0.8, abs(sin(angle * 9.0 + out1 * 12.0) * sin(angle * 23.0)))));
  vec3 iris = mix(vec3(0.075, 0.085, 0.07), vec3(0.20, 0.19, 0.13), fibre * smoothstep(0.16, 0.44, out1));
  iris *= 1.0 - 0.7 * smoothstep(0.40, 0.47, out1);
  float inside = smoothstep(0.49, 0.455, out1) * step(0.0, vLook.z);
  diffuseColor.rgb = mix(white, iris, inside);
  diffuseColor.rgb *= 1.0 - smoothstep(0.20, 0.17, out1) * step(0.0, vLook.z);
  diffuseColor.rgb *= 0.6;
}
`;

const createEye = (size: number): Mesh => {
  const material = new MeshPhysicalMaterial({ roughness: 0.3, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.03 });
  useAtmosphere(
    material,
    (shader) => {
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLook;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLook = normal;');
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vLook;').replace('#include <map_fragment>', IRIS);
    },
    'finale-eye',
  );
  const mesh = new Mesh(new SphereGeometry(size, 40, 28), material);
  mesh.name = 'finale-eye';
  mesh.frustumCulled = false;

  return mesh;
};

export class Others {
  readonly root = new Group();
  readonly eye: Mesh;

  private readonly arms: readonly [FreeArm, FreeArm];
  private readonly chest: Joint;
  private readonly waist: Joint;

  constructor(readonly twin: RiderTwin, private readonly creature: Creature, private readonly eyeAt: Vector3, eyeSize: number) {
    this.chest = creature.figure.joint('chest');
    this.waist = creature.figure.joint('spine2');
    this.eye = createEye(eyeSize);
    this.root.add(this.eye);
    this.root.name = 'finale-others';
    this.root.matrixAutoUpdate = true;
    const arm = (): FreeArm => ({ shoulder: new Vector3(), wrist: new Vector3(), hand: new Quaternion(), pole: new Vector3(0, -1, 0), fingers: new Float32Array(15), loose: new Float32Array(DIGITS).fill(1), share: 1 });
    this.arms = [arm(), arm()];
  }

  show(home: Object3D | null): void {
    if (home) home.add(this.root);
    else this.root.removeFromParent();
  }

  update(time: number, watched: Vector3, uniforms: ChestUniforms): void {
    const { root, chest, creature, twin, eye } = this;
    root.quaternion.copy(creature.root.quaternion).multiply(chest.facing);
    spot.copy(chest.rest).negate().applyQuaternion(chest.facing).add(chest.point).applyQuaternion(creature.root.quaternion).add(creature.root.position);
    root.position.copy(spot);
    root.updateMatrixWorld(true);

    const wake = smoothstep(FALL.ribs[4], FALL.inside + 0.3, time);
    const grope = smoothstep(FALL.grope - 0.12, FALL.grope + 0.3, time);
    const feel = noise2(time * 1.9, 4, 17) - 0.5;
    const drag = noise2(time * 0.9, 8, 19) - 0.5;
    this.reach(0, time, spot.set(-0.095 + 0.016 * drag * wake, 1.70 + 0.024 * feel * wake - 0.03 * grope, lerp(0.165, 0.118, 0.3 * wake + 0.7 * grope)), along.set(0.42 + 0.5 * drag, -1, -0.1 - 0.16 * grope), back.set(0.12, -0.3, 1), lerp(0.55, 0.86, grope));
    this.reach(1, time + 40, spot.set(0.10, 1.60 + 0.012 * feel, 0.15), along.set(-0.1, -1, -0.12), back.set(-0.05, -0.2, 1), 0.7);
    twin.body.arms.forEach((arm, i) => {
      arm.free(this.arms[i], NONE);
    });
    this.press(uniforms);

    this.settle(this.eyeAt, spot);
    eye.position.copy(spot).sub(chest.point).applyQuaternion(turn.copy(chest.facing).invert()).add(chest.rest);
    way.copy(watched);
    root.worldToLocal(way).sub(eye.position).normalize();
    const dart = noise2(Math.floor(time * 3.1) * 7.7, 2, 41) - 0.5;
    const held = smoothstep(FALL.inside + 0.35, FALL.inside + 0.45, time);
    way.x += lerp(0.5 + 0.7 * dart, 0.02 * dart, held);
    way.y += lerp(-0.45, 0, held);
    turn.setFromUnitVectors(spot.set(0, 0, 1), way.normalize());
    eye.quaternion.copy(turn);
  }

  private reach(index: number, time: number, wrist: Vector3, fingers: Vector3, dorsal: Vector3, open: number): void {
    const arm = this.twin.body.arms[index];
    const free = this.arms[index];
    free.wrist.copy(wrist);
    free.shoulder.copy(wrist).add(way.set(index === 0 ? 0.03 : -0.05, index === 0 ? 0.08 : -0.06, 0.45));
    arm.aim(fingers.normalize(), dorsal.normalize(), free.hand);

    for (let digit = 0; digit < DIGITS; digit++) {
      const own = noise2(time * 2.6 + digit * 5.1, index * 3 + digit, 23) - 0.5;
      const twitch = Math.max(0, noise2(time * 5.3, digit * 2.3 + index * 9, 29) - 0.66) * 2.2;
      arm.relax(digit, Math.min(1.05, Math.max(0.05, open + own * 0.5 - twitch)), free.fingers);
    }
  }

  private sink(point: Vector3, out: Vector3): Vector3 {
    const { chest } = this;
    chest.carry(point, goal);
    out.copy(point);

    for (let i = 0; i < 4; i++) {
      this.settle(out, held);
      out.add(held.negate().add(goal).applyQuaternion(turn.copy(chest.facing).invert()));
    }

    return out;
  }

  private settle(bind: Vector3, out: Vector3): Vector3 {
    const { chest, waist } = this;
    const high = smoothstep(1.38, 1.66, bind.y);

    return waist.carry(bind, out).lerp(chest.carry(bind, other), high);
  }

  private press(uniforms: ChestUniforms): void {
    const { bones } = this.twin;
    const { uPalms, uPalmEnds, uPalmCount } = uniforms;
    let count = 0;

    const lay = (from: Vector3, to: Vector3, wide: number): void => {
      this.sink(from, held2);
      uPalms.value[count].set(held2.x, held2.y, held2.z, wide);
      this.sink(to, uPalmEnds.value[count++]);
    };

    for (const side of ['.L', '.R']) {
      for (let digit = 1; digit <= DIGITS; digit++) {
        const base = bones.points[bones.slot(`f${digit}1${side}`)];
        const middle = bones.points[bones.slot(`f${digit}2${side}`)];
        const last = bones.points[bones.slot(`f${digit}3${side}`)];
        lay(base, middle, FINGER);
        spot.copy(last).addScaledVector(way.subVectors(last, middle), 1.15);
        lay(middle, spot, FINGER);
      }

      lay(bones.points[bones.slot(`hand${side}`)], bones.points[bones.slot(`f31${side}`)], PALM);
    }

    uPalmCount.value = count;
  }
}
