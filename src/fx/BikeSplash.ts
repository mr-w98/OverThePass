import { Color, FloatType, GLSL3, Group, Matrix4, Mesh, NearestFilter, type Object3D, OrthographicCamera, RGBAFormat, Scene, ShaderMaterial, type Vector2, Vector3, WebGLRenderTarget, type WebGLRenderer } from 'three';
import { Random } from '../core/math';
import type { WeatherState } from '../core/types';
import { SplashMesh } from './SplashMesh';

const SIZE = 160;

export interface SplashRegion {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

export class BikeSplash {
  readonly group = new Group();

  private readonly splashes: SplashMesh;
  private readonly random = new Random(77);
  private points = new Float32Array(0);
  private clock = 0;
  private debt = 0;

  constructor(private readonly capacity: number) {
    this.splashes = new SplashMesh(capacity);
    this.splashes.mesh.renderOrder = 60;
    this.group.add(this.splashes.mesh);
  }

  bind(renderer: WebGLRenderer, surface: Object3D, frame: Object3D, region: SplashRegion): void {
    frame.updateWorldMatrix(true, true);
    surface.updateWorldMatrix(true, true);
    const toFrame = new Matrix4().copy(frame.matrixWorld).invert();
    const toSurface = new Matrix4().copy(surface.matrixWorld).invert().multiply(frame.matrixWorld);
    const material = new ShaderMaterial({
      glslVersion: GLSL3,
      vertexShader: 'out float vHeight; void main() { vec4 p = modelMatrix * vec4(position, 1.0); vHeight = p.y; gl_Position = projectionMatrix * viewMatrix * p; }',
      fragmentShader: 'in float vHeight; out vec4 outColor; void main() { outColor = vec4(vHeight, 1.0, 0.0, 1.0); }',
    });

    const scene = new Scene();
    surface.traverse((node) => {
      const mesh = node as Mesh;

      if (!mesh.isMesh || !mesh.visible || mesh.geometry.getAttribute('aLife')) return;

      const copy = new Mesh(mesh.geometry, material);
      copy.matrixAutoUpdate = false;
      copy.frustumCulled = false;
      copy.matrix.multiplyMatrices(toFrame, mesh.matrixWorld);
      scene.add(copy);
    });

    const width = region.maxX - region.minX;
    const depth = region.maxZ - region.minZ;
    const camera = new OrthographicCamera(-width / 2, width / 2, depth / 2, -depth / 2, 0, 2);
    camera.position.set((region.minX + region.maxX) / 2, region.maxY, (region.minZ + region.maxZ) / 2);
    camera.rotation.x = -Math.PI / 2;

    const target = new WebGLRenderTarget(SIZE, SIZE, { type: FloatType, format: RGBAFormat, minFilter: NearestFilter, magFilter: NearestFilter });
    const pixels = new Float32Array(SIZE * SIZE * 4);
    const previous = renderer.getRenderTarget();
    const clear = renderer.getClearColor(new Color());
    const clearAlpha = renderer.getClearAlpha();

    renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    renderer.readRenderTargetPixels(target, 0, 0, SIZE, SIZE, pixels);
    renderer.setRenderTarget(previous);
    renderer.setClearColor(clear, clearAlpha);
    target.dispose();
    material.dispose();

    this.collect(pixels, region, toSurface);
  }

  private collect(pixels: Float32Array, region: SplashRegion, toSurface: Matrix4): void {
    const found: number[] = [];
    const point = new Vector3();

    for (let attempt = 0; attempt < 6000 && found.length < 2400; attempt++) {
      const px = 1 + Math.floor(this.random.next() * (SIZE - 2));
      const py = 1 + Math.floor(this.random.next() * (SIZE - 2));
      const at = (py * SIZE + px) * 4;
      const y = pixels[at];

      if (pixels[at + 1] < 0.5 || y < region.minY || y > region.maxY) continue;

      const slopeX = Math.abs(pixels[at + 4] - y);
      const slopeZ = Math.abs(pixels[at + SIZE * 4] - y);

      if (slopeX + slopeZ > 0.012) continue;

      const x = region.minX + ((px + 0.5) / SIZE) * (region.maxX - region.minX);
      const z = region.maxZ - ((py + 0.5) / SIZE) * (region.maxZ - region.minZ);
      point.set(x, y, z).applyMatrix4(toSurface);
      found.push(point.x, point.y, point.z);
    }

    this.points = new Float32Array(found);
  }

  update(weather: WeatherState, viewport: Vector2, dt: number): void {
    this.clock += dt;
    const count = Math.floor(this.points.length / 3);

    if (dt > 0 && count > 0) {
      this.debt += this.capacity * 2.4 * weather.rain * (1 - weather.shelter) * Math.min(dt, 0.05);

      while (this.debt >= 1) {
        this.debt--;
        const at = Math.floor(this.random.next() * count) * 3;
        const vigor = this.random.next();
        const size = 0.0036 + 0.0055 * vigor * vigor;
        this.splashes.emit(this.points[at], this.points[at + 1] + 0.0005, this.points[at + 2], size, this.clock - this.random.next() * dt, 0.07 + 0.06 * vigor, 0.3 + 0.32 * vigor, this.random.next());
      }
    }

    this.splashes.update(this.clock, viewport);
  }

  clear(): void {
    this.splashes.clear();
    this.debt = 0;
  }

  dispose(): void {
    this.splashes.dispose();
  }
}
