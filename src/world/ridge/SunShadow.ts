import { DepthFormat, DepthTexture, LessEqualCompare, LinearFilter, type Mesh, MeshDepthMaterial, OrthographicCamera, UnsignedIntType, Vector3, WebGLRenderTarget, type WebGLRenderer } from 'three';
import { Quality } from '../../core/types';
import { atmosphere } from '../../render/atmosphere';
import type { Flora } from '../vegetation/Flora';

const WIDE = 124;
const TALL = 92;
const DEPTH = 520;
const LEAD = 30;
const MOVE = 5;
const RISE = 3;
const SIZES: Record<Quality, number> = {
  [Quality.Low]: 0,
  [Quality.Medium]: 1024,
  [Quality.High]: 2048,
  [Quality.Ultra]: 3072,
};

export class SunShadow {
  private readonly camera = new OrthographicCamera(-WIDE / 2, WIDE / 2, TALL / 2, -TALL / 2, 1, DEPTH);
  private readonly solid = new MeshDepthMaterial();
  private readonly center = new Vector3(Infinity, 0, 0);
  private readonly spot = new Vector3();
  private readonly aim = new Vector3();
  private readonly side = new Vector3();
  private readonly above = new Vector3();
  private target: WebGLRenderTarget | null = null;
  private size = SIZES[Quality.High];

  setQuality(quality: Quality): void {
    if (SIZES[quality] === this.size) return;

    this.size = SIZES[quality];
    this.rest();
  }

  shift(dx: number, dz: number): void {
    this.center.x += dx;
    this.center.z += dz;
    this.forget();
  }

  forget(): void {
    this.center.x = Infinity;
  }

  rest(): void {
    this.target?.dispose();
    this.target = null;
    this.forget();
    atmosphere.uSunReady.value = 0;
    atmosphere.uSunMap.value = null;
  }

  update(renderer: WebGLRenderer, flora: Flora, props: Mesh, eye: Vector3, yaw: number): void {
    if (this.size === 0) return;

    const { spot, side, above, camera } = this;
    const sun = atmosphere.uSunDirection.value;
    spot.set(eye.x - Math.sin(yaw) * LEAD, eye.y - 4, eye.z - Math.cos(yaw) * LEAD);
    this.aim.copy(spot);

    if (Math.abs(spot.x - this.center.x) + Math.abs(spot.z - this.center.z) < MOVE && Math.abs(spot.y - this.center.y) < RISE) {
      this.focus();

      return;
    }

    this.center.copy(spot);
    side.set(-sun.z, 0, sun.x).normalize();
    above.crossVectors(side, sun).normalize();
    if (above.y < 0) above.negate();

    const texel = WIDE / this.size;
    const across = Math.round(spot.dot(side) / texel) * texel - spot.dot(side);
    const step = TALL / this.size;
    const rise = Math.round(spot.dot(above) / step) * step - spot.dot(above);
    spot.addScaledVector(side, across).addScaledVector(above, rise);
    camera.position.copy(spot).addScaledVector(sun, DEPTH * 0.45);
    camera.up.copy(above);
    camera.lookAt(spot);
    camera.updateMatrixWorld();
    flora.gatherShadows(camera);
    this.target ??= this.createTarget();

    const before = renderer.getRenderTarget();
    const { autoClear } = renderer;
    const dress = props.material;
    renderer.autoClear = true;
    renderer.setRenderTarget(this.target);
    renderer.render(flora.shadows, camera);
    renderer.autoClear = false;
    props.material = this.solid;
    renderer.render(props, camera);
    props.material = dress;
    renderer.autoClear = autoClear;
    renderer.setRenderTarget(before);

    const { elements } = atmosphere.uSunMatrix.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);

    for (let column = 0; column < 4; column++) {
      for (let row = 0; row < 3; row++) {
        elements[column * 4 + row] = elements[column * 4 + row] * 0.5 + (column === 3 ? 0.5 : 0);
      }
    }

    elements[14] -= 0.0007;
    atmosphere.uSunMap.value = this.target.depthTexture;
    atmosphere.uSunReady.value = 1;
    this.focus();
  }

  private focus(): void {
    const { x, y } = this.aim.applyMatrix4(atmosphere.uSunMatrix.value);
    atmosphere.uSunFocus.value.set(x, y);
  }

  private createTarget(): WebGLRenderTarget {
    const depth = new DepthTexture(this.size, this.size, UnsignedIntType);
    depth.format = DepthFormat;
    depth.compareFunction = LessEqualCompare;
    depth.minFilter = LinearFilter;
    depth.magFilter = LinearFilter;

    return new WebGLRenderTarget(this.size, this.size, { depthTexture: depth, generateMipmaps: false });
  }
}
