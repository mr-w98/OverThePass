import { AddEquation, CustomBlending, DetachedBindMode, DoubleSide, LinearFilter, LinearMipmapLinearFilter, type Material, Matrix4, type Mesh, MeshBasicMaterial, type MeshStandardMaterial, type Object3D, OneFactor, PerspectiveCamera, Scene, SkinnedMesh, Vector3, WebGLRenderTarget, type WebGLRenderer } from 'three';
import { Quality } from '../core/types';
import { bolt, boltUniforms } from './bolt';
import { lampUniforms } from './lamps';

const SIZES: Record<Quality, number> = {
  [Quality.Low]: 768,
  [Quality.Medium]: 1024,
  [Quality.High]: 1024,
  [Quality.Ultra]: 1536,
};
const LAYER = 5;
const GAIN = 15;
const BODY = /^hunter-(far|hands|hair)$/;
const GUEST_CORE = 1.15;
const GUEST_ROOM = 1.75;
const RIDER_CORE = 0.95;
const RIDER_ROOM = 1.3;
const HELD = 0.6;
const UNCAST = 1e5;

interface Mark {
  readonly mesh: SkinnedMesh;
  readonly bone: number;
  readonly spot: Vector3;
  readonly out: Vector3;
}

const paint = (red: number, green: number): MeshBasicMaterial => {
  const material = new MeshBasicMaterial({ side: DoubleSide, depthTest: false, depthWrite: false, fog: false, toneMapped: false, transparent: true, blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneFactor });
  material.color.setRGB(red, green, 0);

  return material;
};

export class BoltShadow {
  private readonly target = new WebGLRenderTarget(4, 4, { depthBuffer: false, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter });
  private readonly camera = new PerspectiveCamera(30, 1, 0.5, 80);
  private readonly guests = new Scene();
  private readonly solid = paint(1, 0);
  private readonly strands = paint(1, 0);
  private readonly vehicle = paint(0, 1);
  private readonly twins: SkinnedMesh[] = [];
  private readonly core = new Vector3();
  private readonly seat = new Vector3();
  private readonly axis = new Vector3();
  private readonly to = new Vector3();
  private readonly marks: Mark[] = [];
  private helmet: Object3D | null = null;
  private marked = -1;

  constructor() {
    this.guests.matrixWorldAutoUpdate = false;
    this.vehicle.alphaTest = 0;
  }

  setQuality(quality: Quality): void {
    this.target.setSize(SIZES[quality], SIZES[quality]);
  }

  wear(guest: Object3D | null): void {
    this.guests.clear();
    this.twins.length = 0;
    this.marks.length = 0;
    this.marked = -1;
    if (!guest) return;

    guest.traverse((node) => {
      const own = node as SkinnedMesh;
      if (!own.isSkinnedMesh) return;
      if (own.name === 'hunter-hands') this.find(own, 'handR', bolt.hand);
      if (own.name === 'hunter-face') this.find(own, 'head', bolt.crown);
      if (!BODY.test(own.name)) return;

      const hair = own.name === 'hunter-hair';
      if (hair) this.sheer(own.material as Material);

      const twin = new SkinnedMesh(own.geometry, hair ? this.strands : this.solid);
      twin.frustumCulled = false;
      twin.matrixAutoUpdate = false;
      twin.matrixWorldAutoUpdate = false;
      twin.bindMode = DetachedBindMode;
      twin.bind(own.skeleton, new Matrix4());
      this.twins.push(twin);
      this.guests.add(twin);
    });
  }

  private find(mesh: SkinnedMesh, name: string, out: Vector3): void {
    const bone = mesh.skeleton.bones.findIndex((node) => node.name === name);
    const { position, skinIndex, skinWeight } = mesh.geometry.attributes;
    const spot = new Vector3();
    const point = new Vector3();
    let count = 0;

    for (let i = 0; i < position.count; i++) {
      let held = 0;

      for (let k = 0; k < 4; k++) {
        if (skinIndex.getComponent(i, k) === bone) held += skinWeight.getComponent(i, k);
      }

      if (held < HELD) continue;

      spot.add(point.fromBufferAttribute(position, i));
      count++;
    }

    if (bone < 0 || count === 0) return;

    this.marks.push({ mesh, bone, spot: spot.divideScalar(count), out });
  }

  private track(guest: Object3D): void {
    for (const { mesh, bone, spot, out } of this.marks) {
      const { bones, boneInverses } = mesh.skeleton;
      out.copy(spot).applyMatrix4(boneInverses[bone]).applyMatrix4(bones[bone].matrixWorld).applyMatrix4(guest.matrixWorld);
    }

    lampUniforms.uFace.value.copy(bolt.crown);
  }

