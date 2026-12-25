import { type DataArrayTexture, DoubleSide, GLSL3, ShaderMaterial } from 'three';
import { ATMOSPHERE_FUNCTIONS, ATMOSPHERE_PARS, atmosphere, SkyMaterial } from '../../render/atmosphere';
import { LAND_LIGHT, MEADOW, grid } from './landLight';

const VERTEX = /* glsl */ `
in float aEdge;
in vec4 aMix;
in vec4 aZone;
out vec3 vPlace;
out vec3 vNormal;
out float vEdge;
out vec4 vMix;
out vec4 vZone;
#ifdef GROWN
in vec4 aGrow;
out float vGrow;
#endif

void main() {
#ifdef GROWN
  vGrow = aGrow.x;
#endif
  vPlace = (modelMatrix * vec4(position, 1.0)).xyz;
  vNormal = normal;
  vEdge = aEdge;
  vMix = aMix;
  vZone = aZone;
  gl_Position = projectionMatrix * viewMatrix * vec4(vPlace, 1.0);
}
`;

const HEAD = /* glsl */ `
in vec3 vPlace;
in vec3 vNormal;
in float vEdge;
in vec4 vMix;
in vec4 vZone;
out vec4 outColor;
${ATMOSPHERE_PARS}
${ATMOSPHERE_FUNCTIONS}
${LAND_LIGHT}
${MEADOW}

vec3 woodColor(vec2 place, vec4 wide) {
  float stand = textureLod(uNoise, place * ${grid(0.0085)} + 0.41, 0.0).r;
  float tree = textureLod(uNoise, place * ${grid(0.063)} + 0.17, 0.0).g;
  vec3 fir = vec3(0.026, 0.036, 0.022);
  vec3 gold = mix(vec3(0.155, 0.095, 0.026), vec3(0.125, 0.052, 0.022), tree);
  vec3 green = vec3(0.06, 0.066, 0.024);
  vec3 leafy = mix(green, gold, smoothstep(0.38, 0.62, tree * 0.6 + wide.g * 0.4));

  return mix(fir, leafy, smoothstep(0.44, 0.56, stand + (tree - 0.5) * 0.3)) * mix(0.62, 1.15, tree);
}
`;

