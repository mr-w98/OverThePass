import { type BufferGeometry, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, type ShaderMaterial } from 'three';

export interface Stream {
  readonly name: string;
  readonly width: number;
}

export const shareGeometry = (source: BufferGeometry, end: number): InstancedBufferGeometry => {
  const geometry = new InstancedBufferGeometry();

  for (const [name, attribute] of Object.entries(source.attributes)) {
    geometry.setAttribute(name, attribute);
  }

  if (!source.boundingSphere) source.computeBoundingSphere();
  geometry.boundingSphere = source.boundingSphere;
  geometry.setIndex(source.getIndex());
  geometry.setDrawRange(0, end);

  return geometry;
};

export const releaseInstances = (geometry: InstancedBufferGeometry): void => {
  for (const [name, attribute] of Object.entries(geometry.attributes)) {
    if (!(attribute instanceof InstancedBufferAttribute)) geometry.deleteAttribute(name);
  }

  geometry.setIndex(null);
  geometry.dispose();
};

export class InstancePool {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;

  protected arrays: Float32Array[];
  private attributes: InstancedBufferAttribute[] = [];
  private count = 0;

  constructor(
    private readonly source: BufferGeometry,
    private readonly end: number,
    material: ShaderMaterial,
    private readonly streams: readonly Stream[],
    private capacity: number,
  ) {
    this.arrays = streams.map(({ width }) => new Float32Array(capacity * width));
    this.mesh = new Mesh(this.bind(), material);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.visible = false;
  }

  protected claim(): number {
    if (this.count >= this.capacity) this.widen();

    return this.count++;
  }

  flush(): void {
    const { mesh, streams, count } = this;
    this.count = 0;
    mesh.visible = count > 0;
    if (this.attributes[0].array !== this.arrays[0]) this.renew();
    mesh.geometry.instanceCount = count;
    if (count === 0) return;

    this.attributes.forEach((attribute, i) => {
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, count * streams[i].width);
      attribute.needsUpdate = true;
    });
  }

  private widen(): void {
    this.capacity *= 2;
    this.arrays = this.arrays.map((array) => {
      const wider = new Float32Array(array.length * 2);
      wider.set(array);

      return wider;
    });
  }

  private renew(): void {
    const { mesh } = this;
    const spent = mesh.geometry;
    mesh.geometry = this.bind();
    releaseInstances(spent);
  }

  private bind(): InstancedBufferGeometry {
    const geometry = shareGeometry(this.source, this.end);
    this.attributes = this.streams.map(({ name, width }, i) => {
      const attribute = new InstancedBufferAttribute(this.arrays[i], width);
      attribute.setUsage(DynamicDrawUsage);
      geometry.setAttribute(name, attribute);

      return attribute;
    });
    geometry.instanceCount = 0;

    return geometry;
  }
}