  private sheer(source: Material): void {
    const { roughnessMap } = source as MeshStandardMaterial;
    if (!roughnessMap || this.strands.alphaMap === roughnessMap) return;

    this.strands.alphaMap = roughnessMap;
    this.strands.alphaTest = 0.3;
    this.strands.needsUpdate = true;
  }

  private mark(cockpit: Scene): void {
    if (this.marked === bolt.serial) return;

    this.marked = bolt.serial;
    this.helmet = cockpit.getObjectByName('rider-helmet') ?? null;
    cockpit.traverse((node) => {
      const mesh = node as Mesh;
      if (mesh.isMesh && mesh.castShadow) mesh.layers.enable(LAYER);
    });
  }

  private aim(guest: Object3D, eye: Vector3): void {
    const { camera, core, seat, axis, to } = this;
    core.setFromMatrixPosition(guest.matrixWorld);
    core.y += GUEST_CORE;
    seat.copy(eye);
    seat.y += RIDER_CORE - 1.45;
    const near = core.distanceTo(bolt.from);
    const far = seat.distanceTo(bolt.from);
    axis.copy(core).sub(bolt.from).divideScalar(near).multiplyScalar(0.5).add(to.copy(seat).sub(bolt.from).multiplyScalar(0.5 / far)).normalize();
    if (bolt.alone) axis.copy(core).sub(bolt.from).normalize();

    const spread = bolt.alone ? this.width(core, GUEST_ROOM) : Math.max(this.width(core, GUEST_ROOM), this.width(seat, RIDER_ROOM));
    camera.fov = Math.min(100, (spread * 360) / Math.PI);
    camera.position.copy(bolt.from);
    camera.lookAt(to.copy(bolt.from).add(axis));
    camera.updateMatrixWorld();
    camera.updateProjectionMatrix();
    boltUniforms.uBoltMatrix.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    boltUniforms.uBoltReach.value.set(Math.max(0.6, to.copy(core).sub(bolt.from).dot(axis) - 0.9), bolt.alone ? UNCAST : Math.max(0.6, to.copy(seat).sub(bolt.from).dot(axis) - 0.7), bolt.cast, bolt.veil);
  }

  private width(core: Vector3, room: number): number {
    const { axis, to } = this;
    to.copy(core).sub(bolt.from);
    const reach = to.length();

    return Math.acos(Math.min(1, to.dot(axis) / reach)) + Math.asin(Math.min(0.95, room / reach));
  }

  render(renderer: WebGLRenderer, guest: Object3D | null, cockpit: Scene, eye: Vector3): void {
    const { uBolt, uBoltReach, uBoltMap } = boltUniforms;
    uBoltMap.value = this.target.texture;
    uBolt.value.set(bolt.from.x, bolt.from.y, bolt.from.z, bolt.flash * GAIN);
    uBoltReach.value.z = 0;
    uBoltReach.value.w = 0;
    if (guest?.visible) this.track(guest);
    if (bolt.flash <= 0 || bolt.cast <= 0 || !guest) return;

    this.guests.visible = guest.visible;

    this.aim(guest, eye);
    this.draw(renderer, guest, cockpit);
  }

  private draw(renderer: WebGLRenderer, guest: Object3D, cockpit: Scene): void {
    const { camera, guests, twins, target } = this;
    this.mark(cockpit);
    const before = renderer.getRenderTarget();
    const { autoClear } = renderer;

    for (const twin of twins) {
      twin.matrixWorld.copy(guest.matrixWorld);
    }

    renderer.setRenderTarget(target);
    renderer.autoClear = true;
    renderer.render(guests, camera);
    renderer.autoClear = false;

    if (!bolt.alone) this.drawVehicle(renderer, cockpit);

    renderer.autoClear = autoClear;
    renderer.setRenderTarget(before);
  }

  private drawVehicle(renderer: WebGLRenderer, cockpit: Scene): void {
    const { camera, helmet } = this;
    const shown = helmet?.visible ?? false;
    if (helmet) helmet.visible = true;
    camera.layers.set(LAYER);
    cockpit.overrideMaterial = this.vehicle;
    renderer.render(cockpit, camera);
    cockpit.overrideMaterial = null;
    camera.layers.set(0);
    if (helmet) helmet.visible = shown;
  }

  rehearse(renderer: WebGLRenderer, guest: Object3D, cockpit: Scene): void {
    this.marked = -1;
    this.guests.visible = true;
    bolt.alone = false;
    this.camera.position.set(0, 0, 40);
    this.camera.lookAt(0, 0, 0);
    this.camera.updateMatrixWorld();
    this.draw(renderer, guest, cockpit);
    this.marked = -1;
  }
}
