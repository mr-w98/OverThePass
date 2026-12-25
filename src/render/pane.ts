import type { Texture } from 'three';

export interface Pane {
  cells: Texture | null;
  crack: number;
  amount: number;
}

export const pane: Pane = {
  cells: null,
  crack: 0,
  amount: 0,
};

export const PANE_FAULTS = /* glsl */ `
uniform sampler2D uPane;
uniform vec3 uPaneSpot;

vec3 faultedPane(vec3 color, vec2 uv, float aspect) {
  vec2 ray = (uv * 2.0 - 1.0) * vec2(aspect, 1.0) * uPaneSpot.x;
  vec2 metres = vec2(atan(ray.x), ray.y / sqrt(1.0 + ray.x * ray.x)) * 0.1045 - vec2(0.0, 0.004);
  vec2 at = metres / vec2(0.34, 0.112) + 0.5;
  if (any(lessThan(at, vec2(0.0))) || any(greaterThan(at, vec2(1.0)))) return color;

  vec3 cell = textureLod(uPane, at, 0.0).rgb;
  vec2 tilt = cell.rg * 2.0 - 1.0;
  float slant = length(tilt);
  float freed = smoothstep(cell.b * 4.0, cell.b * 4.0 + 0.14, uPaneSpot.y) * uPaneSpot.z;
  if (slant < 0.02 || freed < 0.004) return color;

  vec2 bend = tilt * vec2(1.0 / aspect, 1.0) * (0.034 * freed);
  vec3 seen = vec3(joltScene(uv + bend * 0.93, 0.35).r, joltScene(uv + bend, 0.35).g, joltScene(uv + bend * 1.08, 0.35).b);
  float turned = 1.0 + dot(tilt, vec2(0.3, 0.75)) * 0.42 * freed;

  return mix(color, seen * turned, freed);
}
`;
