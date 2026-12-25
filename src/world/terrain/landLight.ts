export const grid = (frequency: number): string => (Math.round(frequency * 1024) / 1024).toFixed(10);

export const SUN_EDGE = 0.045;

export const SUN_PATH = /* glsl */ `
uniform highp sampler2D uCeiling;
uniform vec4 uCeilingFrame;
uniform highp sampler2DShadow uSunMap;
uniform mat4 uSunMatrix;
uniform vec2 uSunFocus;
uniform float uSunReady;

float hillGap(vec3 p) {
  vec2 spot = vec2(p.x, -p.z) * uCeilingFrame.z + uCeilingFrame.xy;
  ivec2 size = textureSize(uCeiling, 0);
  float known = step(0.0, min(spot.x, spot.y)) * step(max(spot.x - float(size.x - 1), spot.y - float(size.y - 1)), 0.0);
  spot = clamp(spot, vec2(0.0), vec2(size) - 1.001);
  ivec2 at = ivec2(spot);
  vec2 part = spot - vec2(at);
  float a = texelFetch(uCeiling, at, 0).r;
  float b = texelFetch(uCeiling, at + ivec2(1, 0), 0).r;
  float c = texelFetch(uCeiling, at + ivec2(0, 1), 0).r;
  float d = texelFetch(uCeiling, at + ivec2(1, 1), 0).r;

  return mix(9.0, p.y - mix(mix(a, b, part.x), mix(c, d, part.x), part.y), known);
}

float hillShade(vec3 p) {
  return smoothstep(-0.9, 1.5, hillGap(p));
}

float standShade(vec3 p) {
  float open = 1.0;

  if (uSunReady > 0.5) {
    vec3 q = (uSunMatrix * vec4(p, 1.0)).xyz;
    vec2 rim = ${(0.5 - SUN_EDGE).toFixed(3)} - abs(q.xy - uSunFocus);
    float inside = smoothstep(0.0, 0.07, min(rim.x, rim.y));

    if (inside > 0.0) {
      float texel = 1.0 / float(textureSize(uSunMap, 0).x);
      float lit = 0.0;
      q.z = min(q.z, 0.9999);
      lit += textureLod(uSunMap, vec3(q.xy + vec2(-0.7, -0.4) * texel, q.z), 0.0);
      lit += textureLod(uSunMap, vec3(q.xy + vec2(0.6, -0.6) * texel, q.z), 0.0);
      lit += textureLod(uSunMap, vec3(q.xy + vec2(-0.5, 0.7) * texel, q.z), 0.0);
      lit += textureLod(uSunMap, vec3(q.xy + vec2(0.7, 0.5) * texel, q.z), 0.0);
      open = mix(1.0, lit * 0.25, inside);
    }
  }

  return open;
}
`;

export const SUN_REACH = /* glsl */ `
${SUN_PATH}
uniform highp sampler2DShadow uBikeMap;
uniform mat4 uBikeMatrix;
uniform float uBikeReady;
float gSunlit = 1.0;

float ridgeReach(vec3 p) {
  float open = 1.0;
  if (uDusk > 0.5) open = hillShade(p);

  return open;
}

float propShade(vec3 p) {
  float open = standShade(p);

  if (uBikeReady > 0.5) {
    vec3 q = (uBikeMatrix * vec4(p, 1.0)).xyz;

    if (q.x > 0.002 && q.y > 0.002 && q.x < 0.998 && q.y < 0.998 && q.z > 0.0) {
      float soft = 0.0008 + max(q.z - 0.55, 0.0) * 0.0016;
      float lit = textureLod(uBikeMap, vec3(q.xy + vec2(-soft, -soft * 0.6), min(q.z, 0.9995)), 0.0);
      lit += textureLod(uBikeMap, vec3(q.xy + vec2(soft * 0.8, -soft), min(q.z, 0.9995)), 0.0);
      lit += textureLod(uBikeMap, vec3(q.xy + vec2(-soft * 0.4, soft), min(q.z, 0.9995)), 0.0);
      open = min(open, lit / 3.0);
    }
  }

  return open;
}

float sunReach(vec3 p) {
  float open = 1.0;

  if (uDusk > 0.5) {
    open = hillShade(p);
    if (open > 0.01) open *= propShade(p);
  }

  return open;
}
`;

