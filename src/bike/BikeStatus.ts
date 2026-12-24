import { type Color, Group, Matrix4, Mesh, type MeshStandardMaterial, type Object3D, type PerspectiveCamera, Quaternion, Vector2, Vector3 } from 'three';
import { smoothstep } from '../core/math';
import type { Quality, RideState } from '../core/types';
import { type BikeAsset, SPACE } from './bikeAsset';
import { BikeDamage } from './bikeDamage';
import { type BikeUniforms, CABLE_COUNT, createGlassMaterial, createStatusUniforms, createSurfaceMaterial, PART_COUNT } from './bikeMaterial';
import { BIKE_ZONES, type BikeZone, markZones } from './bikeZones';
import { BIKE } from './dimensions';
import type { InstrumentPanel } from './InstrumentPanel';

export { BIKE_ZONES, BikeZone, zoneDamage } from './bikeZones';

const BAR_YAW = 1.5;
const BAR_ROLL = 0.7;
const SAMPLES = 9000;
const BAR_GROUPS = new Set(['bars', 'throttle', 'leverR', 'leverL']);
const FORK_GROUPS = new Set(['forkLower', 'frontWheel']);

const pivoted = (pivot: Vector3): Group => {
  const group = new Group();
  group.position.copy(pivot);

  return group;
};

export class BikeStatus {
  readonly root = new Group();
  readonly center = new Vector3(0, 0.62, -0.02);
  readonly radius = 1.18;

  private readonly uniforms: BikeUniforms;
  private readonly status = createStatusUniforms();
  private readonly wounds: BikeDamage;
  private readonly bars = pivoted(BIKE.barClampCenter);
  private readonly fork = pivoted(BIKE.frontAxle);
  private readonly materials: MeshStandardMaterial[] = [];
  private readonly samples: Float32Array;
  private readonly sampleZones: Uint8Array;
  private readonly anchors: Vector3[] = Array.from({ length: BIKE_ZONES }, () => new Vector3());
  private readonly turn = new Quaternion();
  private readonly roll = new Quaternion();
  private readonly shiftIn = new Matrix4();
  private readonly shiftOut = new Matrix4();
  private readonly point = new Vector3();
  private readonly spot = new Vector2();
  private readonly ahead = new Vector3(0, 0, 1);

  constructor(asset: BikeAsset, shared: BikeUniforms, panel: InstrumentPanel, gaugePivot: Vector3, quality: Quality) {
    this.uniforms = {
      ...shared,
      uBikeWet: { value: 0.12 },
      uBikeRain: { value: 0 },
      uBikeTime: { value: 3.7 },
      uBikeFlow: { value: 0 },
      uBikeDirt: { value: 0.3 },
      uBikeDust: { value: 0 },
      uBikeScrape: { value: new Vector2() },
      uBikeParts: { value: new Array<number>(PART_COUNT).fill(1) },
      uBikeTail: { value: 0.4 },
      uBikeRing: { value: 1.2 },
      uBikeLamp: { value: 0.8 },
      uBikeCrack: { value: new Vector2() },
      uBikeSteer: { value: new Matrix4() },
      uBikeBars: { value: new Matrix4() },
      uBikeScene: { value: null },
      uBikeSceneReady: { value: 0 },
      uBikeMirror: { value: null },
      uBikeMirrorMatrix: { value: new Matrix4() },
      uBikeMirrorReady: { value: 0 },
      uBikeDent: { value: new Vector2() },
      uBikeBend: { value: new Vector2() },
      uBikeHeld: { value: new Vector3() },
      uBikeBow: { value: Array.from({ length: CABLE_COUNT }, () => new Vector3()) },
      uBikeGlare: { value: new Vector3() },
    };
    this.wounds = new BikeDamage(this.uniforms);
    this.root.add(this.bars, this.fork);

    const cockpit = createSurfaceMaterial(this.uniforms, quality, false, this.status);
    const body = createSurfaceMaterial(this.uniforms, quality, false, this.status);
    const cable = createSurfaceMaterial(this.uniforms, quality, true, this.status);
    const glass = createGlassMaterial(this.uniforms, this.status);
    cockpit.aoMap = asset.bakeCockpit;
    cable.aoMap = asset.bakeCockpit;
    body.aoMap = asset.bakeBody;
    this.materials.push(cockpit, body, cable, glass);

    const total = asset.parts.reduce((sum, { geometry }) => sum + geometry.getAttribute('position').count, 0);
    const step = Math.max(1, Math.floor(total / SAMPLES));
    const places: number[] = [];
    const owners: number[] = [];

    for (const { name, geometry } of asset.parts) {
      const [group, kind] = name.split('__');
      const zones = markZones(name, geometry);
      const parent: Object3D = BAR_GROUPS.has(group) ? this.bars : FORK_GROUPS.has(group) ? this.fork : this.root;
      const mesh = new Mesh(geometry, kind === 'body' ? body : cockpit);
      mesh.scale.setScalar(SPACE.span);
      mesh.position.copy(SPACE.low).sub(parent.position);
      mesh.frustumCulled = false;

      if (group === 'cable') mesh.material = cable;
      if (kind === 'lcd') mesh.material = panel.plate;

      if (kind === 'glass') {
        mesh.material = glass;
        mesh.renderOrder = 5;
      }

      parent.add(mesh);
      const points = geometry.getAttribute('position');

      for (let i = 0; i < points.count; i += step) {
        this.point.fromBufferAttribute(points, i).multiplyScalar(SPACE.span).add(SPACE.low);
        places.push(this.point.x, this.point.y, this.point.z);
        owners.push(zones[i]);
      }
    }

    const ink = new Mesh(panel.ink.geometry, panel.ink.material);
    ink.renderOrder = panel.ink.renderOrder;
    ink.position.copy(panel.ink.position).add(gaugePivot);
    this.root.add(ink);

    this.samples = new Float32Array(places);
    this.sampleZones = new Uint8Array(owners);
    this.placeAnchors();
  }

