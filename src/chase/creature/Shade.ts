import { DetachedBindMode, GLSL3, Group, LessDepth, type Matrix4, Matrix4 as Mat4, type Object3D, SkinnedMesh, Vector4 } from 'three';
import { ATMOSPHERE_FUNCTIONS, ATMOSPHERE_PARS, atmosphere, SkyMaterial } from '../../render/atmosphere';
import type { Figure } from './Figure';

const LIFT = 0.018;

const VERTEX = /* glsl */ `
#include <skinning_pars_vertex>
uniform vec4 uGround;
uniform mat4 uBody;
uniform float uStamp;
${ATMOSPHERE_PARS}
out vec3 vSpot;

void main() {
  vec3 transformed = position;
  #include <skinbase_vertex>
  #include <skinning_vertex>
  vec3 world = (uBody * vec4(transformed, 1.0)).xyz;
  vec3 up = uGround.xyz;
  vec3 light = vec3(0.0, 100.0, 0.0);
#ifdef CHASE
  light = SHADE_LAMP;
#endif
  vec3 way = world - light;
  float high = dot(up, light) - uGround.w;
  float sinks = -dot(up, way);
  float reach = sinks > 1e-3 ? min(high / sinks, FURTHEST) : FURTHEST;
  vec3 spot = light + way * max(reach, 1.0);
  spot -= up * (dot(up, spot) - uGround.w);
  vSpot = spot;
  gl_Position = abs(uTime - uStamp) > 0.15 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(spot, 1.0);
}
`;

const FRAGMENT = /* glsl */ `
in vec3 vSpot;
out vec4 outColor;
uniform vec4 uGround;
uniform vec3 uCenter;
uniform mat4 projectionMatrix;
${ATMOSPHERE_PARS}
${ATMOSPHERE_FUNCTIONS}

void main() {
  vec3 ray = normalize(vSpot - cameraPosition);
  float down = dot(uGround.xyz, ray);
  if (down > -1e-4) discard;

  vec3 spot = cameraPosition + ray * ((uGround.w - dot(uGround.xyz, cameraPosition)) / down);
  vec4 clip = projectionMatrix * viewMatrix * vec4(spot, 1.0);
  gl_FragDepth = clamp(clip.z / clip.w * 0.5 + 0.5, 0.0, 1.0);

  float shade = 0.0;
#ifdef CHASE
  float lit = SHADE_POWER;
  shade = lit / (lit + SHADE_FILL);
#endif

  float range = length(spot - cameraPosition);
  float away = distance(spot, uCenter);
  shade *= exp(-away * 0.16) * smoothstep(9.0, 5.0, away) * smoothstep(0.2, 0.6, range);
  shade *= exp(-stormExtinction(cameraPosition, ray, range));
  if (shade < 0.004) discard;

  outColor = vec4(0.0, 0.0, 0.0, shade * 0.86);
}
`;

export class Shade {
  readonly group = new Group();

  private readonly ground = { value: new Vector4(0, 1, 0, 0) };
  private readonly body = { value: new Mat4() };
  private now = -1;
  private readonly stamp = { value: -1 };
  private readonly center = { value: atmosphere.uSunColor.value.clone() };

  constructor(figure: Figure, private readonly guest: Object3D) {
    this.group.add(this.cast(figure, 'uFront.xyz', 'headBeam(spot + uGround.xyz * 0.05)', '0.16', 9), this.cast(figure, 'uTail.xyz', 'tailBeam(spot + uGround.xyz * 0.05)', '0.07', 6));
  }

  private cast(figure: Figure, lamp: string, power: string, fill: string, furthest: number): SkinnedMesh {
    const { far } = figure.parts;
    const material = new SkyMaterial({
      glslVersion: GLSL3,
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      defines: { SHADE_LAMP: lamp, SHADE_POWER: power, SHADE_FILL: fill, FURTHEST: furthest.toFixed(1) },
      uniforms: { ...atmosphere, uGround: this.ground, uBody: this.body, uCenter: this.center, uStamp: this.stamp },
      transparent: true,
      depthFunc: LessDepth,
    });
    const mesh = new SkinnedMesh(far.geometry, material);
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.renderOrder = 2;
    mesh.bindMode = DetachedBindMode;
    mesh.bind(far.skeleton, new Mat4());
    mesh.onBeforeRender = (): void => {
      this.follow();
      material.uniformsNeedUpdate = true;
    };

    return mesh;
  }

  private follow(): void {
    const { guest, body, stamp } = this;
    body.value.copy(guest.matrixWorld);
    stamp.value = guest.parent ? this.now : -1;
  }

  twin(): Group {
    const group = new Group();

    for (const own of this.group.children as SkinnedMesh[]) {
      const mesh = new SkinnedMesh(own.geometry, own.material);
      mesh.frustumCulled = false;
      mesh.bindMode = DetachedBindMode;
      mesh.bind(own.skeleton, new Mat4());
      group.add(mesh);
    }

    return group;
  }

  place(world: Matrix4): void {
    this.now = atmosphere.uTime.value;
    const e = world.elements;
    this.center.value.set(e[12], e[13], e[14]);
    this.ground.value.set(e[4], e[5], e[6], e[4] * e[12] + e[5] * e[13] + e[6] * e[14] + LIFT);
  }
}
