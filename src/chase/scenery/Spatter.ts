import { GLSL3, InstancedBufferAttribute, type InstancedBufferGeometry, Mesh, type ShaderMaterial, Vector2, type Vector3, Vector4 } from 'three';
import { Random } from '../../core/math';
import { atmosphere, SkyMaterial } from '../../render/atmosphere';
import { quadGeometry } from './Flares';
import { SPATTER_FRAGMENT, SPATTER_VERTEX } from './lightShaders';

const BURSTS = 10;
const DROPS = 72;
const LASTING = 1.1;

const createGeometry = (): InstancedBufferGeometry => {
  const random = new Random(7151);
  const count = BURSTS * DROPS;
  const seeds = new Float32Array(count * 4);
  const bursts = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    seeds.set([random.next(), random.next(), random.next(), random.next()], i * 4);
    bursts[i] = Math.floor(i / DROPS);
  }

  const geometry = quadGeometry();
  geometry.setAttribute('aSeed', new InstancedBufferAttribute(seeds, 4));
  geometry.setAttribute('aBurst', new InstancedBufferAttribute(bursts, 1));
  geometry.instanceCount = count;

  return geometry;
};

export class Spatter {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;

  private readonly bursts = Array.from({ length: BURSTS }, () => new Vector4());
  private readonly ages = Array.from({ length: BURSTS }, () => new Vector2(LASTING * 2, 0));
  private next = 0;

  constructor() {
    this.mesh = new Mesh(
      createGeometry(),
      new SkyMaterial({
        glslVersion: GLSL3,
        vertexShader: SPATTER_VERTEX,
        fragmentShader: SPATTER_FRAGMENT,
        defines: { BURSTS },
        uniforms: { ...atmosphere, uBursts: { value: this.bursts }, uAges: { value: this.ages } },
        transparent: true,
        depthWrite: false,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 7;
  }

  throw(at: Readonly<Vector3>, radius: number, force: number): void {
    this.bursts[this.next].set(at.x, at.y, at.z, Math.max(0.02, radius));
    this.ages[this.next].set(0, force);
    this.next = (this.next + 1) % BURSTS;
  }

  update(dt: number): void {
    let alive = false;

    for (const age of this.ages) {
      if (age.x > LASTING) continue;

      age.x += dt;
      alive = true;
    }

    this.mesh.visible = alive;
  }

  clear(): void {
    for (const age of this.ages) {
      age.x = LASTING * 2;
    }

    this.mesh.visible = false;
  }

  shift(dx: number, dy: number, dz: number): void {
    for (const burst of this.bursts) {
      burst.x += dx;
      burst.y += dy;
      burst.z += dz;
    }
  }

  sample(): Mesh {
    return new Mesh(createGeometry(), this.mesh.material);
  }
}
