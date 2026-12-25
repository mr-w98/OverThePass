import { type BufferAttribute, Group, type IUniform, Matrix4, Mesh, type MeshDepthMaterial, type MeshStandardMaterial, Object3D, Quaternion, type Texture, type Vector2, Vector3 } from 'three';
import { clamp, damp, saturate, smoothstep } from '../core/math';
import { MapId, Quality, RideMode, type RideState, type WeatherState } from '../core/types';
import { felt } from '../chase/feel/felt';
import { atmosphere } from '../render/atmosphere';
import { type BikeAsset, loadBikeAsset, loadBikeTexture, SPACE } from './bikeAsset';
import { BikeHull } from './bikeHull';
import { BikeStatus } from './BikeStatus';
import { BikeDamage, type BikeDebris } from './bikeDamage';
import { type BikeUniforms, CABLE_COUNT, createBikeUniforms, createDepthMaterial, createGlassMaterial, createSurfaceMaterial } from './bikeMaterial';
import { BIKE, LEVER } from './dimensions';
import { HeadlightBeam } from './HeadlightBeam';
import { InstrumentPanel } from './InstrumentPanel';

export type { BikeDebris } from './bikeDamage';
export { BIKE_ZONES, BikeZone, type BikeStatus, zoneDamage } from './BikeStatus';

const SWING_PIVOT = new Vector3(0, 0.47, 0.235);
const KEY_PIVOT = new Vector3(-0.03, 1.046, -0.44);
const GAUGE_PIVOT = new Vector3(0.012, 1.06, -0.49);
const LAMP_CENTER = new Vector3(0, 0.935, -0.65);
const LAMP_DIRECTION = new Vector3(0, -0.075, -1).normalize();
const BAR_YAW = 1.5;
const BAR_ROLL = 0.7;
const RATTLE = 0.013;
const RATTLE_PACE = 107;
const SQUAT = 0.09;
const SQUAT_DROP = 0.035;
const TURN = Math.PI * 2;
const RETIRE_FRAMES = 180;

interface Cable {
  from: Vector3;
  to: Vector3;
  sag: Vector3;
  length: number;
}

const mirrorX = (v: Vector3): Vector3 => new Vector3(-v.x, v.y, v.z);

const pivotGroup = (pivot: Vector3, parentPivot: Vector3): Group => {
  const group = new Group();
  group.position.copy(pivot).sub(parentPivot);

  return group;
};

export class BikeModel {
  readonly root = new Group();
  readonly chassis = new Group();
  readonly steering = pivotGroup(BIKE.steerPivot, new Vector3());
  readonly bars = pivotGroup(BIKE.barClampCenter, BIKE.steerPivot);
  readonly throttleTube = pivotGroup(BIKE.gripCenter, BIKE.barClampCenter);
  readonly leverRight = pivotGroup(LEVER.pivotRight, BIKE.barClampCenter);
  readonly leverLeft = pivotGroup(mirrorX(LEVER.pivotRight), BIKE.barClampCenter);
  readonly gripRight = new Object3D();
  readonly gripLeft = new Object3D();
  readonly headlight = { position: new Vector3(), direction: new Vector3(0, 0, -1), power: 1 };

  private readonly gauge = pivotGroup(GAUGE_PIVOT, BIKE.steerPivot);
  private readonly keyring = pivotGroup(KEY_PIVOT, BIKE.steerPivot);
  private readonly forkLower = pivotGroup(BIKE.frontAxle, BIKE.steerPivot);
  private readonly frontWheel = new Group();
  private readonly swing = pivotGroup(SWING_PIVOT, new Vector3());
  private readonly rearWheel = pivotGroup(BIKE.rearAxle, SWING_PIVOT);
  private readonly panel = new InstrumentPanel();
  private readonly light = new HeadlightBeam();
  private readonly wounds: BikeDamage;
  private readonly shadow: MeshDepthMaterial;
  private readonly cableShadow: MeshDepthMaterial;

