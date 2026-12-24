import { AlwaysDepth, BufferAttribute, BufferGeometry, GLSL3, Mesh, OrthographicCamera, RawShaderMaterial, type IUniform, type WebGLRenderer, type WebGLRenderTarget } from 'three';

const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
const triangle = new BufferGeometry();
triangle.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));

const VERTEX = /* glsl */ `
in vec3 position;
out vec2 vUv;

void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

export class FullscreenPass {
  readonly material: RawShaderMaterial;
  readonly uniforms: Record<string, IUniform>;
  private readonly mesh: Mesh;

  constructor(fragment: string, uniforms: Record<string, IUniform>, defines: Record<string, number> = {}, writesDepth = false) {
    this.uniforms = uniforms;
    this.material = new RawShaderMaterial({
      glslVersion: GLSL3,
      vertexShader: VERTEX,
      fragmentShader: 'precision highp float;\nprecision highp int;\nin vec2 vUv;\nout vec4 outColor;\n' + fragment,
      uniforms,
      defines,
      depthTest: writesDepth,
      depthWrite: writesDepth,
      depthFunc: AlwaysDepth,
    });
    this.mesh = new Mesh(triangle, this.material);
    this.mesh.frustumCulled = false;
  }

  render(renderer: WebGLRenderer, target: WebGLRenderTarget | null): void {
    renderer.setRenderTarget(target);
    renderer.render(this.mesh, camera);
  }

  dispose(): void {
    this.material.dispose();
  }
}
