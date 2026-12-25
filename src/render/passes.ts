import { ShaderChunk } from 'three';
import { LENS_COMPOSITE } from '../fx/lensComposite';
import { PANE_FAULTS } from './pane';

const LINEAR_DEPTH = /* glsl */ `
float toLinear(float raw) {
  float z = raw * 2.0 - 1.0;

  return 2.0 * uClip.x * uClip.y / (uClip.y + uClip.x - z * (uClip.y - uClip.x));
}
`;

export const COPY = /* glsl */ `
uniform sampler2D uColor;
uniform sampler2D uDepth;
uniform vec2 uClip;
uniform vec2 uTexel;
${LINEAR_DEPTH}

void main() {
  vec3 color = textureLod(uColor, vUv + uTexel * vec2(-0.5, -0.5), 0.0).rgb;
  color += textureLod(uColor, vUv + uTexel * vec2(0.5, -0.5), 0.0).rgb;
  color += textureLod(uColor, vUv + uTexel * vec2(-0.5, 0.5), 0.0).rgb;
  color += textureLod(uColor, vUv + uTexel * vec2(0.5, 0.5), 0.0).rgb;
  outColor = vec4(min(color * 0.25, vec3(8.0)), min(toLinear(textureLod(uDepth, vUv, 0.0).r), 2000.0));
}
`;

export const OCCLUSION = /* glsl */ `
uniform sampler2D uDepth;
uniform vec2 uClip;
uniform vec2 uTexel;
uniform vec4 uUnproject;
uniform float uFrame;
uniform float uReach;
${LINEAR_DEPTH}

vec3 viewAt(vec2 uv) {
  ivec2 size = textureSize(uDepth, 0);
  ivec2 at = clamp(ivec2(floor(uv * vec2(size))), ivec2(0), size - 1);
  vec2 middle = (vec2(at) + 0.5) / vec2(size);
  float depth = toLinear(texelFetch(uDepth, at, 0).r);

  return vec3((middle * uUnproject.xy + uUnproject.zw) * depth, -depth);
}

float gradientNoise(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}

void main() {
  vec2 origin = vUv + uTexel * 0.25;
  vec3 center = viewAt(origin);
  float depth = -center.z;

  if (depth > 90.0) {
    outColor = vec4(1.0, depth, 0.0, 1.0);
    return;
  }

  vec3 right = viewAt(origin + vec2(uTexel.x, 0.0)) - center;
  vec3 left = center - viewAt(origin - vec2(uTexel.x, 0.0));
  vec3 above = viewAt(origin + vec2(0.0, uTexel.y)) - center;
  vec3 below = center - viewAt(origin - vec2(0.0, uTexel.y));
  vec3 dx = abs(right.z) < abs(left.z) ? right : left;
  vec3 dy = abs(above.z) < abs(below.z) ? above : below;
  vec3 normal = normalize(cross(dx, dy));

  float radius = clamp(uReach / (uUnproject.x * depth), uTexel.x * 3.0, 0.11);
  float spin = gradientNoise(gl_FragCoord.xy + 5.588238 * mod(uFrame, 32.0));
  float offset = fract(spin * 7.31 + uFrame * 0.618034);
  float aspect = uTexel.x / uTexel.y;
  float blocked = 0.0;

  for (int i = 0; i < DIRECTIONS; i++) {
    float angle = (float(i) + spin) * 6.2831853 / float(DIRECTIONS);
    vec2 direction = vec2(cos(angle), sin(angle) / aspect);
    float horizon = 0.12;
    float hidden = 0.0;

    for (int k = 0; k < STEPS; k++) {
      float t = (float(k) + 0.35 + offset * 0.65) / float(STEPS);
      vec3 toward = viewAt(origin + direction * radius * t * t) - center;
      float range = length(toward);
      float rise = dot(toward, normal) / max(range, 1e-4);
      float weight = clamp(1.0 - (range * range) / (uReach * uReach * 1.9), 0.0, 1.0);

      if (rise > horizon) {
        hidden += (rise - horizon) * weight;
        horizon = mix(horizon, rise, weight);
      }
    }

    blocked += hidden;
  }

  float open = clamp(1.0 - blocked / float(DIRECTIONS) * 1.35, 0.0, 1.0);
  outColor = vec4(mix(open, 1.0, smoothstep(45.0, 90.0, depth)), depth, 0.0, 1.0);
}
`;

