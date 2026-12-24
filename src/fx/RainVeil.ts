import { BufferAttribute, BufferGeometry, GLSL3, Mesh, NormalBlending, ShaderMaterial } from 'three';
import { FX_FUNCTIONS, FX_PARS, type FxUniforms } from './fxShared';

const COLUMNS = 40;
const ROWS = 24;

const VERTEX = /* glsl */ `
out vec4 vSheets;
out vec3 vHaze;
out float vStretch;
uniform float uAmount;
${FX_PARS}
${FX_FUNCTIONS}

const vec4 REACH = vec4(7.0, 18.0, 38.0, 78.0);

float sheetAt(vec3 ray, float reach) {
  vec3 p = ray * reach;
  vec2 q = p.xz + cameraPosition.xz + uFall.xz * (p.y / max(1.0, -uFall.y)) - uFogDrift * 0.92;
  float wide = textureLod(uNoise, q * (11.0 / 1024.0), 0.0).r;
  float fine = textureLod(uNoise, q * (37.0 / 1024.0) + 0.4, 0.0).g;

  return smoothstep(0.3, 0.78, wide * 0.64 + fine * 0.36);
}

void main() {
  vec2 screen = position.xy;
  vec3 view = vec3(screen.x / projectionMatrix[0][0], screen.y / projectionMatrix[1][1], -1.0);
  vStretch = length(view);
  vec3 ray = (view / vStretch) * mat3(viewMatrix);
  vSheets = vec4(sheetAt(ray, REACH.x), sheetAt(ray, REACH.y), sheetAt(ray, REACH.z), sheetAt(ray, REACH.w));
  vSheets = mix(vec4(0.22), vec4(1.75), vSheets) * uAmount * (1.0 + 0.45 * uGust);
  vHaze = stormHaze(ray) * 1.035;
  gl_Position = vec4(screen, 0.5, 1.0);
}
`;

const FRAGMENT = /* glsl */ `
in vec4 vSheets;
in vec3 vHaze;
in float vStretch;
out vec4 outColor;
uniform sampler2D uSoft;
uniform vec2 uViewport;

void main() {
  float range = textureLod(uSoft, gl_FragCoord.xy / uViewport, 0.0).a * vStretch;
  vec4 passed = clamp(vec4(range) - vec4(1.0, 11.0, 26.0, 52.0), vec4(0.0), vec4(10.0, 15.0, 26.0, 58.0));
  float alpha = 1.0 - exp(-dot(vSheets, passed));
  outColor = vec4(vHaze * alpha, alpha);
}
`;

const createGrid = (): BufferGeometry => {
  const position = new Float32Array((COLUMNS + 1) * (ROWS + 1) * 3);
  const index: number[] = [];

  for (let row = 0; row <= ROWS; row++) {
    for (let column = 0; column <= COLUMNS; column++) {
      const at = row * (COLUMNS + 1) + column;
      position.set([(column / COLUMNS) * 2 - 1, (row / ROWS) * 2 - 1, 0], at * 3);
      if (row < ROWS && column < COLUMNS) index.push(at, at + 1, at + COLUMNS + 1, at + COLUMNS + 1, at + 1, at + COLUMNS + 2);
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(position, 3));
  geometry.setIndex(index);

  return geometry;
};

export class RainVeil {
  readonly mesh: Mesh;
  private readonly geometry = createGrid();
  private readonly uniforms;

  constructor(shared: FxUniforms) {
    this.uniforms = { ...shared, uAmount: { value: 0 } };

    const material = new ShaderMaterial({
      glslVersion: GLSL3,
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: this.uniforms,
      transparent: true,
      premultipliedAlpha: true,
      depthTest: false,
      depthWrite: false,
      blending: NormalBlending,
    });
    this.mesh = new Mesh(this.geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 30;
    this.mesh.matrixAutoUpdate = false;
  }

  update(rain: number): void {
    this.mesh.visible = rain > 0.04;
    this.uniforms.uAmount.value = rain * rain * 0.0034 + rain * 0.0006;
  }

  dispose(): void {
    this.geometry.dispose();
    (this.mesh.material as ShaderMaterial).dispose();
  }
}
