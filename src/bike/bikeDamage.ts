import { BufferAttribute, BufferGeometry, Group, Mesh, Vector3 } from 'three';
import { clamp, saturate, smoothstep } from '../core/math';
import { type DamageState, RideMode, type RideState } from '../core/types';
import { isChased } from '../render/atmosphere';
import { SPACE } from './bikeAsset';
import { type BikeUniforms, onMirrorHead } from './bikeMaterial';

export interface BikeDebris {
  mesh: Group;
  position: Vector3;
  velocity: Vector3;
}

enum Piece {
  MirrorLeft = 1,
  MirrorRight = 2,
  FrontIndicatorLeft = 3,
  FrontIndicatorRight = 4,
  RearIndicatorLeft = 5,
  RearIndicatorRight = 6,
  LeverTipLeft = 7,
  LeverTipRight = 8,
  HeadlightGlass = 9,
  NumberPlate = 10,
  FrontFender = 11,
  SidePanelLeft = 12,
  SidePanelRight = 13,
}

interface Breakage {
  piece: Piece;
  side: number;
  wear: (damage: DamageState) => number;
}

const BREAKAGES: Breakage[] = [
  { piece: Piece.MirrorLeft, side: -1, wear: (damage) => Math.max(damage.mirrorLeft, damage.leverLeft / 0.5, damage.scrapeLeft / 0.6) },
  { piece: Piece.MirrorRight, side: 1, wear: (damage) => Math.max(damage.mirrorRight, damage.leverRight / 0.5, damage.scrapeRight / 0.6) },
  { piece: Piece.FrontIndicatorLeft, side: -1, wear: (damage) => damage.indicatorLeft / 0.6 },
  { piece: Piece.FrontIndicatorRight, side: 1, wear: (damage) => damage.indicatorRight / 0.6 },
  { piece: Piece.RearIndicatorLeft, side: -1, wear: (damage) => damage.indicatorLeft / 0.95 },
  { piece: Piece.RearIndicatorRight, side: 1, wear: (damage) => damage.indicatorRight / 0.95 },
  { piece: Piece.LeverTipLeft, side: -1, wear: (damage) => damage.leverLeft / 0.7 },
  { piece: Piece.LeverTipRight, side: 1, wear: (damage) => damage.leverRight / 0.7 },
  { piece: Piece.HeadlightGlass, side: 0, wear: (damage) => damage.headlight / 0.9 },
  { piece: Piece.NumberPlate, side: 0, wear: (damage) => damage.total / 0.8 },
  { piece: Piece.FrontFender, side: 0, wear: (damage) => damage.fork / 0.75 },
  { piece: Piece.SidePanelLeft, side: -1, wear: (damage) => (damage.tank + damage.scrapeLeft) / 1.35 },
  { piece: Piece.SidePanelRight, side: 1, wear: (damage) => (damage.tank + damage.scrapeRight) / 1.35 },
];

const extractPiece = (mesh: Mesh, piece: number, headOnly: boolean): BufferGeometry | null => {
  const source = mesh.geometry as BufferGeometry;
  const places = source.getAttribute('position');
  const tags = source.getAttribute('aTag').array as Uint8Array;
  const index = source.getIndex()!.array;
  const order = new Map<number, number>();
  const triangles: number[] = [];

  for (let i = 0; i < index.length; i += 3) {
    if (tags[index[i] * 4 + 1] !== piece) continue;
    if (headOnly && ![0, 1, 2].every((k) => onMirrorHead(places.getX(index[i + k]) * SPACE.span + SPACE.low.x, places.getY(index[i + k]) * SPACE.span + SPACE.low.y))) continue;

    for (let k = 0; k < 3; k++) {
      const vertex = index[i + k];

      if (!order.has(vertex)) order.set(vertex, order.size);

      triangles.push(order.get(vertex)!);
    }
  }

  if (triangles.length === 0) return null;

  const geometry = new BufferGeometry();

  for (const name of ['position', 'normal', 'uv', 'uv1', 'aTag']) {
    const attribute = source.getAttribute(name) as BufferAttribute;
    const size = attribute.itemSize;
    const from = attribute.array;
    const to = new (from.constructor as Uint8ArrayConstructor)(order.size * size);

    for (const [old, fresh] of order) {
      for (let k = 0; k < size; k++) {
        to[fresh * size + k] = from[old * size + k];
      }
    }

    geometry.setAttribute(name, new BufferAttribute(to, size, attribute.normalized));
  }

  const loose = geometry.getAttribute('aTag').array as Uint8Array;

  for (let i = 1; i < loose.length; i += 4) {
    loose[i] = 0;
  }

  geometry.setIndex(triangles);
  geometry.computeBoundingSphere();

  return geometry;
};