export const OCCLUSION_BLUR = /* glsl */ `
uniform sampler2D uOcclusion;
uniform vec2 uStep;

void main() {
  vec2 center = textureLod(uOcclusion, vUv, 0.0).rg;
  float sum = center.r * 0.28;
  float weight = 0.28;

  for (int i = -3; i <= 3; i++) {
    if (i == 0) continue;

    vec2 tap = textureLod(uOcclusion, vUv + uStep * float(i), 0.0).rg;
    float w = exp(-float(i * i) * 0.16) * 0.24 * exp(-abs(tap.g - center.g) / (0.02 * center.g + 0.03));
    sum += tap.r * w;
    weight += w;
  }

  outColor = vec4(sum / weight, center.g, 0.0, 1.0);
}
`;

export const SHADE = /* glsl */ `
uniform sampler2D uColor;
uniform sampler2D uOcclusion;
uniform sampler2D uDepth;
uniform vec2 uClip;
uniform float uFogDensity;
uniform float uStrength;
${LINEAR_DEPTH}

void main() {
  vec4 color = textureLod(uColor, vUv, 0.0);
  float depth = toLinear(textureLod(uDepth, vUv, 0.0).r);
  ivec2 size = textureSize(uOcclusion, 0);
  vec2 spot = vUv * vec2(size) - 0.5;
  ivec2 corner = ivec2(floor(spot));
  vec2 part = spot - vec2(corner);
  float sum = 0.0;
  float weight = 0.0;

  for (int i = 0; i < 4; i++) {
    ivec2 offset = ivec2(i & 1, i >> 1);
    vec2 tap = texelFetch(uOcclusion, clamp(corner + offset, ivec2(0), size - 1), 0).rg;
    vec2 near = mix(1.0 - part, part, vec2(offset));
    float w = near.x * near.y * exp(-abs(tap.g - depth) / (0.015 * depth + 0.03)) + 1e-5;
    sum += tap.r * w;
    weight += w;
  }

  float blocked = sum / weight;
  float shown = exp(-depth * uFogDensity * 1.5) * uStrength;
  float open = mix(1.0, blocked * blocked * 0.35 + blocked * 0.65, shown);
  outColor = vec4(color.rgb * mix(vec3(open), vec3(1.0), (1.0 - open) * 0.12), color.a);
}
`;