const NEAR = /* glsl */ `
#define GRASS_MEAN 0.36
precision highp sampler2DArray;
${HEAD}
uniform sampler2DArray uGroundColor;
uniform sampler2DArray uGroundDetail;
in float vGrow;

struct Ground {
  vec3 color;
  vec3 detail;
};

float onGrid(float f) {
  return floor(f * 1024.0 + 0.5) / 1024.0;
}

Ground groundLayer(float layer, vec2 place, float scale, float swap) {
  Ground a;
  vec2 uv = place * onGrid(scale);
  a.color = texture(uGroundColor, vec3(uv, layer), -0.4).rgb;
  a.detail = texture(uGroundDetail, vec3(uv, layer), -0.4).rgb;
#ifdef FINE
  float c = onGrid(scale * 0.638);
  float s = onGrid(scale * 0.499);
  vec2 turned = vec2(place.x * c - place.y * s, place.x * s + place.y * c) + 0.37;
  vec3 color = texture(uGroundColor, vec3(turned, layer), -0.4).rgb;
  vec3 detail = texture(uGroundDetail, vec3(turned, layer), -0.4).rgb;
  float t = smoothstep(0.35, 0.65, swap + (detail.b - a.detail.b) * 0.35);
  a.color = mix(a.color, color, t);
  a.detail = mix(a.detail, detail, t);
#endif

  return a;
}

void main() {
#ifdef CHASE
  gPlace = vPlace;
#endif
  vec3 toEye = cameraPosition - vPlace;
  float range = length(toEye);
  vec3 view = toEye / range;
  vec3 normal = normalize(vNormal);
  vec2 place = vPlace.xz;

  vec4 wide = textureLod(uNoise, place * ${grid(0.0215)}, 0.0);
  vec4 near = texture(uNoise, place * ${grid(0.17)});
  float patchy = wide.g * 0.6 + near.r * 0.4;

  float edge = vEdge;
  float strip = step(-0.5, edge);
  float gravel = strip * (1.0 - smoothstep(0.75, 1.5, edge + (near.g - 0.5) * 1.1 + (wide.r - 0.5) * 0.7));
  float verge = strip * (1.0 - smoothstep(1.5, 3.1, edge + (near.r - 0.5) * 2.0));
  float ditch = vZone.x;
  float forest = vMix.y;
  float open = vZone.y;
  float plough = vMix.x;
  float crop = vZone.z;
  float scree = smoothstep(0.42, 0.72, vZone.w * 0.85 + (patchy - 0.5) * 1.7) * step(0.02, vZone.w);
  float rock = smoothstep(0.35, 0.75, vMix.z + (patchy - 0.5) * 0.7) * (1.0 - scree * 0.7);
  float soil = max(plough, crop * 0.7);

  float w[6];
  w[0] = max(gravel * smoothstep(0.22, 0.52, patchy + 0.12), scree * 0.95);
  float worn = smoothstep(0.54, 0.72, near.b * 0.5 + near.r * 0.3 + wide.b * 0.2) * (1.0 - forest) * (1.0 - soil);
  w[1] = max(verge * 0.8, gravel * 0.72) + forest * 0.2 + scree * 0.35 + worn * 0.85;
  w[2] = (1.0 - verge) * (1.0 - forest * 0.9) * (1.0 - rock) * (1.0 - soil) * (1.0 - scree * 0.8);
  w[3] = ditch * 0.75 + smoothstep(0.66, 0.84, wide.r) * 0.55 * (1.0 - forest) + soil * 1.3;
  w[4] = rock * 1.4;
  w[5] = forest * (1.0 - verge) * 1.1;

  vec3 color = vec3(0.0);
  vec2 bump = vec2(0.0);
  float total = 0.0;
  float relief = 0.0;
  float swap = near.g;
  float scales[6] = float[6](0.44, 0.46, 0.55, 0.38, 0.19, 0.55);

  for (int i = 0; i < 6; i++) {
    if (w[i] < 0.12) continue;

    vec2 at = place;

    if (i == 4) {
      vec3 facing = abs(normal);
      at = facing.x > facing.z ? vec2(vPlace.z, vPlace.y) : vec2(vPlace.x, vPlace.y);
      at = mix(at, place, step(0.82, facing.y));
    }

    float scale = i == 0 && scree > gravel ? 0.2 : scales[i];
    Ground ground = groundLayer(float(i), at, scale, swap);
    float strength = max(w[i] - 0.45 + ground.detail.b * 0.62, 0.0) * w[i];
    strength *= strength;
    vec3 tone = ground.color;

    if (i == 0) tone *= mix(vec3(0.38, 0.37, 0.36) * mix(0.62, 1.12, near.b), vec3(0.3, 0.295, 0.28) * mix(0.7, 1.2, wide.g), scree);
    if (i == 1) tone = min(tone * vec3(1.08, 1.3, 1.62), vec3(0.2, 0.19, 0.17));
    if (i == 2) {
      float shape = dot(ground.color, vec3(0.4, 0.5, 0.1)) / GRASS_MEAN;
      float tussock = texture(uNoise, place * ${grid(0.31)} + wide.rg * 0.2).g * 0.6 + near.g * 0.4;
      tone = meadowColor(place, open, forest) * mix(0.1, 0.95, clamp(pow(shape, 2.4) * 0.74, 0.0, 1.7)) * mix(0.5, 1.3, smoothstep(0.28, 0.72, tussock));
      tone = mix(tone, meadowColor(place, open, forest) * mix(0.42, 0.92, tussock), smoothstep(14.0, 70.0, range) * smoothstep(0.05, 0.3, vGrow));
    }
    if (i == 3) tone *= mix(vec3(0.62, 0.68, 0.74), vec3(0.5, 0.47, 0.44), soil);
    if (i == 4) {
      float strata = textureLod(uNoise, vec2(vPlace.y * 0.21 + wide.r * 0.35, 0.5), 0.0).g;
      tone *= vec3(1.02, 1.1, 1.24) * mix(0.62, 1.3, strata);
    }
    if (i == 5) {
      float leaves = textureLod(uNoise, place * ${grid(0.047)} + 0.23, 0.0).g;
      tone *= mix(vec3(0.88, 1.02, 1.28), vec3(1.42, 1.06, 0.72), smoothstep(0.4, 0.66, leaves)) * mix(0.78, 1.24, patchy);
      float moss = smoothstep(0.56, 0.74, wide.b * 0.4 + near.r * 0.6);
      tone = mix(tone, vec3(0.05, 0.068, 0.018) * (0.5 + ground.detail.b), moss * 0.7);
    }

    color += tone * strength;
    bump += (ground.detail.rg * 2.0 - 1.0) * strength * (i == 2 ? 0.75 : 1.0);
    relief += ground.detail.b * strength;
    total += strength;
  }

  total = max(total, 1e-4);
  color /= total;
  bump /= total;
  relief /= total;

#ifdef FINE
  if (range < 9.0) {
    vec2 close = place * ${grid(2.31)};
    vec3 grit = texture(uGroundDetail, vec3(close, forest > 0.5 ? 5.0 : 1.0), -0.6).rgb;
    float seen = 1.0 - smoothstep(3.0, 9.0, range);
    bump += (grit.rg * 2.0 - 1.0) * seen * 0.6;
    relief = mix(relief, relief * 0.6 + grit.b * 0.4, seen);
    color *= mix(1.0, 0.62 + grit.b * 0.8, seen);
  }
#endif

  if (soil > 0.01) {
    float line = place.x * ${grid(0.41)} + place.y * ${grid(-0.92)};
    float seen = 1.0 - smoothstep(0.22, 0.6, fwidth(line));
    float furrow = sin(line * 6.2831853 + (near.r - 0.5) * 0.9) * seen;
    color *= mix(1.0, 0.72 + 0.38 * furrow, plough);
    color = mix(color, vec3(0.075, 0.108, 0.03) * mix(0.75, 1.2, near.g), crop * smoothstep(-0.55, 0.35, furrow + (near.b - 0.5) * 0.8 + (1.0 - seen) * 0.35) * 0.82);
    bump.x += furrow * plough * 0.35;
  }

  float crumble = strip * (1.0 - smoothstep(0.0, 0.14, edge + (near.b - 0.45) * 0.26));
  color = mix(color, vec3(0.05, 0.05, 0.047) * (0.6 + relief * 0.9), crumble * 0.9);

  float fade = 1.0 - smoothstep(24.0, 90.0, range);
  vec3 tangent = normalize(vec3(normal.y, -normal.x, 0.0));
  vec3 bitangent = cross(tangent, normal);
  vec3 lit = normalize(normal + (tangent * bump.x + bitangent * bump.y) * mix(0.18, 0.95, fade));

  float occlusion = vMix.w * mix(1.0, 0.55 + 0.45 * smoothstep(0.05, 0.6, relief), fade);
  float soak = clamp(uFilm * 1.1 + 0.12, 0.0, 1.0);
  color *= mix(1.0, 0.56, soak * (1.0 - 0.35 * rock));

  float hollow = ditch * 0.62 + gravel * 0.3 + (wide.b * 0.55 + near.r * 0.45 - 0.5) * 0.95 - relief * 0.34 * fade;
  float level = 0.72 - uFilm * 0.42;
  float pool = strip * smoothstep(level, level + 0.12, hollow) * smoothstep(0.55, 0.9, normal.y) * step(0.08, edge) * (1.0 - smoothstep(55.0, 130.0, range));
  float gloss = mix(0.18 + 0.3 * soak * (1.0 - relief * 0.6), 0.95, pool) * mix(1.0, 0.5, forest * (1.0 - pool));

  if (pool > 0.01) {
    vec2 ripple = textureLod(uNoise, place * ${grid(0.9)} + vec2(uTime * 0.31, -uTime * 0.27), 0.0).bg - textureLod(uNoise, place * ${grid(0.83)} - vec2(uTime * 0.22, uTime * 0.35), 0.0).bg;
    float live = 0.07 * uRain * exp(-range * 0.045);
    lit = normalize(mix(lit, vec3(ripple.x * live, 1.0, ripple.y * live), pool));
    color *= mix(1.0, 0.42, pool);
  }

  float sunlit = dapple(place, forest) * mix(0.75, 1.0, occlusion);
  vec3 result = color * landLight(lit, sunlit) * occlusion;

  float facing = max(dot(lit, view), 0.0);
  vec3 mirrored = reflect(-view, lit);
  mirrored.y = abs(mirrored.y) + 0.02;
  float fresnel = 0.022 + mix(0.32, 0.7, max(pool, fade * 0.6)) * pow(1.0 - facing, 5.0);
  result += stormSky(normalize(mirrored)) * fresnel * gloss * gloss * mix(occlusion, 1.0, pool * 0.6) * (1.0 - 0.6 * forest);
#ifdef CHASE
  if (range < 70.0) result += lampShine(lit, view, gloss, vPlace) * 0.3 * occlusion;
#endif

  outColor = vec4(applyStorm(result, vPlace), 1.0);
}
`;