  private readonly turn = new Quaternion();
  private readonly roll = new Quaternion();
  private readonly shiftIn = new Matrix4();
  private readonly shiftOut = new Matrix4();
  private readonly forkRest = new Vector3().copy(BIKE.frontAxle).sub(BIKE.steerPivot);
  private readonly throttleAxis = BIKE.gripAxis.clone();
  private readonly leverAxisRight = LEVER.axisRight.clone();
  private readonly leverAxisLeft = mirrorX(LEVER.axisRight);
  private readonly ahead = new Vector3(0, 0, 1);
  private readonly ground = new Vector3();
  private readonly groundUp = new Vector3(0, 1, 0);

  hull!: BikeHull;

  private asset: BikeAsset | null = null;
  private meshes: Mesh[] = [];
  private cables: (Cable | null)[] = [];
  private surfaces: MeshStandardMaterial[] = [];
  private retired: MeshStandardMaterial[] = [];
  private retiredFor = 0;
  private scene: { readonly value: Texture | null } | null = null;
  private sceneReady: { readonly value: number } | null = null;
  private quality = Quality.High;
  private detailed = true;
  private request = 0;

  private clock = 0;
  private keySwing = 0;
  private keySpeed = 0;
  private keyPitch = 0;
  private keyPitchSpeed = 0;
  private wet = 0.6;
  private stopLight = 0;
  private dry = false;

  private constructor(private readonly uniforms: BikeUniforms) {
    this.wounds = new BikeDamage(uniforms);
    this.shadow = createDepthMaterial(uniforms, false);
    this.cableShadow = createDepthMaterial(uniforms, true);
    this.root.rotation.order = 'YXZ';
    this.chassis.rotation.order = 'YXZ';
    this.root.add(this.chassis);
    this.chassis.add(this.steering, this.swing);
    this.steering.add(this.bars, this.gauge, this.keyring, this.forkLower);
    this.bars.add(this.throttleTube, this.leverRight, this.leverLeft, this.gripRight, this.gripLeft);
    this.forkLower.add(this.frontWheel);
    this.swing.add(this.rearWheel);
    this.placeGrip(this.gripRight, 1);
    this.placeGrip(this.gripLeft, -1);
  }

  static async load(quality: Quality = Quality.High): Promise<BikeModel> {
    const [asset, detail, drops] = await Promise.all([
      loadBikeAsset(quality >= Quality.Medium),
      loadBikeTexture('textures/bike-detail.webp', true),
      loadBikeTexture('textures/bike-drops.webp', true),
    ]);

    const bike = new BikeModel(createBikeUniforms(detail, drops));
    bike.quality = quality;
    bike.detailed = quality >= Quality.Medium;
    bike.light.setQuality(quality);
    bike.assemble(asset);

    return bike;
  }

  get beam(): Mesh {
    return this.light.mesh;
  }

  setSceneView(scene: IUniform<Texture | null>, ready: IUniform<number>): void {
    this.scene = scene;
    this.sceneReady = ready;
  }

  setMirrorView(view: IUniform<Texture | null>, matrix: IUniform<Matrix4>, ready: IUniform<number>): void {
    this.uniforms.uBikeMirror = view;
    this.uniforms.uBikeMirrorMatrix = matrix;
    this.uniforms.uBikeMirrorReady = ready;
  }

  get leverBend(): Readonly<Vector2> {
    return this.uniforms.uBikeBend.value;
  }

  hold(left: number, right: number, palms: number): void {
    this.uniforms.uBikeHeld.value.set(left, right, palms);
  }

  setQuality(quality: Quality): void {
    if (quality === this.quality) return;

    this.quality = quality;
    this.light.setQuality(quality);
    this.request++;

    if (quality >= Quality.Medium === this.detailed) {
      this.paint();
    } else {
      void this.exchange(quality >= Quality.Medium, this.request);
    }
  }

  private async exchange(detailed: boolean, request: number): Promise<void> {
    try {
      const asset = await loadBikeAsset(detailed);

      if (request !== this.request) return;

      this.detailed = detailed;
      this.assemble(asset);
    } catch (error) {
      console.warn(error);
    }
  }

