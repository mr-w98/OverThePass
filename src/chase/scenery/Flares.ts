import { AdditiveBlending, BufferAttribute, DynamicDrawUsage, GLSL3, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, type ShaderMaterial, type Vector3 } from 'three';
import { atmosphere, SkyMaterial } from '../../render/atmosphere';
import { FLARE_FRAGMENT, FLARE_VERTEX } from './lightShaders';

const CAPACITY = 20;

export const quadGeometry = (): InstancedBufferGeometry => {
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);

  return geometry;
};

const createFlareMaterial = (): ShaderMaterial => {
  return new SkyMaterial({
    glslVersion: GLSL3,
    vertexShader: FLARE_VERTEX,
    fragmentShader: FLARE_FRAGMENT,
    uniforms: { ...atmosphere },
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    premultipliedAlpha: true,
  });
};

export class Flares {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;

  private readonly spots = new InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4);
  private readonly shines = new InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4);
  private count = 0;

  constructor() {
    const geometry = quadGeometry();
    this.spots.setUsage(DynamicDrawUsage);
    this.shines.setUsage(DynamicDrawUsage);
    geometry.setAttribute('aSpot', this.spots);
    geometry.setAttribute('aShine', this.shines);
    geometry.instanceCount = 0;
    this.mesh = new Mesh(geometry, createFlareMaterial());
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 8;
  }

  restart(): void {
    this.count = 0;
  }

  add(at: Readonly<Vector3>, size: number, tint: Readonly<Vector3>, power: number, core: number): void {
    if (this.count >= CAPACITY || power <= 0.002) return;

    const offset = this.count++ * 4;
    const spots = this.spots.array;
    const shines = this.shines.array;
    spots[offset] = at.x;
    spots[offset + 1] = at.y;
    spots[offset + 2] = at.z;
    spots[offset + 3] = size;
    shines[offset] = tint.x * power;
    shines[offset + 1] = tint.y * power;
    shines[offset + 2] = tint.z * power;
    shines[offset + 3] = core;
  }

  flush(): void {
    const { mesh, count } = this;
    mesh.visible = count > 0;
    mesh.geometry.instanceCount = count;
    if (count === 0) return;

    this.spots.needsUpdate = true;
    this.shines.needsUpdate = true;
  }

  sample(): Mesh {
    const geometry = quadGeometry();
    geometry.setAttribute('aSpot', new InstancedBufferAttribute(new Float32Array(4), 4));
    geometry.setAttribute('aShine', new InstancedBufferAttribute(new Float32Array(4), 4));
    geometry.instanceCount = 1;

    return new Mesh(geometry, this.mesh.material);
  }
}