export const RESOLVE = /* glsl */ `
uniform sampler2D uColor;
uniform sampler2D uDepth;
uniform sampler2D uHistory;
uniform mat4 uReproject;
uniform vec2 uJitter;
uniform vec2 uSourceSize;
uniform vec2 uTargetSize;
uniform float uValid;
uniform float uFreeze;

vec3 toYCoCg(vec3 c) {
  return vec3(dot(c, vec3(0.25, 0.5, 0.25)), dot(c, vec3(0.5, 0.0, -0.5)), dot(c, vec3(-0.25, 0.5, -0.25)));
}

vec3 toRgb(vec3 c) {
  return vec3(c.x + c.y - c.z, c.x + c.z, c.x - c.y - c.z);
}

vec3 squeeze(vec3 c) {
  return c / (1.0 + max(c.r, max(c.g, c.b)));
}

vec3 expand(vec3 c) {
  return c / max(1.0 - max(c.r, max(c.g, c.b)), 1e-3);
}

vec3 sampleHistory(vec2 uv) {
  vec2 position = uv * uTargetSize;
  vec2 middle = floor(position - 0.5) + 0.5;
  vec2 f = position - middle;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f));
  vec2 w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
  vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f));
  vec2 w3 = f * f * (-0.5 + 0.5 * f);
  vec2 w12 = w1 + w2;
  vec2 texel = 1.0 / uTargetSize;
  vec2 p0 = (middle - 1.0) * texel;
  vec2 p3 = (middle + 2.0) * texel;
  vec2 p12 = (middle + w2 / w12) * texel;

  vec3 sum = textureLod(uHistory, vec2(p12.x, p0.y), 0.0).rgb * (w12.x * w0.y);
  sum += textureLod(uHistory, vec2(p0.x, p12.y), 0.0).rgb * (w0.x * w12.y);
  sum += textureLod(uHistory, vec2(p12.x, p12.y), 0.0).rgb * (w12.x * w12.y);
  sum += textureLod(uHistory, vec2(p3.x, p12.y), 0.0).rgb * (w3.x * w12.y);
  sum += textureLod(uHistory, vec2(p12.x, p3.y), 0.0).rgb * (w12.x * w3.y);
  float weight = w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y;

  return max(sum / weight, vec3(0.0));
}

void main() {
  vec2 source = vUv * uSourceSize + uJitter;
  vec2 cell = floor(source);
  vec3 sum = vec3(0.0);
  float weight = 0.0;
  vec3 mean = vec3(0.0);
  vec3 square = vec3(0.0);
  vec3 low = vec3(1e5);
  vec3 high = vec3(-1e5);
  float closest = 1.0;
  vec2 closestCell = cell;
  float tightness = max(1.0, uTargetSize.x / uSourceSize.x);
  float reactive = 0.0;

  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      ivec2 at = ivec2(clamp(cell + vec2(float(x), float(y)), vec2(0.0), uSourceSize - 1.0));
      vec4 fetched = texelFetch(uColor, at, 0);
      vec3 tap = squeeze(fetched.rgb);
      reactive = max(reactive, 1.0 - clamp(fetched.a, 0.0, 1.0));
      vec2 away = vec2(at) + 0.5 - source;
      float w = exp(-dot(away, away) * 3.1 * tightness);
      sum += tap * w;
      weight += w;

      vec3 shade = toYCoCg(tap);
      mean += shade;
      square += shade * shade;
      low = min(low, shade);
      high = max(high, shade);

      float depth = texelFetch(uDepth, at, 0).r;

      if (depth < closest) {
        closest = depth;
        closestCell = vec2(at);
      }
    }
  }

  vec3 current = sum / max(weight, 1e-4);

  if (uValid < 0.5) {
    outColor = vec4(expand(current), 1.0);
    return;
  }

  vec2 probe = vUv;
  vec4 previous = uReproject * vec4(vec3(probe, closest) * 2.0 - 1.0, 1.0);
  vec2 past = previous.xy / previous.w * 0.5 + 0.5;

  if (previous.w <= 0.0 || any(lessThan(past, vec2(0.0))) || any(greaterThan(past, vec2(1.0)))) {
    outColor = vec4(expand(current), 1.0);
    return;
  }

  mean /= 9.0;
  vec3 deviation = sqrt(max(square / 9.0 - mean * mean, vec3(0.0)));
  float motion = length((vUv - past) * uTargetSize);
  float calm = (1.0 - smoothstep(0.15, 2.5, motion)) * (1.0 - reactive);
  float width = mix(mix(1.25, 0.95, clamp(motion * 0.05, 0.0, 1.0)), 0.7, reactive) + calm * 1.1;
  vec3 slack = deviation * calm * 1.2;
  vec3 from = max(mean - deviation * width, low - slack);
  vec3 to = min(mean + deviation * width, high + slack);

  vec3 history = toYCoCg(squeeze(sampleHistory(past)));
  vec3 middle = (from + to) * 0.5;
  vec3 extent = max((to - from) * 0.5, vec3(1e-4));
  vec3 apart = history - middle;
  vec3 units = abs(apart / extent);
  float excess = max(units.x, max(units.y, units.z));
  if (excess > 1.0) history = middle + apart / excess;

  float blend = mix(0.055, 0.12, clamp(motion * 0.03, 0.0, 1.0));
  blend = mix(blend, 0.036, calm);
  blend = mix(blend, 0.34, reactive);
  blend = mix(blend, 0.02, uFreeze);
  vec3 result = mix(toRgb(history), current, blend);
  outColor = vec4(expand(clamp(result, vec3(0.0), vec3(0.996))), 1.0);
}
`;