  dress(map: MapId): void {
    this.dry = map === MapId.Ridge;
    this.uniforms.uBikeDust.value = this.dry ? 1 : 0;
    if (!this.dry) return;

    this.wet = 0;
    this.uniforms.uBikeWet.value = 0;
    this.uniforms.uBikeRain.value = 0;
  }

  createStatusModel(): BikeStatus {
    return new BikeStatus(this.asset!, this.uniforms, this.panel, GAUGE_PIVOT, Math.max(this.quality, Quality.High));
  }

  takeDebris(): BikeDebris[] {
    return this.wounds.takeDebris();
  }

  private placeGrip(anchor: Object3D, side: number): void {
    const outward = new Vector3(BIKE.gripAxis.x * side, BIKE.gripAxis.y, BIKE.gripAxis.z);
    const up = new Vector3(0, 1, 0).addScaledVector(outward, -outward.y).normalize();
    const forward = new Vector3().crossVectors(outward, up);

    anchor.position.set(BIKE.gripCenter.x * side, BIKE.gripCenter.y, BIKE.gripCenter.z).sub(BIKE.barClampCenter);
    anchor.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(outward, up, forward));
  }

  private assemble(asset: BikeAsset): void {
    for (const mesh of this.meshes) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
    }

    this.asset?.bakeCockpit.dispose();
    this.asset?.bakeBody.dispose();
    this.asset = asset;

    const owners: Record<string, [node: Object3D, pivot: Vector3]> = {
      chassis: [this.chassis, new Vector3()],
      cable: [this.chassis, new Vector3()],
      steering: [this.steering, BIKE.steerPivot],
      bars: [this.bars, BIKE.barClampCenter],
      throttle: [this.throttleTube, BIKE.gripCenter],
      leverR: [this.leverRight, LEVER.pivotRight],
      leverL: [this.leverLeft, mirrorX(LEVER.pivotRight)],
      gauge: [this.gauge, GAUGE_PIVOT],
      keyring: [this.keyring, KEY_PIVOT],
      forkLower: [this.forkLower, BIKE.frontAxle],
      frontWheel: [this.frontWheel, BIKE.frontAxle],
      swing: [this.swing, SWING_PIVOT],
      rearWheel: [this.rearWheel, BIKE.rearAxle],
    };

    this.meshes = asset.parts.map(({ name, geometry }) => {
      const [group, kind] = name.split('__');
      const [node, pivot] = owners[group];
      const mesh = new Mesh(geometry);
      mesh.name = name;
      mesh.scale.setScalar(SPACE.span);
      mesh.position.copy(SPACE.low).sub(pivot);
      mesh.frustumCulled = group !== 'cable';

      if (kind === 'glass') mesh.renderOrder = 5;
      if (group === 'leverR' || group === 'leverL') this.measureLever(mesh, pivot);
      if (group === 'cable') this.measureCables(mesh);

      mesh.castShadow = kind !== 'glass';
      mesh.receiveShadow = true;
      mesh.customDepthMaterial = group === 'cable' ? this.cableShadow : this.shadow;

      node.add(mesh);

      return mesh;
    });

    this.hull = new BikeHull(this.meshes);
    this.panel.ink.position.copy(GAUGE_PIVOT).negate();
    this.gauge.add(this.panel.ink);
    this.paint();
  }

  private paint(): void {
    this.retired.push(...this.surfaces);
    this.retiredFor = 0;

    const cockpit = createSurfaceMaterial(this.uniforms, this.quality, false);
    const body = createSurfaceMaterial(this.uniforms, this.quality, false);
    const cable = createSurfaceMaterial(this.uniforms, this.quality, true);
    const glass = createGlassMaterial(this.uniforms);
    cockpit.aoMap = this.asset!.bakeCockpit;
    cable.aoMap = this.asset!.bakeCockpit;
    body.aoMap = this.asset!.bakeBody;
    this.surfaces = [cockpit, body, cable, glass];

    for (const mesh of this.meshes) {
      const [group, kind] = mesh.name.split('__');
      let material = kind === 'body' ? body : cockpit;

      if (group === 'cable') material = cable;
      if (kind === 'lcd') material = this.panel.plate;
      if (kind === 'glass') material = glass;

      mesh.material = material;
    }
  }

  private measureLever(mesh: Mesh, pivot: Vector3): void {
    const points = mesh.geometry.getAttribute('position');
    const tags = mesh.geometry.getAttribute('aTag') as BufferAttribute;
    const point = new Vector3();

    for (let i = 0; i < points.count; i++) {
      point.fromBufferAttribute(points, i).multiplyScalar(SPACE.span).add(SPACE.low);
      const reach = saturate((point.distanceTo(pivot) - LEVER.root) / LEVER.length);
      tags.setZ(i, Math.round(reach * 255));
    }
  }

  private measureCables(mesh: Mesh): void {
    const points = mesh.geometry.getAttribute('position');
    const tags = mesh.geometry.getAttribute('aTag');
    const point = new Vector3();

    this.cables = Array.from({ length: CABLE_COUNT }, (_, id) => {
      const sums = [new Vector3(), new Vector3(), new Vector3()];
      const counts = [0, 0, 0];

      for (let i = 0; id > 0 && i < points.count; i++) {
        if (tags.getW(i) !== id) continue;

        const hold = tags.getZ(i) / 255;
        const section = hold > 0.01 && hold < 0.1 ? 0 : Math.abs(hold - 0.5) < 0.07 ? 1 : hold > 0.9 && hold < 0.99 ? 2 : -1;

        if (section < 0) continue;

        sums[section].add(point.fromBufferAttribute(points, i).multiplyScalar(SPACE.span).add(SPACE.low));
        counts[section]++;
      }

      if (counts.some((count) => count === 0)) return null;

      const [from, middle, to] = sums.map((sum, i) => sum.divideScalar(counts[i]));
      const sag = middle.sub(point.addVectors(from, to).multiplyScalar(0.5));
      const chord = from.distanceTo(to);

      return { from, to, sag: sag.clone(), length: chord + (8 * sag.lengthSq()) / (3 * chord) };
    });
  }

  private bendCables(): void {
    const { uBikeBow, uBikeSteer } = this.uniforms;

    this.cables.forEach((cable, id) => {
      const bow = uBikeBow.value[id];

      if (!cable) {
        bow.set(0, 0, 0);

        return;
      }

      const rest = cable.sag.length();
      const chord = bow.copy(cable.to).applyMatrix4(uBikeSteer.value).distanceTo(cable.from);
      const depth = Math.sqrt(Math.max(0, (3 * chord * (cable.length - chord)) / 8));
      bow.copy(cable.sag).multiplyScalar(clamp(depth / Math.max(rest, 0.004), 0.3, 2.1) - 1);
    });
  }

  private releaseRetired(): void {
    if (this.retired.length === 0 || ++this.retiredFor < RETIRE_FRAMES) return;

    for (const material of this.retired) {
      material.dispose();
    }

    this.retired.length = 0;
  }

  update(state: RideState, weather: WeatherState, dt: number, frontPull = state.brake, clutchPull = state.clutch): void {
    this.clock += dt;
    this.releaseRetired();
    const riding = state.mode === RideMode.Riding;

    if (riding) {
      this.root.position.copy(state.position);
      this.root.rotation.set(state.pitch, state.yaw, state.lean);
    } else {
      this.root.position.copy(state.crash.bike.position);
      this.root.quaternion.copy(state.crash.bike.quaternion);
    }

    this.moveSuspension(state);
    this.bendCables();
    this.moveControls(state, frontPull, clutchPull, dt);
    this.wounds.update(state, this.meshes);
    this.updateSurface(state, weather, dt);
    this.updateLights(state, weather, riding, dt);
    const glare = this.facingSun(state, weather);
    this.uniforms.uBikeGlare.value.copy(atmosphere.uSunColor.value).multiplyScalar(glare * 0.005);
    this.panel.update(state, dt, saturate(0.25 + weather.storm * 0.45 + weather.canopy * 0.4), glare);
  }

  private facingSun(state: RideState, weather: WeatherState): number {
    if (!this.dry || state.mode !== RideMode.Riding) return 0;

    const sun = atmosphere.uSunDirection.value;
    const ahead = -sun.x * Math.sin(state.yaw) - sun.z * Math.cos(state.yaw);
    const low = 1 - smoothstep(0.15, 0.5, sun.y);

    return smoothstep(0.35, 1, ahead) * low * saturate(weather.dusk ?? 1) * atmosphere.uSunlit.value;
  }

  private moveSuspension(state: RideState): void {
    const { damage } = state;
    const frontDrop = state.forkTravel * BIKE.steerAxis.y;
    const rearDrop = state.shockTravel;

    this.chassis.position.y = -(frontDrop + rearDrop) / 2 - felt.squat * SQUAT_DROP;
    this.chassis.rotation.x = Math.atan2(rearDrop - frontDrop, BIKE.wheelbase) + felt.squat * SQUAT;

    const struck = felt.wrench + felt.rattle * RATTLE * Math.sin(this.clock * RATTLE_PACE) + felt.quake;
    this.turn.setFromAxisAngle(BIKE.steerAxis, state.steerAngle + struck);
    this.steering.quaternion.copy(this.turn);
    this.pivotMatrix(this.uniforms.uBikeSteer.value, this.turn, BIKE.steerPivot);

    this.turn.setFromAxisAngle(BIKE.steerAxis, -damage.barBend * BAR_YAW);
    this.roll.setFromAxisAngle(this.ahead, damage.barBend * BAR_ROLL);
    this.bars.quaternion.copy(this.turn).multiply(this.roll);
    this.pivotMatrix(this.uniforms.uBikeBars.value, this.bars.quaternion, BIKE.barClampCenter);

    const twist = damage.fork * (damage.scrapeLeft > damage.scrapeRight ? 0.09 : -0.09);
    this.forkLower.quaternion.setFromAxisAngle(BIKE.steerAxis, twist);
    this.forkLower.rotateZ(twist * 0.35);
    this.forkLower.position.copy(this.forkRest).addScaledVector(BIKE.steerAxis, state.forkTravel);
    this.frontWheel.rotation.x = -(state.frontWheelAngle % TURN);

    const arm = BIKE.rearAxle.z - SWING_PIVOT.z;
    this.swing.rotation.x = -Math.asin(Math.max(-0.4, Math.min(0.4, state.shockTravel / arm)));
    this.rearWheel.rotation.x = -(state.rearWheelAngle % TURN) - this.swing.rotation.x;
  }

  private pivotMatrix(out: Matrix4, turn: Quaternion, pivot: Vector3): void {
    this.shiftOut.makeTranslation(-pivot.x, -pivot.y, -pivot.z);
    out.makeRotationFromQuaternion(turn).premultiply(this.shiftIn.makeTranslation(pivot)).multiply(this.shiftOut);
  }

  private moveControls(state: RideState, frontPull: number, clutchPull: number, dt: number): void {
    this.throttleTube.quaternion.setFromAxisAngle(this.throttleAxis, state.throttle * LEVER.throttleTurn);
    this.leverRight.quaternion.setFromAxisAngle(this.leverAxisRight, -frontPull * LEVER.pull);
    this.leverLeft.quaternion.setFromAxisAngle(this.leverAxisLeft, clutchPull * LEVER.pull);

    const firing = (state.rpm / 60) * TURN;
    const idle = Math.exp(-(((state.rpm - 1300) / 1500) ** 2));
    const buzz = state.rpm < 50 ? 0 : 0.35 + 0.65 * idle;
    const beat = Math.sin(this.clock * firing);
    const cross = Math.sin(this.clock * firing * 0.5 + 1.3);

    this.gauge.rotation.set(beat * 0.0011 * buzz, 0, cross * 0.0008 * buzz);
    this.leverRight.rotateY(cross * 0.0009 * buzz * (1 - frontPull));
    this.leverLeft.rotateY(beat * 0.0009 * buzz * (1 - clutchPull));

    const step = Math.min(dt, 0.033);
    const sway = -state.lateralAccel * 0.05 - state.leanRate * 0.12;
    this.keySpeed += ((sway - this.keySwing) * 95 - this.keySpeed * 5.5 + cross * 5 * buzz) * step;
    this.keySwing += this.keySpeed * step;
    this.keyPitchSpeed += ((-state.accel * 0.045 - this.keyPitch) * 95 - this.keyPitchSpeed * 5.5 + state.front.impact * beat * 30) * step;
    this.keyPitch += this.keyPitchSpeed * step;
    this.keyring.rotation.set(Math.max(-0.5, Math.min(0.5, this.keyPitch)), 0, Math.max(-0.6, Math.min(0.6, this.keySwing)));
  }

  private updateSurface(state: RideState, weather: WeatherState, dt: number): void {
    const { uniforms } = this;
    const rain = this.dry ? 0 : weather.rain * (1 - weather.shelter);
    const target = this.dry ? 0 : Math.min(1, weather.film * 0.55 + weather.rain * 0.6) * (1 - 0.5 * weather.shelter);
    this.wet = damp(this.wet, target, target > this.wet ? 0.5 : 0.06, dt);

    uniforms.uBikeWet.value = this.wet;
    uniforms.uBikeRain.value = damp(uniforms.uBikeRain.value, rain, 1.2, dt);
    uniforms.uBikeTime.value = this.clock % 4096;
    uniforms.uBikeFlow.value = (uniforms.uBikeFlow.value + Math.max(0, state.speed - 5) * 0.012 * dt) % 64;
    uniforms.uBikeScene.value = this.scene?.value ?? null;
    uniforms.uBikeSceneReady.value = this.scene?.value && this.sceneReady ? this.sceneReady.value : 0;
    this.light.setScene(uniforms.uBikeScene.value, uniforms.uBikeSceneReady.value);
  }

  private updateLights(state: RideState, weather: WeatherState, riding: boolean, dt: number): void {
    const { uniforms, headlight } = this;
    const { damage } = state;
    const braking = riding && Math.max(state.brake, state.brakeFront, state.brakeRear) > 0.03 ? 1 : 0;
    this.stopLight = damp(this.stopLight, braking, 34, dt);

    const loose = smoothstep(0.3, 0.75, damage.headlight);
    const flicker = 1 - loose * smoothstep(0.1, 0.55, Math.sin(this.clock * 23.7) * Math.sin(this.clock * 7.3 + 1.1));
    const lamp = (1 - smoothstep(0.82, 0.95, damage.headlight)) * (1 - 0.45 * damage.headlight) * flicker;

    uniforms.uBikeTail.value = (0.55 + this.stopLight * 5.5) * (1 - 0.5 * smoothstep(0.7, 1, damage.total));
    uniforms.uBikeStop.value = this.stopLight;
    uniforms.uBikeShiver.value.set(felt.shiver[0], felt.shiver[1]);
    uniforms.uBikeBreath.value.set(felt.breath[0], felt.breath[1]);
    uniforms.uBikeRing.value = 2.6 * (1 - smoothstep(0.75, 0.95, damage.headlight) * 0.94);
    uniforms.uBikeLamp.value = 7 * lamp;

    this.steering.updateWorldMatrix(true, false);
    headlight.position.copy(LAMP_CENTER).sub(BIKE.steerPivot).applyMatrix4(this.steering.matrixWorld);
    headlight.direction.copy(LAMP_DIRECTION).transformDirection(this.steering.matrixWorld);
    headlight.power = lamp;

    if (riding) {
      this.groundUp.set(0, Math.cos(state.pitch), 0);
      this.groundUp.x = Math.sin(state.pitch) * Math.sin(state.yaw);
      this.groundUp.z = Math.sin(state.pitch) * Math.cos(state.yaw);
      this.ground.copy(state.position);
    } else {
      this.groundUp.set(0, 1, 0);
      this.ground.copy(headlight.position);
      this.ground.y = Math.min(state.crash.bike.position.y, headlight.position.y - 0.1);
    }

    this.light.update(headlight.position, headlight.direction, this.ground, this.groundUp, lamp * (1 - 0.35 * weather.clearing) * (1 - 0.8 * Math.min(1, felt.squat * 1.4)));
  }
}
