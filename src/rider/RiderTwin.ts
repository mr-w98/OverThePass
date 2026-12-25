import { type BufferGeometry, DetachedBindMode, Group, Matrix4, type MeshPhysicalMaterial, Quaternion, SkinnedMesh, Vector3 } from 'three';
import { RIDER } from '../bike/dimensions';
import { createContactUniforms, type ContactUniforms } from './gloveContact';
import { FLEX_COUNT } from './gloveFolds';
import { RiderBody } from './RiderBody';
import { RiderSkeleton } from './RiderSkeleton';
import { createGarmentMaterial, type GarmentOptions, type RiderUniforms } from './riderMaterial';
import { bindPivots, type RigSource, toVector } from './riderRigData';
import type { RiderArm } from './RiderArm';
import type { RiderLeg } from './RiderLeg';

const ACROSS = new Vector3(1, 0, 0);

export type Finish = (material: MeshPhysicalMaterial, part: number) => void;

const raise = (from: Vector3, to: Vector3): Quaternion => {
  return new Quaternion().setFromAxisAngle(ACROSS, Math.atan2(from.z - to.z, to.y - from.y));
};

export class RiderTwin {
  readonly root = new Group();
  readonly bones: RiderSkeleton;
  readonly body: RiderBody;
  readonly meshes: readonly SkinnedMesh[];

  readonly hips = new Quaternion();
  readonly chest = new Quaternion();
  readonly skull = new Vector3();

  private readonly contact: ContactUniforms = createContactUniforms();
  private readonly trunk: readonly Vector3[];
  private readonly straight: readonly [Quaternion, Quaternion];
  private readonly spine = new Quaternion();
  private readonly neck = new Quaternion();
  private readonly points = Array.from({ length: 5 }, () => new Vector3());

  constructor(rig: RigSource, garments: readonly GarmentOptions[], private readonly worn: () => readonly BufferGeometry[], shared: RiderUniforms, own: Partial<RiderUniforms> = {}, finish?: Finish) {
    this.bones = new RiderSkeleton(rig.bones, bindPivots(rig));
    this.body = new RiderBody(rig, this.bones);
    const { pelvis, lumbar, thorax, neck, head } = rig.trunk;
    this.trunk = [pelvis, lumbar, thorax, neck, head].map(toVector);
    this.straight = [raise(this.trunk[0], this.trunk[1]), raise(this.trunk[2], this.trunk[3])];
    const uniforms: RiderUniforms = { ...shared, uRiderEye: { value: 0 }, ...own };
    const geometries = worn();

    this.meshes = garments.map((garment, i) => {
      const material = createGarmentMaterial({ ...garment, contact: garment.contact ? this.contact : null, eyeRoom: null }, uniforms);
      finish?.(material, i);
      const mesh = new SkinnedMesh(geometries[i], material);
      mesh.name = `rider-twin-${i}`;
      mesh.frustumCulled = false;
      mesh.bindMode = DetachedBindMode;
      mesh.bind(this.bones.skeleton, new Matrix4());
      this.root.add(mesh);

      return mesh;
    });
    this.root.name = 'rider-twin';
    this.showHead = false;
  }

  set showHead(shown: boolean) {
    this.meshes[3].visible = shown;
  }

  refresh(): void {
    const geometries = this.worn();
    this.meshes.forEach((mesh, i) => {
      mesh.geometry = geometries[i];
    });
  }

  get arms(): readonly [RiderArm, RiderArm] {
    return this.body.arms;
  }

  get legs(): readonly [RiderLeg, RiderLeg] {
    return this.body.legs;
  }

  column(at: Vector3, body: Quaternion, bend: Quaternion, head: Quaternion): void {
    const { hips, chest, spine, neck, points, trunk, bones } = this;
    hips.multiplyQuaternions(body, this.straight[0]);
    chest.multiplyQuaternions(body, bend).multiply(this.straight[1]);
    spine.copy(hips).slerp(chest, 0.5);
    neck.copy(chest).slerp(head, 0.5);
    points[0].copy(at);

    [hips, spine, chest, neck].forEach((turn, i) => {
      points[i + 1].subVectors(trunk[i + 1], trunk[i]).applyQuaternion(turn).add(points[i]);
    });

    [hips, spine, chest, neck, head].forEach((turn, i) => {
      bones.place(i, turn, points[i]);
    });
    this.skull.copy(RIDER.eye).sub(trunk[4]).applyQuaternion(head).add(points[4]);
  }

  shoulder(index: number, out: Vector3): Vector3 {
    return out.subVectors(this.arms[index].bindShoulder, this.trunk[2]).applyQuaternion(this.chest).add(this.points[2]);
  }

  hip(index: number, out: Vector3): Vector3 {
    return out.subVectors(this.legs[index].bindHip, this.trunk[0]).applyQuaternion(this.hips).add(this.points[0]);
  }

  loosen(): void {
    for (const limb of [...this.body.arms, ...this.body.legs]) {
      limb.settle();
    }
  }

  settle(): void {
    const { uFlex, uGripPress, uLeverPress } = this.contact;
    this.bones.commit();

    this.body.arms.forEach((arm, i) => {
      uGripPress.value[i] = 0;
      uLeverPress.value[i] = 0;
      uFlex.value.set(arm.flexes, i * FLEX_COUNT);
    });
  }
}