export const MOTION = /* glsl */ `
uniform sampler2D uColor;
uniform sampler2D uDepth;
uniform mat4 uReproject;
uniform float uShutter;
uniform float uFrame;
uniform vec2 uResolution;

float dither(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}

void main() {
  float depth = textureLod(uDepth, vUv, 0.0).r;

  if (depth <= 0.0) {
    outColor = vec4(textureLod(uColor, vUv, 0.0).rgb, 1.0);
    return;
  }

  vec4 previous = uReproject * vec4(vec3(vUv, depth) * 2.0 - 1.0, 1.0);
  vec2 velocity = previous.w > 0.0 ? (vUv - (previous.xy / previous.w * 0.5 + 0.5)) * uShutter : vec2(0.0);
  float size = length(velocity);
  velocity *= min(1.0, 0.07 / max(size, 1e-5));

  if (size * uResolution.y < 0.9) {
    outColor = vec4(textureLod(uColor, vUv, 0.0).rgb, 1.0);
    return;
  }

  float jitter = (dither(gl_FragCoord.xy) - 0.5) * 0.7;
  vec3 sum = vec3(0.0);

  for (int i = 0; i < SAMPLES; i++) {
    float t = (float(i) + 0.5 + jitter) / float(SAMPLES) - 0.5;
    sum += textureLod(uColor, clamp(vUv + velocity * t, vec2(0.001), vec2(0.999)), 0.0).rgb;
  }

  outColor = vec4(sum / float(SAMPLES), 1.0);
}
`;

export const COVER = /* glsl */ `
uniform sampler2D uCockpit;
uniform sampler2D uSoft;
uniform vec2 uSpread;

float covered(vec2 offset) {
  return min(textureLod(uCockpit, vUv + offset * uSpread, 1.0).a, 1.0);
}

void main() {
  if (covered(vec2(0.0)) < 0.9985) discard;

  float least = min(min(covered(vec2(1.0, 0.0)), covered(vec2(-1.0, 0.0))), min(covered(vec2(0.0, 1.0)), covered(vec2(0.0, -1.0))));
  least = min(least, min(min(covered(vec2(0.7, 0.7)), covered(vec2(-0.7, 0.7))), min(covered(vec2(0.7, -0.7)), covered(vec2(-0.7, -0.7)))));
  least = min(least, min(min(covered(vec2(0.5, 0.0)), covered(vec2(-0.5, 0.0))), min(covered(vec2(0.0, 0.5)), covered(vec2(0.0, -0.5)))));
  if (least < 0.9985) discard;

  outColor = vec4(textureLod(uSoft, vUv, 4.0).rgb, 1.0);
  gl_FragDepth = 0.0;
}
`;

const EASE = /* glsl */ `
vec2 ease(sampler2D before, float target, float blend) {
  vec2 kept = textureLod(before, vec2(0.5), 0.0).rg;
  float next = mix(kept.r + kept.g, target, blend);
  float stored = unpackHalf2x16(packHalf2x16(vec2(next))).x;

  return vec2(stored, next - stored);
}
`;

export const ADAPT = /* glsl */ `
${EASE}
uniform sampler2D uSoft;
uniform sampler2D uBefore;
uniform float uBlend;

void main() {
  float sum = 0.0;

  for (int y = 0; y < 4; y++) {
    for (int x = 0; x < 6; x++) {
      vec2 spot = (vec2(float(x), float(y)) + 0.5) / vec2(6.0, 4.0);
      sum += log2(max(dot(textureLod(uSoft, spot, 5.0).rgb, vec3(0.2126, 0.7152, 0.0722)), 1e-4));
    }
  }

  outColor = vec4(ease(uBefore, sum / 24.0, uBlend), 0.0, 1.0);
}
`;

