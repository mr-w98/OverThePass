import {
  type BufferGeometry,
  Color,
  DataTexture,
  DetachedBindMode,
  Group,
  ImageBitmapLoader,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix4,
  Mesh,
  type MeshDepthMaterial,
  type MeshPhysicalMaterial,
  NoColorSpace,
  type Object3D,
  Quaternion,
  SRGBColorSpace,
  SkinnedMesh,
  Texture,
  Vector3,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { RIDER } from '../bike/dimensions';
import { damp, saturate, smoothstep } from '../core/math';
import { fetchModel } from '../core/modelFile';
import { type BodyPose, MapId, Quality, RagdollJoint, type RideState, type RiderPose, type Shiftable } from '../core/types';
import { createContactUniforms, createGloveDepthMaterial, type ContactUniforms } from './gloveContact';
import { addGloveFolds, FLEX_COUNT } from './gloveFolds';
import { LeverReach } from './LeverReach';
import type { FreeArm, RiderArm } from './RiderArm';
import { RiderBody } from './RiderBody';
import { RiderSkeleton } from './RiderSkeleton';
import { type Finish, RiderTwin } from './RiderTwin';
import { createGarmentMaterial, createRiderUniforms, type DryLeather, type GarmentOptions, type RiderUniforms } from './riderMaterial';
import { bindPivots, type RigSource } from './riderRigData';
import { createShortGlove } from './shortGlove';

const PARTS = ['glove', 'jacket', 'lower', 'helmet'] as const;
const LAYERS = ['color', 'normal', 'orm'] as const;
const WORN = ['glove', 'jacket'] as const;
const FALL_BLEND = 0.15;
const SOIL_LIMIT = 0.75;
const EYE_CLEARANCE = 0.14;

const SHEEN = [0.35, 0.45, 0.4, 0.3];
const WEAVE = [70, 58, 62, 60];
const BEADS = [1, 1.15, 1.15, 1.7];
const RIDGE_DUST = 0.4;

const LEATHER: (DryLeather | null)[] = [
  { tone: 0xc47a1f, deep: 0x5a300c, thread: 0xe0a95a, cuff: 0x16110e, roughness: 0.56, grain: 0.2, relief: 0.8, polish: 0 },
  { tone: 0x170e0a, deep: 0x070403, thread: 0x35231a, cuff: 0x170e0a, roughness: 0.47, grain: 0.3, relief: 1.35, polish: 1 },
  null,
  null,
];

interface RiderModel {
  rig: RigSource;
  geometries: BufferGeometry[];
  shortGlove: BufferGeometry;
}

const loadModel = async (name: string): Promise<RiderModel> => {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.parseAsync(await fetchModel(`${import.meta.env.BASE_URL}models/${name}.glb`), '');

  const rig = gltf.scene.userData.rig as RigSource;

  const geometries = PARTS.map((part) => {
    const { geometry } = gltf.scene.getObjectByName(part) as Mesh;
    geometry.setAttribute('riderMetres', geometry.getAttribute('uv1'));
    geometry.deleteAttribute('uv1');
    if (part === 'glove') addGloveFolds(geometry, rig);

    return geometry;
  });

  return { rig, geometries, shortGlove: createShortGlove(geometries[0], geometries[1], rig) };
};

const loadTexture = async (name: string, color: boolean): Promise<Texture> => {
  const loader = new ImageBitmapLoader();
  loader.setOptions({ imageOrientation: 'none', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const image = await loader.loadAsync(`${import.meta.env.BASE_URL}textures/rider/rider-${name}.webp`);

  const texture = new Texture(image);
  texture.flipY = false;
  texture.colorSpace = color ? SRGBColorSpace : NoColorSpace;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.anisotropy = 8;
  texture.needsUpdate = true;

  return texture;
};

const blankWear = (): Texture => {
  const texture = new DataTexture(new Uint8Array(4), 1, 1);
  texture.needsUpdate = true;

  return texture;
};

const isLite = (quality: Quality): boolean => quality <= Quality.Medium;

export class RiderRig implements Shiftable {
  readonly root = new Group();
  readonly materials: MeshPhysicalMaterial[];
  readonly reach = new LeverReach();

  private readonly uniforms: RiderUniforms = createRiderUniforms();
  private readonly contact: ContactUniforms = createContactUniforms();
  private readonly handRoom = { value: 0 };
  private readonly gloveShadow: MeshDepthMaterial = createGloveDepthMaterial(this.contact);
  private readonly bones: RiderSkeleton;
  private readonly body: RiderBody;
  private readonly meshes: SkinnedMesh[];
  private readonly garments: readonly GarmentOptions[];
  private readonly wear: Texture[];
  private readonly models: { full: RiderModel | null; lite: RiderModel | null };
  private readonly inverse = new Matrix4();
  private readonly seat = new Quaternion();
  private readonly seatPoint = new Vector3();
  private readonly seatScale = new Vector3();
  private readonly origin = new Vector3();
  private readonly pelvisBefore = new Vector3();
  private model: RiderModel;
  private lite: boolean;
  private ridge = false;
  private headShown = false;
  private nearHands = false;
  private falling = false;
  private fallTime = 0;

  static async load(quality: Quality = Quality.High): Promise<RiderRig> {
    const lite = isLite(quality);
    const [model, ...maps] = await Promise.all([
      loadModel(lite ? 'rider-lite' : 'rider'),
      ...PARTS.flatMap((part) => LAYERS.map((layer) => loadTexture(`${part}-${layer}`, layer === 'color'))),
      ...WORN.map((part) => loadTexture(`${part}-wear`, false)),
    ]);

    return new RiderRig(model, maps, lite);
  }

  private constructor(model: RiderModel, maps: Texture[], lite: boolean) {
    this.lite = lite;
    this.model = model;
    this.models = { full: lite ? null : model, lite: lite ? model : null };
    this.bones = new RiderSkeleton(model.rig.bones, bindPivots(model.rig));
    this.body = new RiderBody(model.rig, this.bones);

    const layers = PARTS.length * LAYERS.length;
    this.wear = [...maps.slice(layers), blankWear()];

    this.garments = PARTS.map((_, i) => {
      return {
        color: maps[i * 3],
        normal: maps[i * 3 + 1],
        orm: maps[i * 3 + 2],
        wear: this.wear[Math.min(i, WORN.length)],
        palm: i === 0 ? 1 : 0,
        leather: LEATHER[i],
        sheen: SHEEN[i],
        sheenColor: new Color(0.1, 0.104, 0.1),
        weaveScale: WEAVE[i],
        beadScale: BEADS[i],
        contact: i === 0 ? this.contact : null,
        eyeRoom: i === 0 ? this.handRoom : null,
      };
    });
    this.materials = this.garments.map((garment) => createGarmentMaterial(garment, this.uniforms));

    this.meshes = PARTS.map((part, i) => {
      const mesh = new SkinnedMesh(model.geometries[i], this.materials[i]);
      mesh.name = `rider-${part}`;
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.bindMode = DetachedBindMode;
      mesh.bind(this.bones.skeleton, new Matrix4());
      if (i === 0) mesh.customDepthMaterial = this.gloveShadow;
      this.root.add(mesh);

      return mesh;
    });

    this.showHead = false;
    this.bones.commit();
  }

  get showHead(): boolean {
    return this.headShown;
  }

  set showHead(shown: boolean) {
    this.headShown = shown;
    this.meshes[3].visible = shown;
    this.clearEye();
  }

  get handsNear(): boolean {
    return this.nearHands;
  }

  set handsNear(near: boolean) {
    this.nearHands = near;
    this.clearEye();
  }

  private clearEye(): void {
    this.uniforms.uRiderEye.value = this.falling && !this.headShown ? EYE_CLEARANCE : 0;
    this.handRoom.value = this.nearHands ? 0 : this.uniforms.uRiderEye.value;
  }

  setQuality(quality: Quality): void {
    const lite = isLite(quality);
    if (lite === this.lite) return;

    this.lite = lite;
    const ready = lite ? this.models.lite : this.models.full;

    if (ready) {
      this.useModel(ready);

      return;
    }

    loadModel(lite ? 'rider-lite' : 'rider').then(
      (model) => {
        this.models[lite ? 'lite' : 'full'] = model;
        if (this.lite === lite) this.useModel(model);
      },
      () => {
        this.lite = !lite;
      },
    );
  }

  private useModel(model: RiderModel): void {
    const { geometries, shortGlove } = model;
    this.model = model;
    this.meshes.forEach((mesh, i) => {
      mesh.geometry = i === 0 && this.ridge ? shortGlove : geometries[i];
    });
  }

  bendLevers(left: number, right: number): void {
    this.body.arms[0].leverBend = left;
    this.body.arms[1].leverBend = right;
  }

  dress(map: MapId): void {
    const ridge = map === MapId.Ridge;
    this.uniforms.uRiderRidge.value = ridge ? 1 : 0;
    this.uniforms.uRiderDust.value = ridge ? RIDGE_DUST : 0;
    if (ridge) this.uniforms.uRiderWet.value = 0;

    this.ridge = ridge;
    this.useModel(this.model);
  }

  setWear(dirt: number, scuff: number): void {
    this.uniforms.uRiderDirt.value = saturate(dirt);
    this.uniforms.uRiderScuff.value = saturate(scuff);
  }

  get dirt(): number {
    return this.uniforms.uRiderDirt.value;
  }

  get scuff(): number {
    return this.uniforms.uRiderScuff.value;
  }

  attachLevers(leverLeft: Object3D, leverRight: Object3D, gripLeft: Object3D, gripRight: Object3D): void {
    this.body.arms[0].attachLever(leverLeft, gripLeft);
    this.body.arms[1].attachLever(leverRight, gripRight);
  }

  update(pose: RiderPose, gripLeft: Object3D, gripRight: Object3D, dt: number, wetness: number, state?: RideState): void {
    const { uRiderWet, uRiderTime, uRiderDirt } = this.uniforms;
    uRiderWet.value = this.uniforms.uRiderRidge.value > 0 ? 0 : saturate(wetness);
    uRiderTime.value += dt;
    uRiderDirt.value = damp(uRiderDirt.value, 0, 0.004 * wetness, dt);

    this.root.updateWorldMatrix(true, false);
    this.inverse.copy(this.root.matrixWorld).invert();
    this.root.matrixWorld.decompose(this.seatPoint, this.seat, this.seatScale);

    this.body.ride(pose, this.reach, gripLeft, gripRight, this.inverse, state, dt);
    this.bones.commit();
    this.shareContact();
  }

  get arms(): readonly [RiderArm, RiderArm] {
    return this.body.arms;
  }

  double(finish: (material: MeshPhysicalMaterial) => void): readonly SkinnedMesh[] {
    return WORN.map((part, i) => {
      const material = createGarmentMaterial({ ...this.garments[i], eyeRoom: { value: 0 } }, this.uniforms);
      finish(material);
      const mesh = new SkinnedMesh(this.meshes[i].geometry, material);
      mesh.name = `rider-double-${part}`;
      mesh.frustumCulled = false;
      mesh.bindMode = DetachedBindMode;
      mesh.bind(this.bones.skeleton, new Matrix4());
      mesh.visible = false;

      return mesh;
    });
  }

  swap(doubles: readonly SkinnedMesh[], shown: boolean): void {
    doubles.forEach((mesh, i) => {
      if (shown && mesh.parent !== this.root) this.root.add(mesh);
      mesh.geometry = this.meshes[i].geometry;
      mesh.visible = shown;
      this.meshes[i].visible = !shown;
    });
  }

  twin(own: Partial<RiderUniforms> = {}, finish?: Finish): RiderTwin {
    return new RiderTwin(this.model.rig, this.garments, () => this.meshes.map(({ geometry }) => geometry), this.uniforms, own, finish);
  }

  free(index: number, pose: FreeArm): void {
    this.body.arms[index].free(pose, this.body.chestTurn);
  }

  settle(): void {
    this.bones.commit();
    this.shareContact();
  }

  private shareContact(): void {
    const { contact } = this;

    this.body.arms.forEach((arm, i) => {
      contact.uGripAt.value[i].copy(arm.gripAt);
      contact.uGripAxis.value[i].copy(arm.gripAxis);
      contact.uLeverFrom.value[i].copy(arm.bladeFrom);
      contact.uLeverSpan.value[i].copy(arm.bladeSpan);
      contact.uLeverSag.value[i].copy(arm.bladeSag);
      contact.uLeverUp.value[i].copy(arm.bladeUp);
      contact.uGripPress.value[i] = arm.gripPress;
      contact.uLeverPress.value[i] = arm.leverPress;
      contact.uFlex.value.set(arm.flexes, i * FLEX_COUNT);
    });
  }

  setRagdoll(active: boolean): void {
    if (active === this.falling) return;

    this.falling = active;
    this.fallTime = 0;
    this.clearEye();

    if (active) {
      this.bones.hold(this.bones.points[0], this.seat);

      for (const limb of [...this.body.arms, ...this.body.legs]) {
        limb.settle();
      }

      return;
    }

    this.root.position.set(0, 0, 0);
    this.root.quaternion.identity();
    this.body.reset();
    this.reach.reset();
  }

  updateRagdoll(joints: readonly Vector3[], head: BodyPose, dt: number): void {
    const pelvis = joints[RagdollJoint.Pelvis];
    const first = this.fallTime === 0;
    this.uniforms.uRiderTime.value += dt;
    this.fallTime += dt;
    this.root.position.copy(pelvis);

    this.body.fall(joints, head, dt);
    const share = 1 - smoothstep(0, FALL_BLEND, this.fallTime);
    if (share > 0) this.bones.blendFromHeld(this.origin.copy(this.bones.points[0]), share);
    this.bones.commit();
    this.shareContact();

    if (!first && dt > 0) this.soil(pelvis.distanceTo(this.pelvisBefore) / dt, dt);
    this.pelvisBefore.copy(pelvis);
  }

  private soil(speed: number, dt: number): void {
    const { uRiderDirt, uRiderScuff } = this.uniforms;
    const rate = smoothstep(0.35, 0.8, this.fallTime) * smoothstep(0.6, 7, Math.min(speed, 40)) * dt;
    uRiderDirt.value = Math.max(uRiderDirt.value, Math.min(SOIL_LIMIT, uRiderDirt.value + rate * 0.34));
    uRiderScuff.value = Math.max(uRiderScuff.value, Math.min(SOIL_LIMIT, uRiderScuff.value + rate * 0.26));
  }

  shift(dx: number, dy: number, dz: number): void {
    if (!this.falling) return;

    this.root.position.x += dx;
    this.root.position.y += dy;
    this.root.position.z += dz;
    this.pelvisBefore.x += dx;
    this.pelvisBefore.y += dy;
    this.pelvisBefore.z += dz;
  }

  dispose(): void {
    this.uniforms.uWeave.value.dispose();
    this.uniforms.uGrain.value.dispose();
    this.bones.skeleton.dispose();
    this.gloveShadow.dispose();

    for (const texture of this.wear) {
      texture.dispose();
    }

    for (const material of this.materials) {
      material.map?.dispose();
      material.normalMap?.dispose();
      material.aoMap?.dispose();
      material.dispose();
    }

    for (const model of [this.models.full, this.models.lite]) {
      model?.shortGlove.dispose();

      for (const geometry of model?.geometries ?? []) {
        geometry.dispose();
      }
    }
  }
}

export const defaultRiderPose = (): RiderPose => {
  return {
    shoulderLeft: new Vector3(-RIDER.shoulder.x, RIDER.shoulder.y, RIDER.shoulder.z),
    shoulderRight: RIDER.shoulder.clone(),
    throttle: 0,
    brake: 0,
    clutch: 0,
    grip: 0.5,
  };
};