export class BikeDamage {
  private readonly broken = new Set<Piece>();
  private readonly pending: BikeDebris[] = [];
  private readonly outward = new Vector3();
  private fresh = true;

  constructor(private readonly uniforms: BikeUniforms) {}

  update(state: RideState, meshes: readonly Mesh[]): void {
    const { damage } = state;
    const { uniforms } = this;

    uniforms.uBikeScrape.value.set(saturate(damage.scrapeLeft), saturate(damage.scrapeRight));
    uniforms.uBikeBend.value.set(smoothstep(0.08, 0.7, damage.leverLeft), smoothstep(0.08, 0.7, damage.leverRight));
    uniforms.uBikeShard.value.set(smoothstep(0.15, 0.7, damage.mirrorLeft), smoothstep(0.15, 0.7, damage.mirrorRight));
    uniforms.uBikeCrack.value.set(smoothstep(0.06, 0.9, damage.gauge), smoothstep(0.1, 0.9, damage.headlight));
    uniforms.uBikeDirt.value = clamp(0.26 + damage.total * 0.5 + (state.mode === RideMode.Riding ? 0 : 0.12), 0, 0.85);

    const lean = damage.scrapeRight - damage.scrapeLeft;
    uniforms.uBikeDent.value.set(damage.tank * saturate(0.55 - lean), damage.tank * saturate(0.55 + lean));

    for (const breakage of BREAKAGES) {
      this.settle(breakage, state, meshes);
    }

    this.fresh = false;
  }

  private settle({ piece, side, wear }: Breakage, state: RideState, meshes: readonly Mesh[]): void {
    const gone = wear(state.damage) >= 1;

    if (gone === this.broken.has(piece)) return;

    this.uniforms.uBikeParts.value[piece] = gone ? 0 : 1;

    if (!gone) {
      this.broken.delete(piece);
      this.pending.length = 0;

      return;
    }

    this.broken.add(piece);

    if (!this.fresh && piece !== Piece.HeadlightGlass) this.release(piece, side, state, meshes);
  }

  private release(piece: Piece, side: number, state: RideState, meshes: readonly Mesh[]): void {
    const headOnly = isChased() && (piece === Piece.MirrorLeft || piece === Piece.MirrorRight);

    for (const source of meshes) {
      const geometry = extractPiece(source, piece, headOnly);

      if (!geometry) continue;

      const mesh = new Mesh(geometry, source.material);
      const center = geometry.boundingSphere!.center;
      mesh.scale.copy(source.scale);
      mesh.position.copy(center).multiply(source.scale).negate();

      const group = new Group();
      group.add(mesh);
      source.updateWorldMatrix(true, false);
      const position = center.clone().applyMatrix4(source.matrixWorld);
      source.parent!.getWorldQuaternion(group.quaternion);
      group.position.copy(position);

      const velocity = new Vector3();

      if (state.mode === RideMode.Riding) {
        velocity.set(-Math.sin(state.yaw), 0, -Math.cos(state.yaw)).multiplyScalar(state.speed * 0.86);
      } else {
        velocity.copy(state.crash.bikeVelocity);
      }

      this.outward.set(side * 1.7, 0, 0.5).applyQuaternion(group.quaternion);
      velocity.add(this.outward);
      velocity.y = Math.max(velocity.y, 0) + 1.6 + (piece % 3) * 0.5;
      this.pending.push({ mesh: group, position, velocity });
    }
  }

  takeDebris(): BikeDebris[] {
    return this.pending.splice(0);
  }
}