export const GLARE = /* glsl */ `
${EASE}
uniform sampler2D uSoft;
uniform sampler2D uCockpit;
uniform sampler2D uBefore;
uniform vec4 uSunSpot;
uniform float uBlend;
uniform float uSunlit;

void main() {
  float open = 0.0;
  float past = length(max(abs(uSunSpot.xy - 0.5) - 0.5, vec2(0.0)) * vec2(uSunSpot.w, 1.0));
  float unseen = (1.0 - smoothstep(0.0, 0.3, past)) * uSunlit;

  for (int i = 0; i < 24; i++) {
    float turn = float(i) * 2.39996;
    float reach = sqrt((float(i) + 0.5) / 24.0) * 0.013;
    vec2 spot = uSunSpot.xy + vec2(cos(turn) / uSunSpot.w, sin(turn)) * reach;
    vec2 frame = step(vec2(0.0), spot) * step(spot, vec2(1.0));
    float inside = frame.x * frame.y;
    float clear = step(1990.0, textureLod(uSoft, spot, 0.0).a);
    float covered = min(textureLod(uCockpit, spot, 1.0).a, 1.0);
    open += mix(unseen, clear * (1.0 - covered), inside);
  }

  outColor = vec4(ease(uBefore, open / 24.0 * uSunSpot.z, uBlend), 0.0, 1.0);
}
`;

const FLARE = /* glsl */ `
uniform sampler2D uGlare;
uniform vec4 uSunSpot;
uniform vec3 uSunColor;

float ghost(vec2 away, vec2 axis, float along, vec2 size) {
  float reach = max(length(axis), 1e-3);
  vec2 heading = axis / reach;
  vec2 from = away - axis * along;
  vec2 local = vec2(dot(from, heading), dot(from, vec2(-heading.y, heading.x)));
  float narrow = size.y * (1.0 - 0.45 * clamp(local.x / size.x, -1.0, 1.0));
  float gap = length(vec2(local.x / size.x, local.y / narrow));

  return smoothstep(1.0, 0.62, gap);
}

vec3 sunFlare(vec2 uv, float aspect) {
  if (uSunSpot.z < 0.5) return vec3(0.0);

  float open = textureLod(uGlare, vec2(0.5), 0.0).r;
  if (open < 0.002) return vec3(0.0);

  vec2 span = vec2(aspect, 1.0);
  vec2 away = (uv - uSunSpot.xy) * span;
  float range = length(away);
  float turn = atan(away.y, away.x);
  float spokes = pow(0.5 + 0.5 * sin(turn * 7.0 + 0.8), 18.0) * 0.6 + pow(0.5 + 0.5 * sin(turn * 5.0 + 2.1), 26.0) * 0.4;
  vec3 light = vec3(1.0, 0.86, 0.62) * (1.9 * exp(-range * range * 900.0) + 0.42 * exp(-range * 19.0));
  light += vec3(1.0, 0.45, 0.08) * (0.16 * exp(-range * 6.5) + 0.006 * exp(-range * 2.4));
  light += vec3(1.0, 0.6, 0.24) * spokes * 0.2 * exp(-range * 13.0);
  vec2 axis = (vec2(0.5) - uSunSpot.xy) * span;
  light += vec3(1.0, 0.6, 0.08) * 0.11 * ghost(away, axis, 0.34, vec2(0.036, 0.0125));
  light += vec3(1.0, 0.7, 0.16) * 0.05 * ghost(away, axis, 0.16, vec2(0.022, 0.008));
  light += vec3(0.7, 0.62, 0.2) * 0.014 * ghost(away, axis, 1.52, vec2(0.05, 0.03));

  return light * mix(open, open * open, 0.5) * dot(uSunColor, vec3(0.42));
}
`;

