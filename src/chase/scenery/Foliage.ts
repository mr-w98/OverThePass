import { type BufferGeometry, DynamicDrawUsage, GLSL3, InstancedBufferAttribute, type InstancedBufferGeometry, Mesh, type ShaderMaterial, Sphere, Vector3 } from 'three';
import { SkyMaterial } from '../../render/atmosphere';
import type { Flora } from '../../world/vegetation/Flora';
import { releaseInstances, shareGeometry } from '../../world/vegetation/InstancePool';
import { createPlantMaterial } from '../../world/vegetation/foliageMaterial';

const LOW = new Vector3(0.86, 0.9, 0.7);
const HIGH = new Vector3(1.26, 0.98, 0.66);
const SETTLING = 'if (leaf < 0.5) local.y += settleOn(local, turn, range);';
const HANGING = /* glsl */ `
  float depth = max(-local.y, 0.0);
  float turned = length(iShape.yz);

  if (turned > 0.001) {
    vec2 way = iShape.yz / turned;
    float angle = turned * mix(mix(0.5, 1.0, min(depth * 0.95, 1.0)), 1.0, smoothstep(1.3, 1.55, turned));
    float along = dot(local.xz, way);
    local.xz += way * (sin(angle) * depth + (cos(angle) - 1.0) * along);
    local.y = sin(angle) * along - cos(angle) * depth;
  }
`;

const PLACE = 'iPlace';
const SHAPE = 'iShape';
const FADE = 'iFade';

export const createLeafMaterials = (flora: Flora): { standing: ShaderMaterial; hanging: ShaderMaterial } => {
  const [spray, sprayData, , , bark, , barkNormal] = flora.textures;
  const standing = createPlantMaterial({ spray, sprayData, bark, barkNormal }, LOW, HIGH, 0.55, 0, 0);
  const hanging = new SkyMaterial({
    glslVersion: GLSL3,
    vertexShader: standing.vertexShader.replace(SETTLING, HANGING).replace('local.xz += iShape.yz * rise;', ''),
    fragmentShader: standing.fragmentShader,
    side: standing.side,
    uniforms: { ...standing.uniforms, uSupple: { value: 1.15 } },
  });

  return { standing, hanging };
};

export class LeafCluster {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;

  private readonly place: InstancedBufferAttribute;
  private readonly shape: InstancedBufferAttribute;

  constructor(source: BufferGeometry, material: ShaderMaterial, readonly count: number, reach: number) {
    const geometry = shareGeometry(source, Infinity);
    this.place = new InstancedBufferAttribute(new Float32Array(count * 4), 4);
    this.shape = new InstancedBufferAttribute(new Float32Array(count * 4), 4);
    this.place.setUsage(DynamicDrawUsage);
    this.shape.setUsage(DynamicDrawUsage);
    const fade = new Float32Array(count * 4);

    for (let i = 0; i < count; i++) {
      fade.set([1, 1, 2, 1], i * 4);
    }

    geometry.setAttribute(PLACE, this.place);
    geometry.setAttribute(SHAPE, this.shape);
    geometry.setAttribute(FADE, new InstancedBufferAttribute(fade, 4));
    geometry.instanceCount = count;
    geometry.boundingSphere = new Sphere(new Vector3(), reach);
    this.mesh = new Mesh(geometry, material);
    this.mesh.matrixAutoUpdate = false;
    this.mesh.renderOrder = -3;
  }

  center(at: Readonly<Vector3>): void {
    this.mesh.geometry.boundingSphere?.center.copy(at);
  }

  setPlace(i: number, x: number, y: number, z: number, yaw: number): void {
    const { array } = this.place;
    array[i * 4] = x;
    array[i * 4 + 1] = y;
    array[i * 4 + 2] = z;
    array[i * 4 + 3] = yaw;
    this.place.needsUpdate = true;
  }

  setShape(i: number, scale: number, bendX: number, bendZ: number, seed: number): void {
    const { array } = this.shape;
    array[i * 4] = scale;
    array[i * 4 + 1] = bendX;
    array[i * 4 + 2] = bendZ;
    array[i * 4 + 3] = seed;
    this.shape.needsUpdate = true;
  }

  shift(dx: number, dy: number, dz: number): void {
    const { array } = this.place;

    for (let i = 0; i < this.count; i++) {
      array[i * 4] += dx;
      array[i * 4 + 1] += dy;
      array[i * 4 + 2] += dz;
    }

    const { boundingSphere } = this.mesh.geometry;
    if (boundingSphere) boundingSphere.center.set(boundingSphere.center.x + dx, boundingSphere.center.y + dy, boundingSphere.center.z + dz);
    this.place.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    releaseInstances(this.mesh.geometry);
  }
}
