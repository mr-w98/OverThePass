import { ATMOSPHERE_FUNCTIONS, ATMOSPHERE_PARS } from '../../render/atmosphere';
import { HASHES, RIPPLES, TRACE } from './wetGlsl';

export const SIDE_VERTEX = /* glsl */ `
in vec4 aLane;
in vec4 aRim;
out vec3 vWorld;
out vec3 vSurface;
out vec4 vLane;
out vec4 vRim;

void main() {
  vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
  vSurface = normal;
  vLane = aLane;
  vRim = aRim;
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
`;

export const SIDE_FRAGMENT = /* glsl */ `
precision highp sampler2DArray;
in vec3 vWorld;
in vec3 vSurface;
in vec4 vLane;
in vec4 vRim;
out vec4 outColor;
uniform sampler2D uCracked;
uniform sampler2D uCrackedNormal;
uniform sampler2D uAggregate;
uniform sampler2D uAggregateNormal;
uniform sampler2DArray uGroundColor;
uniform sampler2DArray uGroundDetail;
uniform sampler2DArray uPropColor;
${ATMOSPHERE_PARS}
${ATMOSPHERE_FUNCTIONS}
${HASHES}
${RIPPLES}
${TRACE}

vec2 veins(vec2 uv, vec2 scale) {
  float reach = 0.16;
  float middle = textureLod(uNoise, uv, 0.0).r;
  float across = textureLod(uNoise, uv + vec2(reach, 0.0) * scale, 0.0).r - textureLod(uNoise, uv - vec2(reach, 0.0) * scale, 0.0).r;
  float along = textureLod(uNoise, uv + vec2(0.0, reach) * scale, 0.0).r - textureLod(uNoise, uv - vec2(0.0, reach) * scale, 0.0).r;
  float slope = length(vec2(across, along)) / (2.0 * reach);

  return vec2(abs(middle - 0.5) / max(slope, 0.01), slope);
}

void main() {
  float s = vLane.x;
  float away = vLane.y;
  float edge = vRim.x;
  float beyond = vRim.y;
  vec2 plane = vec2(away, s);
  vec2 foot = vec2(fwidth(s), fwidth(away));
  float range = length(vWorld - cameraPosition);
  vec3 view = (cameraPosition - vWorld) / range;
  vec3 up = normalize(vSurface);

  vec4 broad = textureLod(uNoise, plane * vec2(0.027, 0.0117) + 0.13, 0.0);
  vec4 middle = textureLod(uNoise, plane * vec2(0.093, 0.047) + 0.57, 0.0);
  vec4 streaks = texture(uNoise, vec2(away * 0.79, s * 0.017));
  vec4 fine = texture(uNoise, plane * 0.37);
  float wear = vLane.w + (middle.r - 0.5) * 0.55 + (broad.g - 0.5) * 0.5;
  float loose = smoothstep(1.22, 1.62, wear);
  float slab = smoothstep(0.42, 0.56, wear) * (1.0 - loose);
  float tarred = 1.0 - max(slab, loose);

  float ragged = (fine.g - 0.5) * 0.34 + (middle.b - 0.5) * 0.5 + (streaks.g - 0.5) * 0.12;
  float inside = edge + ragged * mix(0.62, 1.5, loose) - mix(0.04, 0.12, loose);
  if (inside < 0.0) discard;

  float fromTrack = abs(abs(away + (middle.g - 0.5) * 0.5) - 0.74);
  float rolled = exp(-fromTrack * fromTrack / 0.05);
  float crest = exp(-away * away / 0.12) * loose;

  vec2 uvA = plane * 0.34375 + 0.21;
  vec3 cracked = texture(uCracked, uvA).rgb;
  vec2 crackedNormal = texture(uCrackedNormal, uvA).rg * 2.0 - 1.0;
  vec2 uvC = plane * 0.74075;
  vec3 aggregate = texture(uAggregate, uvC).rgb;
  vec2 aggregateNormal = texture(uAggregateNormal, uvC).rg * 2.0 - 1.0;

  float grit = mix(cracked.r, aggregate.r, 0.5);
  float height = mix(cracked.g, aggregate.g, 0.5);
  vec2 micro = crackedNormal * 1.1 + aggregateNormal * 0.95;
  vec3 albedo = vec3(1.02, 0.98, 0.88) * mix(0.066, 0.112, broad.r * 0.5 + middle.g * 0.5) * mix(0.4, 1.6, grit);
  albedo += vec3(0.32, 0.29, 0.24) * smoothstep(0.7, 0.93, aggregate.r) * 0.42;
  albedo *= 1.0 - 0.34 * rolled * tarred;

  float near = 1.0 - smoothstep(16.0, 38.0, range);
  vec2 wander = (middle.rg - 0.5) * 0.9 + (fine.b - 0.5) * 0.12;
  vec2 line = veins((plane + wander) * vec2(0.067, 0.041), vec2(0.067, 0.041));
  float crackZone = smoothstep(0.34, 0.62, broad.g * 0.6 + vLane.w * 0.4 + 0.12) * near * (1.0 - loose);
  float crack = (1.0 - smoothstep(0.006, 0.016 + foot.y * 0.7, line.x)) * smoothstep(0.03, 0.075, line.y) * crackZone * min(1.0, 0.016 / max(foot.y, foot.x * 0.25));
  float grown = (1.0 - smoothstep(0.0, 0.11, line.x)) * smoothstep(0.03, 0.075, line.y) * crackZone * smoothstep(0.4, 0.62, fine.r * 0.6 + broad.b * 0.4);

  if (slab > 0.01) {
    vec2 bay = vec2(away + 0.9, s);
    vec3 poured = textureLod(uPropColor, vec3(bay * 0.31, 7.0), log2(max(max(foot.x, foot.y) * 0.31 * 1024.0, 1.0))).rgb;
    float scrape = smoothstep(0.5, 0.74, texture(uNoise, vec2(away * 0.97 + s * 0.013, s * 0.0053 + 0.4)).b * 0.6 + texture(uNoise, vec2(away * 2.3 + s * 0.021, s * 0.0091)).g * 0.4) * smoothstep(0.35, 0.6, broad.b);
    float gouge = smoothstep(0.6, 0.78, texture(uNoise, vec2(away * 1.7 - s * 0.019, s * 0.0047 + 0.71)).b) * smoothstep(0.4, 0.6, fine.r * 0.4 + middle.g * 0.6);
    vec3 cement = vec3(dot(poured, vec3(0.333))) * vec3(1.06, 1.0, 0.9) * mix(0.42, 0.74, broad.r * 0.5 + fine.g * 0.5);
    cement = mix(cement, cement * vec3(0.4, 0.38, 0.34), smoothstep(0.46, 0.7, middle.b * 0.6 + streaks.r * 0.4) * 0.75);
    cement = mix(cement, vec3(0.21, 0.2, 0.18), scrape * 0.5);
    cement *= 1.0 - gouge * 0.55;
    vec2 cell = vec2(abs(away + 0.05), abs(fract(s / 4.6) - 0.5) * 4.6);
    float joint = max(1.0 - smoothstep(0.014, 0.03 + foot.y, cell.x), 1.0 - smoothstep(0.016, 0.034 + foot.x, 2.3 - cell.y));
    joint *= min(1.0, 0.05 / max(foot.x, 0.001) + step(foot.x, 0.05));
    joint *= smoothstep(0.3, 0.5, fine.b * 0.5 + broad.g * 0.5);
    cement = mix(cement, vec3(0.034, 0.035, 0.024), joint * 0.7);
    float chip = smoothstep(0.62, 0.7, fine.g * 0.6 + broad.g * 0.4);
    cement = mix(cement, albedo * 1.5, chip * 0.7);
    albedo = mix(albedo, cement, slab);
    height = mix(height, 0.5 + (fine.g - 0.5) * 0.3 - gouge * 0.24 - joint * 0.4, slab);
    micro = mix(micro, aggregateNormal * 0.4 + vec2(gouge * 0.5, 0.0), slab);
    crack = max(crack * (1.0 - slab * 0.4), joint * slab * 0.8);
  }

  float stones = 0.0;

  if (loose > 0.01) {
    vec2 place = vWorld.xz;
    vec3 gravel = texture(uGroundColor, vec3(place * 0.4404296875, 0.0), -0.4).rgb * vec3(0.4, 0.385, 0.37) * mix(0.7, 1.1, fine.b);
    vec3 gravelDetail = texture(uGroundDetail, vec3(place * 0.4404296875, 0.0), -0.4).rgb;
    vec3 dirt = min(texture(uGroundColor, vec3(place * 0.4599609375, 1.0), -0.4).rgb * vec3(1.02, 1.16, 1.4), vec3(0.2, 0.18, 0.155));
    vec3 dirtDetail = texture(uGroundDetail, vec3(place * 0.4599609375, 1.0), -0.4).rgb;
    vec3 mud = texture(uGroundColor, vec3(place * 0.3798828125, 3.0), -0.4).rgb * vec3(0.6, 0.6, 0.6);
    vec3 mudDetail = texture(uGroundDetail, vec3(place * 0.3798828125, 3.0), -0.4).rgb;
    float bare = smoothstep(0.42, 0.6, middle.r * 0.5 + fine.r * 0.3 + rolled * 0.34 - gravelDetail.b * 0.14);
    float churned = rolled * smoothstep(0.3, 0.55, broad.g);
    vec3 ground = mix(gravel, dirt, bare);
    vec3 detail = mix(gravelDetail, dirtDetail, bare);
    ground = mix(ground, mud, churned * 0.85);
    detail = mix(detail, mudDetail, churned * 0.85);
    ground = mix(ground, vec3(0.062, 0.066, 0.026) * mix(0.6, 1.4, fine.g), crest * smoothstep(0.44, 0.6, fine.r * 0.5 + middle.b * 0.5) * 0.7);
    albedo = mix(albedo, ground, loose);
    height = mix(height, detail.b, loose);
    micro = mix(micro, (detail.rg * 2.0 - 1.0) * 1.7, loose);
    stones = loose * (1.0 - bare) * (1.0 - churned);
  }

  float spill = smoothstep(0.5, 0.72, middle.g * 0.45 + fine.r * 0.3 + streaks.b * 0.12 + (1.0 - smoothstep(0.0, 1.5, inside)) * 0.42) * (1.0 - loose) * (1.0 - rolled * 0.6);
  vec3 scatter = texture(uGroundColor, vec3(vWorld.xz * 0.4404296875, 0.0), -0.4).rgb * vec3(0.4, 0.385, 0.37);
  float grain = smoothstep(0.34, 0.62, texture(uGroundDetail, vec3(vWorld.xz * 0.4404296875, 0.0), -0.4).b + spill * 0.3);
  albedo = mix(albedo, scatter * 0.85, spill * grain * 0.85);
  albedo = mix(albedo, vec3(0.052, 0.058, 0.022) * mix(0.5, 1.5, fine.g), grown * 0.72);
  albedo = mix(albedo, vec3(0.012, 0.0115, 0.011), crack * 0.8);
  height = mix(height, 0.06, crack * 0.8);

  float wash = smoothstep(0.36, 0.64, streaks.g * 0.45 + middle.r * 0.55);
  albedo = mix(albedo, vec3(0.098, 0.076, 0.05) * mix(0.7, 1.2, grit), wash * mix(0.34, 0.12, loose));
  float rim = 1.0 - smoothstep(0.0, 0.42, inside + (middle.b - 0.5) * 0.25);
  albedo *= mix(1.0, 0.72, rim * (1.0 - loose));
  float seam = exp(-pow((beyond - 0.02 - (middle.b - 0.5) * 0.1) / 0.07, 2.0));
  albedo *= 1.0 - seam * 0.62;

  float hollow = broad.b * 0.44 + middle.r * 0.36 + fine.r * 0.2 + rolled * mix(0.05, 0.22, loose) - crest * 0.22 + crack * 0.12;
  float threshold = mix(0.78, 0.7, max(loose, slab * 0.6)) - 0.2 * uFilm;
  float pool = smoothstep(threshold, threshold + 0.1, hollow) * smoothstep(0.1, 0.6, inside);
  float runoff = texture(uNoise, vec2(away * 0.35 + uTime * 0.018, s * 0.11 - uTime * 0.06)).g - 0.5;
  float detailFade = 1.0 - smoothstep(9.0, 34.0, range);
  float relief = mix(0.5, height, 0.35 + 0.65 * detailFade);
  float sheet = uFilm * (0.24 + rolled * 0.3 * tarred + 0.1 * slab) + runoff * 0.2 * uRain * uFilm - loose * 0.22;
  float level = pool * 1.35 + sheet - relief * 0.62 + crack * 0.16 * uFilm;
  float flood = smoothstep(0.0, 0.3, level);
  float damp = clamp(uFilm * 1.35 + pool, 0.0, 1.0);
  vec3 surface = albedo * mix(1.0, 0.5, damp) * mix(1.0, 0.7, flood);

  vec3 ahead = vec3(-sin(vRim.z), 0.0, -cos(vRim.z));
  ahead = normalize(ahead - up * dot(ahead, up));
  vec3 left = normalize(cross(up, ahead));
  float microFade = exp(-range * 0.05);
  vec2 slope = micro * mix(1.15, 0.12, flood) * microFade;
  vec2 wavelets = texture(uNoise, vWorld.xz * 0.900390625 + uWind.xz * uTime * 0.035).gb + texture(uNoise, vWorld.xz * 1.7001953125 - uWind.xz * uTime * 0.05 + 0.4).bg - 1.0;
  slope += wavelets * pool * (0.016 + 0.004 * length(uWind)) * exp(-range * 0.03);

  if (range < 20.0) {
    float reach = 1.0 - smoothstep(9.0, 20.0, range);
    vec2 rings = rippleLayer(vWorld.xz, 0.2, 1.35, 1.0, uRain * 0.85) + rippleLayer(vWorld.xz + 3.7, 0.125, 1.9, 7.0, uRain * 0.7) * 0.6;
    slope += rings * reach * (0.05 + 0.24 * flood) * smoothstep(0.15, 0.7, flood);
  }

  vec3 normal = normalize(up + left * slope.x * 0.62 + ahead * slope.y * 0.62);
  float roughness = mix(mix(0.66, 0.38, damp), 0.05, flood);
  roughness = mix(roughness, mix(0.86, 0.6, damp), max(loose * (1.0 - pool), spill * grain * 0.6));
  roughness = clamp(roughness + (1.0 - microFade) * (1.0 - flood) * 0.08, 0.03, 1.0);
  float gloss = 1.0 - roughness;
  float base = mix(0.03, 0.022, flood);
  float fresnel = base + (max(gloss, base) - base) * pow(1.0 - max(dot(normal, view), 0.02), 5.0);
  float strength = fresnel * mix(0.35 + 0.65 * damp, 1.0, flood) * (1.0 - 0.4 * (1.0 - flood) * (1.0 - rolled * tarred)) * (1.0 - 0.55 * stones * (1.0 - pool));

  vec3 bounce = reflect(-view, normal);
  bounce.y = max(bounce.y, 0.012);
  bounce = normalize(bounce);
  vec3 open = mix(stormHaze(bounce), stormSky(bounce), smoothstep(0.03, 0.3, bounce.y));
  open *= mix(1.0, 0.52, uCanopy * smoothstep(0.75, 0.12, bounce.y));

  if (strength > 0.03) {
    vec4 traced = traceReflection(vWorld + up * (0.03 + range * 0.0035), bounce, clamp(roughness, 0.04, 0.8));
    open = mix(open, traced.rgb, traced.a);
  }

  vec3 ambient = uAmbientSky * (1.0 + 0.9 * dot(normal.xz - up.xz, uSunDirection.xz)) + uSunColor * max(dot(normal, uSunDirection), 0.0) * 0.32;
  ambient *= 1.0 - 0.42 * uCanopy;
  vec3 color = surface * ambient * mix(1.0, 0.55 + 0.45 * height, 0.6 * detailFade);
  color = color * (1.0 - strength) + open * strength;
#ifdef CHASE
  color += surface * lampLight(normal, vWorld) * (1.0 - 0.3 * flood);
  color += lampShine(normal, view, gloss, vWorld) * (0.16 + strength * 1.5) * (1.0 - 0.6 * loose * (1.0 - pool));
#endif

  outColor = vec4(applyStorm(color, vWorld), 1.0);
}
`;
