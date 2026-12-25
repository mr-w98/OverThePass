export const HASHES = /* glsl */ `
float hash21(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yzx + 33.33);

  return fract((q.x + q.y) * q.z);
}

vec2 hash22(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yzx + 33.33);

  return fract((q.xx + q.yz) * q.zy);
}
`;

export const RIPPLES = /* glsl */ `
vec2 rippleLayer(vec2 p, float cell, float rate, float seed, float intensity) {
  vec2 id = floor(p / cell);
  vec2 bend = vec2(0.0);

  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 at = id + vec2(float(x), float(y));
      float clock = uTime * rate + hash21(at + seed);
      float cycle = floor(clock);
      float age = fract(clock);
      if (hash21(at * 1.7 + cycle + seed) > intensity) continue;

      vec2 away = p - (at + hash22(at + cycle * 7.13 + seed * 3.1)) * cell;
      float range = length(away);
      float ring = (range - age * cell * 1.15) / (cell * 0.085);
      bend += away / max(range, 1e-4) * sin(ring * 2.6) * exp(-ring * ring * 0.55) * (1.0 - age) * (1.0 - age);
    }
  }

  return bend;
}
`;

export const TRACE = /* glsl */ `
uniform sampler2D uSoft;
uniform mat4 uSoftMatrix;
uniform mat4 uSoftView;
uniform float uSoftReady;
uniform float uFrame;

vec4 traceReflection(vec3 origin, vec3 ray, float blur) {
#if MARCH_STEPS > 0
  if (uSoftReady < 0.5) return vec4(0.0);

  float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy + 5.588238 * mod(uFrame, 32.0), vec2(0.06711056, 0.00583715))));
  vec2 size = vec2(textureSize(uSoft, 0));
  float before = 0.0;
  float travelled = 0.35 + length(origin - cameraPosition) * 0.05 + grain * mix(0.12, 0.4, blur);
  float stride = 0.5;

  for (int i = 0; i < MARCH_STEPS; i++) {
    vec3 p = origin + ray * travelled;
    vec4 clip = uSoftMatrix * vec4(p, 1.0);
    if (clip.w <= 0.0) break;

    vec2 uv = clip.xy / clip.w * 0.5 + 0.5;
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y > 1.0 || uv.y < 0.0) break;

    float scene = texelFetch(uSoft, ivec2(uv * size), 0).a;
    float behind = -(uSoftView * vec4(p, 1.0)).z - scene;

    if (behind > 0.03 + scene * 0.014 && behind < 0.6 + stride * 1.6) {
      float low = before;
      float high = travelled;

      for (int k = 0; k < 5; k++) {
        float middle = (low + high) * 0.5;
        vec3 q = origin + ray * middle;
        vec4 qc = uSoftMatrix * vec4(q, 1.0);
        float qs = texelFetch(uSoft, ivec2((qc.xy / qc.w * 0.5 + 0.5) * size), 0).a;

        if (-(uSoftView * vec4(q, 1.0)).z > qs) {
          high = middle;
        } else {
          low = middle;
        }
      }

      vec4 at = uSoftMatrix * vec4(origin + ray * high, 1.0);
      vec2 hit = at.xy / at.w * 0.5 + 0.5;
      float lod = blur * 4.6;
      vec2 reach = vec2(0.0, 0.006 + blur * 0.05);
      vec3 color = textureLod(uSoft, hit, lod).rgb * 0.4 + textureLod(uSoft, hit + reach, lod).rgb * 0.3 + textureLod(uSoft, hit - reach, lod).rgb * 0.3;
      vec2 border = smoothstep(vec2(0.0), vec2(0.07, 0.09), hit) * smoothstep(vec2(0.0), vec2(0.07, 0.09), 1.0 - hit);

      return vec4(color, border.x * border.y * (1.0 - smoothstep(0.35, 1.0, behind / (0.6 + stride * 1.6))));
    }

    before = travelled;
    stride *= 1.34;
    travelled += stride;
  }
#endif

  return vec4(0.0);
}
`;

export const TRACE_UNIFORMS = ['uSoft', 'uSoftMatrix', 'uSoftView', 'uSoftReady', 'uFrame'] as const;
