import { type BufferAttribute, BufferGeometry, DetachedBindMode, type Material, Matrix4, Mesh, SkinnedMesh, Vector3 } from 'three';
import { clamp, smoothstep } from '../../../core/math';
import type { Figure } from '../../creature/Figure';
import type { HunterPart } from '../../creature/library';
import { createFleshMaterial } from './flesh';
import type { RideAssets } from './library';

const PARTS = ['face', 'mouth', 'body', 'straps'] as const satisfies readonly HunterPart[];

interface Worn {
  readonly mesh: SkinnedMesh;
  readonly plain: BufferGeometry;
  readonly wide: BufferGeometry;
  readonly first: number;
  readonly whole: BufferAttribute | null;
  readonly split: BufferAttribute | null;
}

const SPLIT = 0.12;
const ONE = new Vector3(1, 1, 1);
const point = new Vector3();
const shift = new Matrix4();

export class Gape {
  readonly gullet: Mesh;
  readonly tongue: Mesh;
  readonly skull = new Matrix4();
  private readonly worn: readonly Worn[];

  constructor(private readonly figure: Figure, { pieces }: RideAssets) {
    this.worn = PARTS.map((part) => {
      const mesh = figure.parts[part];
      const plain = mesh.geometry;
      const extra = pieces[`gape-${part}`];
      const wide = new BufferGeometry();
      const { position = [], normal = [] } = plain.morphAttributes;
      const fits = extra.getAttribute('position').count === plain.getAttribute('position').count;

      for (const [name, attribute] of Object.entries(plain.attributes)) wide.setAttribute(name, attribute);
      wide.setIndex(plain.getIndex());
      wide.morphTargetsRelative = plain.morphTargetsRelative;
      const { position: moved = [], normal: turned = [] } = extra.morphAttributes;
      wide.morphAttributes.position = fits ? [...position, ...moved] : position;
      wide.morphAttributes.normal = fits ? [...normal, ...turned] : normal;

      const whole = plain.getIndex();

      return { mesh, plain, wide, first: position.length, whole, split: fits ? extra.getIndex() : whole };
    });

    const flesh = createFleshMaterial({ value: 0 }, { value: 0.25 });
    this.gullet = this.inner(pieces.gullet, flesh, 'ride-gullet');
    this.tongue = this.inner(pieces['gape-tongue'], createFleshMaterial({ value: 0 }, { value: 0.06 }), 'ride-lick');
  }

  private inner(geometry: BufferGeometry, material: Material, name: string): Mesh {
    const mesh = new Mesh(geometry, material);
    mesh.name = name;
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.visible = false;

    return mesh;
  }

  private count(geometry: BufferGeometry): number {
    return geometry.morphAttributes.position?.length ?? 0;
  }

  aim(): Matrix4 {
    const head = this.figure.joint('head');

    return this.skull.compose(head.point, head.facing, ONE).multiply(shift.makeTranslation(point.copy(head.rest).negate()));
  }

  wear(): void {
    for (const { mesh, wide } of this.worn) {
      mesh.geometry = wide;
      mesh.morphTargetInfluences ??= [];
      const { morphTargetInfluences } = mesh;

      while (morphTargetInfluences.length < this.count(wide)) morphTargetInfluences.push(0);
    }
  }

  open(amount: number, time: number): void {
    const near = amount < 0.5 ? amount * 2 : 2 - amount * 2;
    const far = clamp(amount * 2 - 1, 0, 1);

    for (const { wide, whole, split } of this.worn) {
      wide.setIndex(amount > SPLIT ? split : whole);
    }

    for (const { mesh, first } of this.worn) {
      const { morphTargetInfluences } = mesh;
      if (!morphTargetInfluences || morphTargetInfluences.length <= first) continue;

      morphTargetInfluences[first] = near;
      morphTargetInfluences[first + 1] = far;
    }

    const { gullet, tongue, figure, skull } = this;
    const shown = figure.parts.face.visible;
    gullet.visible = amount > 0.02 && shown;
    tongue.visible = amount > SPLIT && shown;
    const drawn = smoothstep(0.5, 1, amount);

    if (gullet.morphTargetInfluences) {
      gullet.morphTargetInfluences[0] = near;
      gullet.morphTargetInfluences[1] = far;
    }

    if (tongue.morphTargetInfluences) {
      tongue.morphTargetInfluences[0] = near;
      tongue.morphTargetInfluences[1] = far;
      tongue.morphTargetInfluences[2] = drawn * (0.7 * Math.sin(time * 4.3) + 0.3 * Math.sin(time * 9.1 + 1));
      tongue.morphTargetInfluences[3] = drawn * (0.45 + 0.55 * Math.sin(time * 5.7 + 0.8));
    }

    for (const mesh of [gullet, tongue]) {
      mesh.matrix.copy(skull);
      mesh.matrixWorldNeedsUpdate = true;
    }
  }

  rehearsal(): readonly Mesh[] {
    return this.worn.map(({ mesh, wide }) => {
      const twin = new SkinnedMesh(wide, mesh.material);
      twin.frustumCulled = false;
      twin.bindMode = DetachedBindMode;
      twin.bind(mesh.skeleton, new Matrix4());
      twin.morphTargetInfluences = Array.from({ length: this.count(wide) }, () => 0);

      return twin;
    });
  }

  reset(): void {
    for (const { mesh, plain, first } of this.worn) {
      mesh.geometry = plain;
      if (first === 0) mesh.morphTargetInfluences = undefined;
      else if (mesh.morphTargetInfluences) mesh.morphTargetInfluences.length = first;
    }

    this.gullet.visible = false;
    this.tongue.visible = false;
  }
}