const FAR = /* glsl */ `
${HEAD}

void main() {
#ifdef CHASE
  gPlace = vPlace;
#endif
  vec3 normal = normalize(vNormal);
  vec2 place = vPlace.xz;
  vec4 wide = textureLod(uNoise, place * ${grid(0.0215)}, 0.0);
  float forest = smoothstep(0.32, 0.62, vMix.y + (wide.g - 0.5) * 0.35);
  float rock = smoothstep(0.35, 0.75, vMix.z + (wide.r - 0.5) * 0.8);
  vec3 color = meadowColor(place, vZone.y, 0.0) * 0.82;
  float strata = textureLod(uNoise, vec2(vPlace.y * 0.09 + wide.r * 0.5, 0.5), 0.0).g;
  color = mix(color, vec3(0.13, 0.125, 0.11) * mix(0.6, 1.25, strata), rock * 0.85);
  color = mix(color, woodColor(place, wide), forest);

  vec2 e = vec2(0.02, 0.0);
  vec2 q = place * ${grid(0.045)};
  float bumpX = textureLod(uNoise, q + e.xy, 0.0).g - textureLod(uNoise, q - e.xy, 0.0).g;
  float bumpZ = textureLod(uNoise, q + e.yx, 0.0).g - textureLod(uNoise, q - e.yx, 0.0).g;
  normal = normalize(normal + vec3(bumpX, 0.0, bumpZ) * mix(0.35, 1.5, forest));

  color *= mix(1.0, 0.68, uFilm);
  vec3 result = color * landLight(normal, 1.0) * mix(1.0, 0.72, forest);

  outColor = vec4(applyStorm(result, vPlace), 1.0);
}
`;