  private placeAnchors(): void {
    const counts = new Uint32Array(BIKE_ZONES);

    this.sampleZones.forEach((zone, i) => {
      counts[zone]++;
      this.anchors[zone].add(this.point.fromArray(this.samples, i * 3));
    });
    this.anchors.forEach((anchor, zone) => {
      anchor.divideScalar(Math.max(1, counts[zone]));
    });
  }

  anchor(zone: BikeZone, target: Vector3 = new Vector3()): Vector3 {
    return target.copy(this.anchors[zone]);
  }

  setTint(zone: BikeZone, color: Color, strength: number): void {
    this.status.uBikeZoneTint.value[zone].set(color.r, color.g, color.b, strength);
  }

  setShade(zone: BikeZone, shade: number): void {
    this.status.uBikeZoneShade.value[zone] = shade;
  }

  pick(x: number, y: number, camera: PerspectiveCamera, reach = 0.035): BikeZone | null {
    const { samples, sampleZones, point, spot } = this;
    let best = Infinity;
    let found: BikeZone | null = null;

    for (let i = 0; i < sampleZones.length; i++) {
      point.fromArray(samples, i * 3).applyMatrix4(this.root.matrixWorld);
      const range = point.distanceTo(camera.position);
      point.project(camera);
      if (point.z > 1) continue;

      const apart = spot.set((point.x - x) * camera.aspect, point.y - y).length();
      if (apart > reach) continue;

      const score = range + apart * 4;

      if (score < best) {
        best = score;
        found = sampleZones[i];
      }
    }

    return found;
  }

  update(state: RideState): void {
    const { damage } = state;
    const { uniforms } = this;
    this.wounds.update(state, []);
    uniforms.uBikeRing.value = 1.2 * (1 - smoothstep(0.75, 0.95, damage.headlight));
    uniforms.uBikeLamp.value = 0.8 * (1 - smoothstep(0.5, 0.9, damage.headlight));

    this.turn.setFromAxisAngle(BIKE.steerAxis, -damage.barBend * BAR_YAW);
    this.roll.setFromAxisAngle(this.ahead, damage.barBend * BAR_ROLL);
    this.bars.quaternion.copy(this.turn).multiply(this.roll);
    const { x, y, z } = BIKE.barClampCenter;
    this.shiftOut.makeTranslation(-x, -y, -z);
    uniforms.uBikeBars.value.makeRotationFromQuaternion(this.bars.quaternion).premultiply(this.shiftIn.makeTranslation(x, y, z)).multiply(this.shiftOut);

    const twist = damage.fork * (damage.scrapeLeft > damage.scrapeRight ? 0.09 : -0.09);
    this.fork.quaternion.setFromAxisAngle(BIKE.steerAxis, twist);
    this.fork.rotateZ(twist * 0.35);
  }

  dispose(): void {
    this.root.removeFromParent();
    this.root.clear();

    for (const material of this.materials) {
      material.dispose();
    }
  }
}
