import { Bone, DetachedBindMode, Group, Matrix4, type Material, type Object3D, Skeleton as Bones, SkinnedMesh, Vector3 } from 'three';
import { HUNTER_PARTS, type HunterPart } from './library';
import { type Digit, type Joint, type JointSeed, JOINTS, type Side, Skeleton } from './Skeleton';

const MORPHS: Partial<Record<HunterPart, readonly string[]>> = {
  body: ['breath', 'tense'],
  hands: ['grip'],
  face: ['open', 'snarl', 'press', 'strain', 'lid'],
  mouth: ['open', 'snarl', 'press', 'strain'],
};

const END = 'End';
const ONE = new Vector3(1, 1, 1);

const missing = (what: string): Error => new Error(`추격 장면 모델에 필요한 부분이 없습니다 (${what}).`);

const readSkeleton = (scene: Object3D): Skeleton => {
  const known = new Set(JOINTS);
  const seeds: JointSeed[] = [];
  const ends = new Map<string, Vector3>();

  scene.traverse((node) => {
    const at = new Vector3().setFromMatrixPosition(node.matrixWorld);
    if (known.has(node.name) && !seeds.some(({ name }) => name === node.name)) seeds.push({ name: node.name, parent: known.has(node.parent?.name ?? '') ? (node.parent as Object3D).name : null, rest: at });
    else if (node.name.endsWith(END)) ends.set(node.name.slice(0, -END.length), at);
    else if (/^(palm|ball|heel)[LR]$|^mouth$/.test(node.name) && !(node as SkinnedMesh).isMesh) ends.set(node.name, at);
  });

  return new Skeleton(seeds, ends);
};

export class Figure {
  readonly skeleton: Skeleton;
  readonly parts: Record<HunterPart, SkinnedMesh>;

  private readonly bones = new Map<string, Bone>();
  private readonly sets: Bones[];

  constructor(scene: Group) {
    scene.updateMatrixWorld(true);
    this.skeleton = readSkeleton(scene);

    for (const { name } of this.skeleton.joints) {
      const bone = new Bone();
      bone.name = name;
      bone.matrixAutoUpdate = false;
      bone.matrixWorldAutoUpdate = false;
      this.bones.set(name, bone);
    }

    const sources = new Map<Bones, Bones>();
    const parts = {} as Record<HunterPart, SkinnedMesh>;

    for (const name of HUNTER_PARTS) {
      const wanted = new RegExp(`^${name}(_\\d+)?$`);
      let source: SkinnedMesh | null = null;

      scene.traverse((node) => {
        if (source || !(node as SkinnedMesh).isSkinnedMesh) return;
        if (wanted.test(node.name) || wanted.test(node.parent?.name ?? '')) source = node as SkinnedMesh;
      });
      if (!source) throw missing(name);

      parts[name] = this.adopt(name, source, sources);
    }

    this.parts = parts;
    this.sets = [...sources.values()];
    this.solve();
    this.commit();
  }

  private adopt(name: HunterPart, source: SkinnedMesh, known: Map<Bones, Bones>): SkinnedMesh {
    const { skeleton: old, morphTargetDictionary = {} } = source;

    for (const morph of MORPHS[name] ?? []) {
      if (morphTargetDictionary[morph] === undefined) throw missing(`${name}.${morph}`);
    }

    let bones = known.get(old);

    if (!bones) {
      const own = old.bones.map(({ name: joint }) => {
        const bone = this.bones.get(joint);
        if (!bone) throw missing(joint);

        return bone;
      });
      const bases = old.boneInverses.map((inverse, i) => new Matrix4().multiplyMatrices(old.bones[i].matrixWorld, inverse));
      bones = new Bones(own, bases);
      known.set(old, bones);
    }

    const mesh = new SkinnedMesh(source.geometry, source.material);
    mesh.name = `hunter-${name}`;
    mesh.frustumCulled = false;
    mesh.morphTargetDictionary = morphTargetDictionary;
    mesh.morphTargetInfluences = source.morphTargetInfluences ? source.morphTargetInfluences.map(() => 0) : undefined;
    mesh.bindMode = DetachedBindMode;
    mesh.bind(bones, new Matrix4());

    return mesh;
  }

  get joints(): readonly Joint[] {
    return this.skeleton.joints;
  }

  joint(name: string): Joint {
    return this.skeleton.joint(name);
  }

  tip(digit: Digit, side: Side, out: Vector3): Vector3 {
    return this.skeleton.tip(digit, side, out);
  }

  paint(part: HunterPart, material: Material): void {
    this.parts[part].material = material;
  }

  morph(name: string, amount: number): void {
    for (const part of HUNTER_PARTS) {
      const { morphTargetDictionary, morphTargetInfluences } = this.parts[part];
      const slot = morphTargetDictionary?.[name];
      if (slot !== undefined && morphTargetInfluences) morphTargetInfluences[slot] = amount;
    }
  }

  twin(): Group {
    const group = new Group();

    for (const name of HUNTER_PARTS) {
      const own = this.parts[name];
      const mesh = new SkinnedMesh(own.geometry, own.material);
      mesh.name = own.name;
      mesh.frustumCulled = false;
      mesh.morphTargetDictionary = own.morphTargetDictionary;
      mesh.morphTargetInfluences = own.morphTargetInfluences;
      mesh.bindMode = DetachedBindMode;
      mesh.bind(own.skeleton, new Matrix4());
      group.add(mesh);
    }

    return group;
  }

  solve(): void {
    this.skeleton.solve();
  }

  commit(): void {
    for (const { name, point, facing, rest } of this.skeleton.joints) {
      const matrix = (this.bones.get(name) as Bone).matrixWorld.compose(point, facing, ONE);
      const e = matrix.elements;
      const { x, y, z } = rest;
      e[12] -= e[0] * x + e[4] * y + e[8] * z;
      e[13] -= e[1] * x + e[5] * y + e[9] * z;
      e[14] -= e[2] * x + e[6] * y + e[10] * z;
    }
  }

  dispose(): void {
    for (const set of this.sets) {
      set.dispose();
    }

    for (const name of HUNTER_PARTS) {
      this.parts[name].geometry.dispose();
    }
  }
}
