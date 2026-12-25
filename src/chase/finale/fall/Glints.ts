import { AddEquation, BufferAttribute, BufferGeometry, CustomBlending, Mesh, type Object3D, OneFactor, type PerspectiveCamera, ShaderMaterial, Vector2, Vector3, ZeroFactor } from 'three';
import type { Creature } from '../../creature/Creature';

const TOWARD = 0.13;

const VERTEX = /* glsl */ `
uniform vec3 uEyes[2];
uniform float uSize;
varying vec2 vSpot;

void main() {
  int which = int(position.z + 0.5);
  vSpot = position.xy;
  vec4 view = viewMatrix * vec4(uEyes[which], 1.0);
  view.xyz *= 1.0 - ${TOWARD.toFixed(3)} / length(view.xyz);
  view.xy += position.xy * uSize * max(-view.z, 0.4);
  gl_Position = projectionMatrix * view;
}
`;

const FRAGMENT = /* glsl */ `
uniform float uPower;
uniform vec3 uTint;
uniform vec2 uGlare;
varying vec2 vSpot;

void main() {
  float away = length(vSpot);
  float core = exp(-away * away * uGlare.x) * 5.0;
  float halo = exp(-away * 5.5) * uGlare.y * smoothstep(1.0, 0.4, away);
  gl_FragColor = vec4(uTint * (core + halo) * uPower, 0.0);
}
`;

export class Glints {
  readonly mesh: Mesh;

  private readonly uniforms = { uEyes: { value: [new Vector3(), new Vector3()] }, uSize: { value: 0.013 }, uPower: { value: 0 }, uTint: { value: new Vector3(1, 0.86, 0.62) }, uGlare: { value: new Vector2(42, 0.35) } };

  constructor(private readonly creature: Creature) {
    const geometry = new BufferGeometry();
    const spots: number[] = [];

    for (const which of [0, 1]) {
      spots.push(-1, -1, which, 1, -1, which, 1, 1, which, -1, 1, which);
    }

    geometry.setAttribute('position', new BufferAttribute(new Float32Array(spots), 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
    this.mesh = new Mesh(geometry, new ShaderMaterial({ uniforms: this.uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT, blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor, depthWrite: false, transparent: true }));
    this.mesh.name = 'finale-glints';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 62;
  }

  show(home: Object3D | null): void {
    if (home) home.add(this.mesh);
    else this.mesh.removeFromParent();
  }

  update(power: number, camera: PerspectiveCamera): void {
    const { creature, uniforms } = this;
    const { figure, root } = creature;
    uniforms.uPower.value = power;
    uniforms.uSize.value = 0.013 * Math.tan((camera.fov * Math.PI) / 360) / 0.4;
    uniforms.uTint.value.set(1, 0.86, 0.62);
    uniforms.uGlare.value.set(42, 0.35);
    this.mesh.visible = power > 0.002;
    uniforms.uEyes.value[0].copy(figure.joint('eyeL').point).applyMatrix4(root.matrixWorld);
    uniforms.uEyes.value[1].copy(figure.joint('eyeR').point).applyMatrix4(root.matrixWorld);
  }

  dazzle(at: Vector3, power: number, size: number, camera: PerspectiveCamera): void {
    const { uniforms } = this;
    uniforms.uPower.value = power;
    uniforms.uSize.value = (size * Math.tan((camera.fov * Math.PI) / 360)) / 0.4;
    uniforms.uTint.value.set(0.92, 0.97, 1);
    uniforms.uGlare.value.set(420, 0.55);
    this.mesh.visible = power > 0.002;
    for (const eye of uniforms.uEyes.value) eye.copy(at);
  }
}