export const COMPOSITE = /* glsl */ `
uniform sampler2D uWorld;
uniform sampler2D uSoft;
uniform sampler2D uEffects;
uniform sampler2D uCockpit;
uniform sampler2D uLens;
uniform float uLensAmount;
uniform float uExposure;
uniform sampler2D uAdapted;
uniform float uTime;
uniform float uFade;
uniform float uGrain;
uniform float uSharpness;
uniform float uDaze;
uniform vec2 uEffectsJitter;
uniform vec2 uResolution;
${ShaderChunk.tonemapping_pars_fragment}
${LENS_COMPOSITE}
uniform vec3 uGrade;
uniform vec3 uGradeLow;
uniform vec3 uGradeMiddle;
uniform vec3 uGradeHigh;
${FLARE}
#ifdef JOLT
uniform vec4 uJolt;
uniform float uJoltClear;
uniform float uBleach;
uniform vec4 uVisor;
uniform float uTunnel;
uniform sampler2D uNoise;

vec3 joltScene(vec2 uv, float blur) {
  vec2 at = clamp(uv, vec2(0.002), vec2(0.998));
  vec4 near = textureLod(uCockpit, at, blur);
  near.a = min(near.a, 1.0);

  return textureLod(uSoft, at, blur * 0.75).rgb * (1.0 - near.a) + near.rgb;
}
${PANE_FAULTS}
#endif

#ifdef JOLT
vec3 insideVisor(vec3 color, vec2 uv, float aspect) {
  vec2 heart = (uv - vec2(0.5, 0.6)) * vec2(aspect * 0.6, 1.0);
  float away = length(heart);

  if (uVisor.x > 0.004) {
    vec2 metres = uv * vec2(aspect, 1.0);
    float patchy = textureLod(uNoise, metres * 0.21 + vec2(0.17, uVisor.y * 0.013), 1.0).r;
    float bowl = abs(uv.x - 0.5) * 2.0;
    float brim = uVisor.x * (0.3 + 0.5 * bowl * bowl) - 0.05;
    float under = brim - uv.y + (patchy - 0.5) * 0.09;
    float sheet = smoothstep(-0.07, 0.17, under) * smoothstep(0.0, 0.2, uVisor.x) * smoothstep(0.17, 0.36, away);

    if (sheet > 0.004) {
      vec4 near = textureLod(uCockpit, uv, 5.0);
      near.a = min(near.a, 1.0);
      vec3 dim = textureLod(uSoft, uv, 5.0).rgb * (1.0 - near.a) + near.rgb;
      vec3 around = textureLod(uSoft, vec2(mix(0.5, uv.x, 0.45), 0.5), 6.0).rgb;
      vec3 milk = dim * 0.8 + around * 0.34 + vec3(0.0056, 0.0072, 0.0066);
      color = mix(color, milk, sheet * 0.72);
    }
  }

  vec2 rim = pow(abs(uv - 0.5) * 2.0, vec2(1.7));

  return color * (1.0 - uVisor.z * smoothstep(0.6, 1.34, length(rim)));
}
#endif

float grain(vec2 p, float t) {
  return fract(sin(dot(p + fract(t) * 61.7, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
}

void main() {
  vec2 centered = vUv - 0.5;
  vec2 texel = 1.0 / uResolution;
  float aspect = uResolution.x / uResolution.y;
  float radius = length(centered * vec2(aspect, 1.0)) / length(vec2(aspect, 1.0) * 0.5);

  vec3 world = textureLod(uWorld, vUv, 0.0).rgb;
  vec3 north = textureLod(uWorld, vUv + vec2(0.0, texel.y), 0.0).rgb;
  vec3 south = textureLod(uWorld, vUv - vec2(0.0, texel.y), 0.0).rgb;
  vec3 east = textureLod(uWorld, vUv + vec2(texel.x, 0.0), 0.0).rgb;
  vec3 west = textureLod(uWorld, vUv - vec2(texel.x, 0.0), 0.0).rgb;
  vec3 low = min(world, min(min(north, south), min(east, west)));
  vec3 high = max(world, max(max(north, south), max(east, west)));
  vec3 sharpened = world + (world * 4.0 - north - south - east - west) * uSharpness * 0.95;
  world = clamp(sharpened, low * 0.88, high * 1.12);

  float softness = smoothstep(0.7, 1.15, radius) * 1.3 + uDaze * 2.4;
  world = mix(world, textureLod(uSoft, vUv, 0.8 + softness).rgb, clamp(softness * 0.5, 0.0, 0.92));

#ifdef JOLT
  if (uTunnel > 0.01) {
    vec2 outward = vUv - vec2(0.5, 0.6);
    float far = uTunnel * smoothstep(0.17, 0.64, length(outward * vec2(aspect * 0.6, 1.0)));

    if (far > 0.01) {
      vec3 rushing = vec3(0.0);
      float loose = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));

      for (int i = 0; i < 6; i++) {
        rushing += textureLod(uSoft, vUv - outward * (float(i) + loose - 2.5) * 0.034 * far, 0.6 + far).rgb;
      }

      world = mix(world, rushing / 6.0, min(far * 1.9, 0.94));
    }
  }
#endif

  vec4 effects = textureLod(uEffects, vUv + uEffectsJitter, 0.0);
  world = world * (1.0 - min(effects.a, 1.0)) + effects.rgb;

  vec4 cockpit = textureLod(uCockpit, vUv, uDaze * 2.0);
  vec3 color = world * (1.0 - min(cockpit.a, 1.0)) + cockpit.rgb;
#ifdef JOLT
  float joltFar = 0.0;

  if (uJolt.z + uJolt.w > 0.001) {
    vec2 heart = (vUv - vec2(0.5, 0.62)) * vec2(aspect * 0.6, 1.0);
    joltFar = smoothstep(mix(-0.32, 0.09, uJoltClear), mix(0.2, 0.6, uJoltClear), length(heart));
    float lost = clamp(uJolt.z * joltFar, 0.0, 1.0);

    if (lost > 0.004) {
      float blur = 0.4 + 2.3 * lost;
      vec2 apart = uJolt.xy * (0.35 + 0.65 * joltFar);
      float loose = grain(gl_FragCoord.xy, 0.37) * 0.3;
      vec3 first = joltScene(vUv + apart * (0.7 + loose), blur) + joltScene(vUv + apart * (1.0 + loose), blur) + joltScene(vUv + apart * (1.3 + loose), blur);
      vec3 second = joltScene(vUv - apart * (0.28 - loose), blur) + joltScene(vUv - apart * (0.55 - loose), blur);
      vec3 doubled = first * 0.19 + second * 0.215;
      color = mix(color, doubled, min(lost * 1.7, 0.86));
    }
  }
#endif
  color = applyLens(color, vUv, aspect);
#ifdef JOLT
  if (uPaneSpot.z > 0.004) color = faultedPane(color, vUv, aspect);
  if (uVisor.x + uVisor.z > 0.002) color = insideVisor(color, vUv, aspect);
#endif

  vec3 veil = textureLod(uSoft, vUv, 5.0).rgb;
  color = color * 0.965 + veil * 0.045 + sunFlare(vUv, aspect);

  color *= mix(1.0, 0.74, smoothstep(0.5, 1.12, radius));
#ifdef JOLT
  color *= 1.0 - uJolt.w * mix(0.7, 1.35, joltFar);
#endif
  float adaptation = clamp(exp2((uGrade.y - textureLod(uAdapted, vec2(0.5), 0.0).r) * 0.42), uGrade.z, 1.75);
#ifdef JOLT
  color *= 1.0 - 0.52 * uBleach - uVisor.w;
#endif
  color = AgXToneMapping(color * uExposure * adaptation);

  float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
#ifdef JOLT
  vec3 bleached = luma * vec3(0.87, 0.98, 1.1);
  bleached = mix(bleached, bleached * bleached * (3.0 - 2.0 * bleached), 0.55);
  color = mix(color, bleached, 0.8 * uBleach);
#endif
  color = mix(vec3(luma), color, uGrade.x);
  color = mix(color, color * color * (3.0 - 2.0 * color), 0.42);
  color = max(color, 0.0);

  float level = dot(color, vec3(0.2126, 0.7152, 0.0722));
  vec3 shade = mix(uGradeLow, uGradeMiddle, smoothstep(0.02, 0.2, level));
  color *= mix(shade, uGradeHigh, smoothstep(0.14, 0.42, level));

  color = mix(color, vec3(level) * vec3(1.08, 0.94, 0.9), uDaze * 0.5);
  vec3 encoded = mix(1.055 * pow(color, vec3(1.0 / 2.4)) - 0.055, color * 12.92, vec3(lessThanEqual(color, vec3(0.0031308))));
  encoded += grain(gl_FragCoord.xy, uTime) * mix(0.034, 0.016, luma) * uGrain;
  outColor = vec4(encoded * uFade, 1.0);
}
`;