export const LAND_LIGHT = /* glsl */ `
${SUN_REACH}

vec3 landLight(vec3 n, float sunlit) {
  vec3 around = mix(uAmbientGround, uAmbientSky, 0.6);
  vec3 light = n.y > 0.0 ? mix(around, uAmbientSky, n.y) : mix(around, uAmbientGround, sqrt(-n.y));

#ifdef CHASE
  light += lampLight(n, gPlace);
#endif

  return light + uSunColor * max(dot(n, uSunDirection), 0.0) * sunlit * gSunlit;
}

vec3 leafGlow(vec3 n, vec3 view, float sunlit) {
  float behind = max(dot(-n, uSunDirection), 0.0);
  float toward = pow(max(dot(-view, uSunDirection), 0.0), 4.0);
  toward += uDusk * 0.5 * pow(max(dot(view, uSunDirection), 0.0), 2.0);
#ifdef CHASE
  float through = headBeam(gPlace) * 0.3 * max(dot(-n, normalize(uFront.xyz - gPlace)), 0.0);

  return HEAD_TINT * through + uSunColor * (behind * 0.55 + toward * 0.75) * sunlit * gSunlit + mix(uAmbientGround, uAmbientSky, 0.5) * 0.45;
#endif

  return uSunColor * (behind * 0.55 + toward * 0.75) * sunlit * gSunlit + mix(uAmbientGround, uAmbientSky, 0.5) * 0.45;
}

float dapple(vec2 place, float cover) {
  float light = textureLod(uNoise, place * ${grid(0.11)}, 0.0).g * 0.6 + textureLod(uNoise, place * ${grid(0.037)} + 0.3, 0.0).r * 0.4;

  return mix(1.0, smoothstep(0.42, 0.68, light) * 0.62 + 0.06, cover);
}
`;

export const MEADOW = /* glsl */ `
vec3 duskMeadow(vec2 place, float green) {
  float broad = textureLod(uNoise, place * ${grid(0.0061)} + 0.13, 0.0).r;
  float local = textureLod(uNoise, place * ${grid(0.042)} + 0.57, 0.0).g;
  float region = textureLod(uNoise, place * ${grid(0.00195)} + 0.71, 0.0).r;
  float dry = smoothstep(0.3, 0.7, broad * 0.55 + local * 0.45);
  vec3 hay = mix(vec3(0.265, 0.198, 0.092), vec3(0.232, 0.162, 0.078), region);
  vec3 grey = vec3(0.158, 0.132, 0.086);
  vec3 olive = vec3(0.128, 0.122, 0.05);
  vec3 fresh = mix(vec3(0.098, 0.128, 0.036), vec3(0.15, 0.15, 0.052), dry);
  vec3 high = mix(mix(grey, hay, dry), olive, smoothstep(0.52, 0.76, 1.0 - region * 0.5 - local * 0.5) * 0.62);

  return mix(high, fresh, smoothstep(0.2, 0.75, green));
}

vec3 wetMeadow(vec2 place, float open, float shade) {
  float broad = textureLod(uNoise, place * ${grid(0.0061)} + 0.13, 0.0).r;
  float local = textureLod(uNoise, place * ${grid(0.031)} + 0.57, 0.0).g;
  float region = textureLod(uNoise, place * ${grid(0.00195)} + 0.71, 0.0).r;
  float dry = smoothstep(0.24, 0.72, broad * 0.6 + local * 0.4);
  vec3 straw = mix(vec3(0.208, 0.166, 0.09), vec3(0.2, 0.138, 0.07), region);
  vec3 green = mix(vec3(0.082, 0.098, 0.036), vec3(0.105, 0.108, 0.043), region);
  vec3 heath = mix(vec3(0.08, 0.082, 0.042), vec3(0.178, 0.126, 0.066), dry);
  vec3 rust = vec3(0.17, 0.078, 0.036);
  heath = mix(heath, rust, smoothstep(0.58, 0.78, local) * smoothstep(0.4, 0.7, region) * 0.7);
  vec3 color = mix(green, straw, dry);
  color = mix(color, heath, open);

  return mix(color, vec3(0.056, 0.062, 0.028), shade * 0.72);
}

vec3 meadowColor(vec2 place, float open, float shade) {
  vec3 color;

  if (uDusk > 0.5) {
    color = duskMeadow(place, open);
  } else {
    color = wetMeadow(place, open, shade);
  }

  return color;
}
`;

export const VEIL = /* glsl */ `
vec4 stormVeil(vec3 place) {
  vec3 ray = place - cameraPosition;
  float range = length(ray);
  ray /= max(range, 1e-4);

  return vec4(stormHaze(ray), exp(-stormExtinction(cameraPosition, ray, range)));
}
`;