export const createGroundMaterial = (color: DataArrayTexture, detail: DataArrayTexture): ShaderMaterial => {
  return new SkyMaterial({
    glslVersion: GLSL3,
    vertexShader: VERTEX,
    fragmentShader: NEAR,
    defines: { GROWN: 1, FINE: 1 },
    uniforms: { ...atmosphere, uGroundColor: { value: color }, uGroundDetail: { value: detail } },
  });
};

const WATER_VERTEX = /* glsl */ `
in vec4 aFlow;
out vec3 vPlace;
out vec4 vFlow;

void main() {
  vPlace = (modelMatrix * vec4(position, 1.0)).xyz;
  vFlow = aFlow;
  gl_Position = projectionMatrix * viewMatrix * vec4(vPlace, 1.0);
}
`;

const WATER_FRAGMENT = /* glsl */ `
in vec3 vPlace;
in vec4 vFlow;
out vec4 outColor;
${ATMOSPHERE_PARS}
${ATMOSPHERE_FUNCTIONS}
${LAND_LIGHT}

void main() {
#ifdef CHASE
  gPlace = vPlace;
#endif
  vec3 view = normalize(cameraPosition - vPlace);
  float along = vFlow.y;
  float across = vFlow.x;
  float broad = texture(uNoise, vec2(across * 0.09 + 0.3, along * 0.045 - uTime * 0.085)).g;
  float fine = texture(uNoise, vec2(across * 0.21 + broad * 0.06, along * 0.07 - uTime * 0.16)).b;
  float edge = 1.0 - smoothstep(0.42, 0.98, abs(across) + (texture(uNoise, vec2(across * 0.1, along * 0.13)).g - 0.5) * 0.7);
  float foam = smoothstep(0.46, 0.8, broad * 0.5 + fine * 0.5) * mix(0.12, 0.85, vFlow.z);
  vec3 normal = normalize(vec3((broad - 0.5) * 0.5, 1.0, (fine - 0.5) * 0.5));
  vec3 deep = vec3(0.022, 0.026, 0.02) * landLight(normal, 1.0);
  float fresnel = 0.03 + 0.6 * pow(1.0 - max(dot(normal, view), 0.0), 5.0);
  vec3 mirrored = reflect(-view, normal);
  mirrored.y = abs(mirrored.y);
  vec3 color = mix(deep, stormSky(mirrored), fresnel);
  color = mix(color, vec3(0.34, 0.37, 0.36) * landLight(normal, 0.45), foam * 0.8);
  float alpha = edge * vFlow.w * mix(0.55, 0.9, foam);
  outColor = vec4(applyStorm(color, vPlace), alpha);
}
`;

export const createWaterMaterial = (): ShaderMaterial => {
  return new SkyMaterial({ glslVersion: GLSL3, vertexShader: WATER_VERTEX, fragmentShader: WATER_FRAGMENT, transparent: true, depthWrite: false, side: DoubleSide, uniforms: { ...atmosphere } });
};

export const createFarMaterial = (): ShaderMaterial => {
  return new SkyMaterial({ glslVersion: GLSL3, vertexShader: VERTEX, fragmentShader: FAR, uniforms: { ...atmosphere } });
};
