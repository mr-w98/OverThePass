import { MICRO } from './RidgeField';
import { CENTER, FAR, NEAR } from './ridgePlan';
import { TRAIL_REACH } from './ridgeShape';

const f = (value: number): string => value.toFixed(10);

export const RIDGE_LAND = /* glsl */ `
uniform highp sampler2D uLand;
uniform highp sampler2D uFarLand;
uniform sampler2D uLandCover;
uniform sampler2D uTrail;
uniform vec2 uRidgeOrigin;

const vec2 NEAR_CORNER = vec2(${f(NEAR.west)}, ${f(NEAR.south)});
const vec2 NEAR_SIZE = vec2(${f(NEAR.columns)}, ${f(NEAR.rows)});
const vec2 NEAR_SPAN = vec2(${f((NEAR.columns - 1) * NEAR.cell)}, ${f((NEAR.rows - 1) * NEAR.cell)});

vec2 landSpot(vec2 place) {
  return vec2(place.x + uRidgeOrigin.x, ${f(CENTER)} - place.y - uRidgeOrigin.y);
}

vec2 landPlace(vec2 spot) {
  return vec2(spot.x - uRidgeOrigin.x, ${f(CENTER)} - spot.y - uRidgeOrigin.y);
}

bool nearLand(vec2 spot) {
  vec2 inner = spot - NEAR_CORNER;

  return inner.x >= 0.0 && inner.y >= 0.0 && inner.x <= NEAR_SPAN.x && inner.y <= NEAR_SPAN.y;
}

vec2 landUv(vec2 spot) {
  return ((spot - NEAR_CORNER) / ${f(NEAR.cell)} + 0.5) / NEAR_SIZE;
}

vec2 farUv(vec2 spot) {
  return ((spot - vec2(${f(FAR.west)}, ${f(FAR.south)})) / ${f(FAR.cell)} + 0.5) / ${f(FAR.size)};
}

float hermiteLand(highp sampler2D map, vec2 at) {
  ivec2 size = textureSize(map, 0);
  vec2 bounded = clamp(at, vec2(0.0), vec2(size) - 1.001);
  ivec2 cell = ivec2(bounded);
  vec2 t = bounded - vec2(cell);
  vec4 a = texelFetch(map, cell, 0);
  vec4 b = texelFetch(map, cell + ivec2(1, 0), 0);
  vec4 c = texelFetch(map, cell + ivec2(0, 1), 0);
  vec4 d = texelFetch(map, cell + ivec2(1, 1), 0);
  vec2 u = 1.0 - t;
  vec4 wx = vec4((1.0 + 2.0 * t.x) * u.x * u.x, t.x * t.x * (3.0 - 2.0 * t.x), t.x * u.x * u.x, -t.x * t.x * u.x);
  vec4 wy = vec4((1.0 + 2.0 * t.y) * u.y * u.y, t.y * t.y * (3.0 - 2.0 * t.y), t.y * u.y * u.y, -t.y * t.y * u.y);
  float lower = wx.x * a.r + wx.y * b.r + wx.z * a.g + wx.w * b.g;
  float upper = wx.x * c.r + wx.y * d.r + wx.z * c.g + wx.w * d.g;
  float lowerRise = wx.x * a.b + wx.y * b.b + wx.z * a.a + wx.w * b.a;
  float upperRise = wx.x * c.b + wx.y * d.b + wx.z * c.a + wx.w * d.a;

  return wy.x * lower + wy.y * upper + wy.z * lowerRise + wy.w * upperRise;
}

float rutSpread(vec4 trail, float spread) {
  float offset = (trail.x - 0.5) * ${f(TRAIL_REACH * 2)};
  float strength = (trail.y * 255.0 - 128.0) / 127.0;
  if (abs(offset) >= ${f(TRAIL_REACH * 0.96)} || abs(strength) <= 0.02) return 0.0;

  if (strength < 0.0) {
    float reach = offset / ((0.42 - strength * 0.62) * (0.72 + 0.56 * trail.w) * spread);

    return -strength * exp(-reach * reach);
  }

  float favour = (trail.z * 255.0 - 128.0) / 127.0;
  float across = (abs(offset) - 0.72) / ((0.16 + 0.2 * trail.w) * spread);

  return strength * (1.0 - max(0.0, offset < 0.0 ? favour : -favour)) * exp(-across * across);
}

float rutShare(vec4 trail) {
  return rutSpread(trail, 1.0);
}

float microLift(vec2 spot, float stone, float rut) {
  float broad = textureLod(uNoise, spot * ${f(MICRO.broad)}, 0.0).g - 0.5;
  float fine = textureLod(uNoise, spot * ${f(MICRO.fine)}, 0.0).g - 0.5;

  return (broad * ${f(MICRO.broadLift)} + fine * ${f(MICRO.fineLift)}) * (0.5 + 0.5 * stone) * (1.0 - 0.75 * rut) - rut * ${f(MICRO.rut)};
}

float sward(vec2 place, float growth, float rut) {
  float broad = textureLod(uNoise, place * 0.0136718750 + 0.31, 0.0).g;
  float local = textureLod(uNoise, place * 0.0468750000 + 0.83, 0.0).g;
  float tuft = textureLod(uNoise, place * 0.0859375000 + 0.4, 0.0).g * 0.5 + textureLod(uNoise, place * 0.2275390625 + 0.17, 0.0).g * 0.5;
  float edge = mix(0.6, 0.2, growth) - (broad - 0.5) * 0.5 - (local - 0.5) * 0.4;
  float clump = smoothstep(edge - 0.09, edge + 0.13, tuft);

  return clamp(growth * mix(0.03, 1.3, clump) * mix(0.72, 1.26, local) * (1.0 - clamp(rut * 1.35, 0.0, 0.97)), 0.0, 1.2);
}

float landHeight(vec2 spot, float detail) {
  float height;

  if (nearLand(spot)) {
    vec2 uv = landUv(spot);
    height = hermiteLand(uLand, (spot - NEAR_CORNER) / ${f(NEAR.cell)});
    if (detail > 0.0) height += microLift(spot, textureLod(uLandCover, uv, 0.0).g, rutShare(textureLod(uTrail, uv, 0.0))) * detail;
  } else {
    height = hermiteLand(uFarLand, (spot - vec2(${f(FAR.west)}, ${f(FAR.south)})) / ${f(FAR.cell)});
  }

  return height;
}
`;

export const NODE_CELLS = 16;

export const LAND_VERTEX = /* glsl */ `
in vec3 iNode;
out vec3 vPlace;
out vec2 vSpot;
uniform vec2 uEyeSpot;
uniform float uCells;
\${PARS}
${RIDGE_LAND}

void main() {
  float reach = iNode.z * 4.5;
  vec2 grid = position.xy;
  vec2 spot = iNode.xy + grid * iNode.z;
  float range = distance(spot, uEyeSpot);
  float morph = clamp((range / reach - 0.83) / 0.15, 0.0, 1.0);
  grid -= fract(grid * uCells * 0.5) * 2.0 / uCells * morph;
  spot = iNode.xy + grid * iNode.z;
  float height = landHeight(spot, 1.0 - smoothstep(36.0, 74.0, range));
  vSpot = spot;
  vec2 place = landPlace(spot);
  vPlace = vec3(place.x, height, place.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(vPlace, 1.0);
}
`;

export const LAND_FRAGMENT = /* glsl */ `
precision highp sampler2DArray;
in vec3 vPlace;
in vec2 vSpot;
out vec4 outColor;
uniform sampler2DArray uGroundColor;
uniform sampler2DArray uGroundDetail;
uniform sampler2D uRelief;
uniform sampler2D uFarRelief;
\${PARS}
\${FUNCTIONS}
\${LIGHT}
\${MEADOW}
\${COVER}
${RIDGE_LAND}

struct Ground {
  vec3 color;
  vec3 detail;
};

Ground groundLayer(float layer, vec2 place, float scale, float swap) {
  Ground a;
  float grid = floor(scale * 1024.0 + 0.5) / 1024.0;
  a.color = texture(uGroundColor, vec3(place * grid, layer), -0.4).rgb;
  a.detail = texture(uGroundDetail, vec3(place * grid, layer), -0.4).rgb;
#ifdef FINE
  float c = floor(scale * 0.638 * 1024.0 + 0.5) / 1024.0;
  float s = floor(scale * 0.499 * 1024.0 + 0.5) / 1024.0;
  vec2 turned = vec2(place.x * c - place.y * s, place.x * s + place.y * c) + 0.37;
  vec3 color = texture(uGroundColor, vec3(turned, layer), -0.4).rgb;
  vec3 detail = texture(uGroundDetail, vec3(turned, layer), -0.4).rgb;
  float t = smoothstep(0.35, 0.65, swap + (detail.b - a.detail.b) * 0.35);
  a.color = mix(a.color, color, t);
  a.detail = mix(a.detail, detail, t);
#endif

  return a;
}

vec2 askew(vec2 p, float along, float aside) {
  return vec2(p.x * along - p.y * aside, p.x * aside + p.y * along) / 1024.0;
}

float turfLift(vec2 p) {
  return texture(uNoise, p * 0.2539062500).g * 0.36 + texture(uNoise, p * 0.1826171875 + 0.37).b * 0.36 + texture(uNoise, p * 0.5429687500 + 0.11).b * 0.28;
}

float hash12(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);

  return fract((q.x + q.y) * q.z);
}

vec4 fieldTone(vec2 spot, float range) {
  vec2 winding = (textureLod(uNoise, spot * 0.00021, 0.0).rg - 0.5) * 190.0 + (textureLod(uNoise, spot * 0.0011 + 0.4, 0.0).gb - 0.5) * 14.0;
  vec2 lie = spot + winding;
  vec2 local = vec2(lie.x * 0.9131 + (lie.y - 2600.0) * 0.4078, -lie.x * 0.4078 + (lie.y - 2600.0) * 0.9131);
  vec2 parish = vec2(1340.0, 980.0);
  float belt = floor(local.y / parish.y);
  vec2 part = vec2(local.x / parish.x + hash12(vec2(belt, 9.1)), local.y / parish.y);
  vec2 district = floor(part);
  vec2 edge = min(fract(part), 1.0 - fract(part)) * parish;
  float turn = (hash12(district + 2.7) - 0.5) * 1.1;
  vec2 size = vec2(230.0, 150.0) * mix(vec2(0.62, 0.7), vec2(1.45, 1.5), vec2(hash12(district + 5.1), hash12(district + 8.9)));
  local = vec2(local.x * cos(turn) + local.y * sin(turn), -local.x * sin(turn) + local.y * cos(turn));
  float row = floor(local.y / size.y);
  float shifted = local.x + hash12(vec2(row, 3.7) + district) * 210.0;
  float column = floor(shifted / size.x);
  vec2 inner = vec2(shifted / size.x - column, local.y / size.y - row);
  float halved = step(hash12(vec2(column, row) + district * 3.1 + 1.9), 0.34);
  column += halved * floor(inner.x * 2.0) * 0.5;
  inner.x = mix(inner.x, fract(inner.x * 2.0), halved);
  float pick = hash12(vec2(column, row) + district * 1.7 + 7.3);
  vec3 tone = pick < 0.36 ? vec3(0.062, 0.098, 0.026) : pick < 0.5 ? vec3(0.168, 0.138, 0.074) : pick < 0.6 ? vec3(0.094, 0.073, 0.047) : pick < 0.86 ? vec3(0.096, 0.112, 0.036) : vec3(0.19, 0.162, 0.094);
  float line = 1.0 - smoothstep(0.012, 0.03 + range * 0.000004, min(min(inner.x, 1.0 - inner.x), min(inner.y, 1.0 - inner.y) * 0.65));
  float hedge = line * step(0.5, hash12(vec2(column * 2.0, row) + 13.3)) * smoothstep(0.44, 0.6, textureLod(uNoise, spot * 0.019, 0.0).g);
  float lane = 1.0 - smoothstep(3.0, 7.0 + range * 0.0016, min(edge.x, edge.y));
  tone = mix(tone * mix(1.0, 0.72, line), vec3(0.036, 0.042, 0.018), hedge * 0.75);

  return vec4(mix(tone, vec3(0.215, 0.178, 0.122), lane * 0.55), 1.0);
}

float glasshouses(vec2 spot) {
  vec2 local = spot - vec2(760.0, 4380.0);
  local = vec2(local.x * 0.9553 + local.y * 0.2955, -local.x * 0.2955 + local.y * 0.9553);
  if (abs(local.x) > 520.0 || abs(local.y) > 330.0) return 0.0;

  vec2 pitch = vec2(148.0, 66.0);
  vec2 cell = floor(local / pitch);
  vec2 inner = local - cell * pitch;
  vec2 soft = max(fwidth(local), vec2(0.5));
  vec2 start = clamp(inner / soft + 0.5, 0.0, 1.0) * clamp((vec2(126.0, 30.0) - inner) / soft + 0.5, 0.0, 1.0);

  return start.x * start.y * step(0.16, hash12(cell + 41.0));
}

void main() {
  gSunlit = 1.0;
  vec3 toEye = cameraPosition - vPlace;
  float range = length(toEye);
  vec3 view = toEye / range;
  vec2 place = vPlace.xz;
  vec2 spot = vSpot;
  bool close = nearLand(spot);
  vec2 uv = landUv(spot);
  vec2 wide2 = farUv(spot);
  vec4 cover = vec4(0.82, 0.02, 0.05, 0.58);
  vec4 relief = texture(uFarRelief, wide2);
  float lake = relief.b;
  float wood = relief.a;
  float rut = 0.0;
  float baked = 1.0;
  float hollow = 1.0;

  if (close) {
    vec4 inner = texture(uRelief, uv);
    cover = texture(uLandCover, uv);
    rut = rutShare(textureLod(uTrail, uv, 0.0)) * (1.0 - smoothstep(260.0, 900.0, range));
    relief.rg = inner.rg;
    hollow = inner.b;
    baked = inner.a;
    lake = 0.0;
  }

  vec2 lean = relief.rg * 2.0 - 1.0;
  vec3 normal = normalize(vec3(lean.x, sqrt(max(0.05, 1.0 - dot(lean, lean))), -lean.y));
  float upland = smoothstep(40.0, 110.0, vPlace.y);
  float slope = 1.0 - normal.y;
  float distant = smoothstep(130.0, 420.0, range);
  vec4 wide = mix(texture(uNoise, place * 0.0214843750), texture(uNoise, askew(place, 3.0, 2.0)) * 0.6 + texture(uNoise, askew(place, -7.0, 5.0) + 0.37) * 0.4, distant);
  vec4 near = mix(texture(uNoise, place * 0.1699218750), vec4(0.5), smoothstep(70.0, 240.0, range));
  float patchy = wide.g * 0.5 + near.r * 0.5;
  float growth = cover.r;
  float pressed = 0.0;
  float meadow = texture(uNoise, askew(place, 11.0, 6.0)).g * 0.36 + texture(uNoise, askew(place, -29.0, 19.0) + 0.3).g * 0.34 + texture(uNoise, askew(place, 67.0, 41.0) + 0.7).g * 0.3;
  float turf = growth * mix(0.35, 1.25, smoothstep(0.72 - growth * 0.5, 0.94 - growth * 0.5, meadow + 0.12));

  if (close && range < 160.0) turf = mix(sward(place, growth, rutSpread(textureLod(uTrail, uv, 0.0), 1.45)), turf, smoothstep(50.0, 160.0, range));

  if (close && range < 120.0) {
    float mark = -coverAt(place).b;
    if (mark > 0.0) pressed = clamp(1.0 - mark / (0.5 + 0.5 * cover.g), 0.0, 1.0) * (1.0 - smoothstep(70.0, 120.0, range));
  }

  float bald = 1.0 - smoothstep(mix(0.04, 0.1, smoothstep(40.0, 160.0, range)), mix(0.24, 0.46, smoothstep(40.0, 160.0, range)), turf);

  float scatter = texture(uNoise, place * 0.6113281250).g * 0.6 + near.g * 0.4;
  scatter = mix(scatter, texture(uNoise, askew(place, 23.0, 14.0)).g * 0.55 + texture(uNoise, askew(place, -9.0, 31.0) + 0.6).g * 0.45, smoothstep(60.0, 200.0, range));
  float loose = 0.2 * distant;
  float stone = smoothstep(0.42 - loose, 0.8 + loose, cover.g * 0.92 + (scatter - 0.5) * mix(1.25, 0.7, distant));
  float soil = clamp(max(max(rut * 1.15, smoothstep(0.32, 0.82, cover.b + mix((near.b - 0.5) * 0.6, (meadow - 0.5) * 1.1, smoothstep(40.0, 160.0, range)))), bald * mix(0.42, 0.94, cover.b)), 0.0, 1.0);
  float cliff = smoothstep(0.15, 0.31, slope + (patchy - 0.5) * 0.14);
  float tread = vPlace.y * 0.61 + wide.r * 2.9 + near.g * 0.4;
  float worn = fract(tread);
  worn = smoothstep(0.02, 0.16, worn) * smoothstep(0.46, 0.24, worn) * (1.0 - smoothstep(0.12, 0.4, fwidth(tread)));
  worn *= smoothstep(0.036, 0.085, slope) * (1.0 - cliff) * smoothstep(0.5, 0.64, meadow) * (close ? 1.0 : 0.0);
  soil = max(soil, worn * 0.34) * mix(1.0, 0.72, distant);
  float seam = texture(uNoise, vec2(vPlace.y * 0.0561 + wide.r * 0.22, 0.37)).g * 0.6 + texture(uNoise, vec2(vPlace.y * 0.1437 + near.r * 0.05, 0.81)).g * 0.4;
  float crumble = texture(uNoise, askew(place, 97.0, 58.0) + 0.2).g * 0.55 + texture(uNoise, askew(place, -43.0, 71.0) + 0.5).g * 0.45;
  cliff *= mix(1.0, smoothstep(0.62, 0.4, meadow * 0.45 + crumble * 0.55) * 0.75 + 0.12, smoothstep(30.0, 120.0, range));
  float w[4];
  w[0] = stone * 0.86;
  w[1] = soil * 1.05 + stone * 0.35;
  w[2] = max(0.0, 1.0 - soil * 0.95) * (1.0 - stone * 0.5) * (1.0 - cliff * 0.8);
  w[3] = cliff * 1.2;
  float layers[4] = float[4](7.0, 7.0, 6.0, 4.0);
  float scales[4] = float[4](0.72, 0.41, 0.52, 0.21);
  vec3 grassTone = meadowColor(place, cover.a, 0.0);
  vec2 toSun = normalize(uSunDirection.xz);
  float tufts = turfLift(place);
  float shelter = turfLift(place + toSun * 0.15);
  float rolling = texture(uNoise, place * 0.0419921875 + 0.21).g * 0.6 + near.r * 0.4;
  float moss = smoothstep(0.6, 0.34, tufts * 0.72 + rolling * 0.28);
  float straw = smoothstep(0.44, 0.68, tufts * 0.74 + rolling * 0.26);
  vec3 mossTone = mix(vec3(0.078, 0.076, 0.03), vec3(0.07, 0.09, 0.024), cover.a);
  vec3 strawTone = mix(vec3(0.262, 0.222, 0.138), vec3(0.18, 0.18, 0.07), cover.a);
  grassTone = mix(grassTone, mossTone, max(moss * mix(0.5, 0.36, smoothstep(12.0, 50.0, range)), smoothstep(0.34, 0.7, turf) * 0.34 * smoothstep(10.0, 60.0, range)));
  grassTone = mix(grassTone, strawTone, straw * 0.5);
  float damp = smoothstep(0.34, 0.78, cover.a) * smoothstep(24.0, 60.0, vPlace.y);
  grassTone = mix(grassTone, vec3(0.05, 0.046, 0.02), damp * 0.72) * mix(0.62, 1.0, hollow);
  vec3 color = vec3(0.0);
  vec2 bump = vec2(0.0);
  float relief2 = 0.0;
  float total = 0.0;
  float detailed = 1.0 - smoothstep(90.0, 260.0, range);
  vec3 means[4] = vec3[4](vec3(0.146, 0.132, 0.108), mix(mix(vec3(0.15, 0.121, 0.083), vec3(0.236, 0.198, 0.142), smoothstep(0.36, 0.64, wide.g)), vec3(0.345, 0.283, 0.204), clamp(rut * 1.3, 0.0, 1.0)), grassTone * 0.72, vec3(0.19, 0.17, 0.14));

  if (detailed > 0.0) {
    for (int i = 0; i < 4; i++) {
      if (w[i] < 0.08) continue;

      vec2 at = place;

      if (i == 3) {
        vec3 facing = abs(normal);
        at = facing.x > facing.z ? vec2(vPlace.z, vPlace.y) : vec2(vPlace.x, vPlace.y);
        at = mix(at, place, step(0.86, facing.y));
      }

      Ground ground = groundLayer(layers[i], at, scales[i], near.g);
      float strength = max(w[i] - 0.42 + ground.detail.b * 0.62, 0.0) * w[i];
      strength *= strength;
      vec3 tone = ground.color;
      float shape = dot(tone, vec3(0.4, 0.5, 0.1));

      vec3 tint = i == 2 ? tone * vec3(7.36, 9.48, 17.6) : tone * vec3(4.57, 6.8, 12.1);
      tint = mix(vec3(shape * (i == 2 ? 8.87 : 5.91)), tint, 0.55);

      if (i == 0) tone = means[0] * tint * mix(0.82, 1.14, wide.g);
      if (i == 1) tone = means[1] * tint * mix(0.84, 1.12, near.r);
      if (i == 2) tone = grassTone * clamp(tint, 0.05, 2.6) * mix(0.8, 1.12, smoothstep(0.28, 0.72, near.g * 0.5 + patchy * 0.5));
      if (i == 3) tone = means[3] * mix(0.5, 1.5, clamp(shape * 2.0, 0.0, 1.0)) * mix(0.7, 1.2, textureLod(uNoise, vec2(vPlace.y * 0.21 + wide.r * 0.35, 0.5), 0.0).g);

      color += tone * strength;
      bump += (ground.detail.rg * 2.0 - 1.0) * strength;
      relief2 += ground.detail.b * strength;
      total += strength;
    }

    total = max(total, 1e-4);
    color /= total;
    bump /= total;
    relief2 /= total;
  }

  if (detailed < 1.0) {
    vec3 far = means[2] * (w[2] + 0.02);
    far += means[0] * w[0] * mix(0.6, 1.3, crumble) + means[1] * w[1] * 0.8 * mix(0.62, 1.28, crumble) + means[3] * w[3] * mix(0.36, 1.12, smoothstep(0.28, 0.7, seam * 0.6 + crumble * 0.4));
    far /= w[0] + w[1] * 0.8 + w[2] + w[3] + 0.02;
    float brush = smoothstep(0.52, 0.7, texture(uNoise, askew(place, 17.0, 11.0) + 0.47).g * 0.58 + texture(uNoise, askew(place, -5.0, 8.0) + 0.2).g * 0.42);
    brush = max(brush * mix(0.3, 1.0, smoothstep(0.25, 0.7, cover.a)), smoothstep(0.46, 0.8, cover.a) * upland * smoothstep(0.34, 0.56, meadow) * 1.2) * (close ? 1.0 : 0.4) * w[2];
    far = mix(far, vec3(0.044, 0.038, 0.02), brush * 0.72);
    far *= mix(0.8, 1.16, patchy) * mix(0.6, 1.0, hollow);
    color = mix(far, color, detailed);
    relief2 = mix(0.5, relief2, detailed);
  }

  float smoothed = smoothstep(0.2, 0.7, pressed);
  relief2 = mix(relief2, 0.6, max(rut * 0.5, smoothed * 0.7));
  color = mix(color, mix(color * 0.5 + vec3(0.128, 0.108, 0.064) * (0.6 + 0.8 * tufts), color * 0.62, smoothstep(0.35, 0.75, soil)), smoothed * 0.86);

  float level = (1.0 - smoothstep(18.0, 60.0, vPlace.y)) * (1.0 - smoothstep(0.012, 0.05, slope));
  float farm = level * smoothstep(380.0, 1100.0, range) * (close ? smoothstep(2250.0, 2700.0, spot.y) : 1.0);
  if (farm > 0.01) color = mix(color, fieldTone(spot, range).rgb * mix(0.8, 1.15, wide.g), farm * 0.86);

  float heights = smoothstep(40.0, 260.0, vPlace.y) * (close ? 0.0 : 1.0);

  if (heights > 0.0) {
    vec2 q = place * 0.0009765625;
    vec2 e = vec2(0.015625, 0.0);
    float gx = texture(uNoise, q + e.xy).r - texture(uNoise, q - e.xy).r;
    float gz = texture(uNoise, q + e.yx).r - texture(uNoise, q - e.yx).r;
    vec2 fine = askew(place, 3.0, 2.0) + 0.31;
    gx += (texture(uNoise, fine + e.xy).g - texture(uNoise, fine - e.xy).g) * 0.45;
    gz += (texture(uNoise, fine + e.yx).g - texture(uNoise, fine - e.yx).g) * 0.45;
    normal = normalize(normal - vec3(gx, 0.0, gz) * 1.5 * heights);
    float brush = texture(uNoise, askew(place, 5.0, -3.0) + 0.2).g * 0.55 + texture(uNoise, askew(place, 2.0, 1.0) + 0.7).r * 0.45;
    vec3 mountain = mix(vec3(0.165, 0.132, 0.082), vec3(0.058, 0.064, 0.036), smoothstep(0.36, 0.62, wood * 0.62 + brush * 0.45 + (0.5 - relief.g) * 0.5));
    color = mix(color, mix(mountain, vec3(0.17, 0.155, 0.138), smoothstep(0.2, 0.42, slope) * 0.8), heights);
  }

  if (range < 46.0) {
    float seen = 1.0 - smoothstep(22.0, 46.0, range);
    float e = 0.16;
    float here = microLift(spot, cover.g, rut);
    float east = microLift(spot + vec2(e, 0.0), cover.g, rutShare(textureLod(uTrail, landUv(spot + vec2(e, 0.0)), 0.0)));
    float north = microLift(spot + vec2(0.0, e), cover.g, rutShare(textureLod(uTrail, landUv(spot + vec2(0.0, e)), 0.0)));
    normal = normalize(normal + vec3(here - east, 0.0, north - here) / e * seen);
  }

#ifdef FINE
  if (range < 9.0) {
    vec3 grit = texture(uGroundDetail, vec3(place * 2.3095703125, w[2] > max(w[0], w[1]) ? 6.0 : 0.0), -0.6).rgb;
    float seen = 1.0 - smoothstep(3.0, 9.0, range);
    bump += (grit.rg * 2.0 - 1.0) * seen * 0.55;
    color *= mix(1.0, 0.66 + grit.b * 0.72, seen);
  }
#endif

  float fade = 1.0 - smoothstep(24.0, 110.0, range);
  vec3 tangent = normalize(vec3(normal.y, -normal.x, 0.0));
  vec3 bitangent = cross(tangent, normal);
  vec3 lit = normalize(normal + (tangent * bump.x + bitangent * bump.y) * mix(0.1, 0.8, fade));
  float shade = baked;

  if (close && range < 190.0) shade = mix(shade, min(shade, 1.0) * propShade(vPlace + vec3(0.0, 0.03, 0.0)), 1.0 - smoothstep(150.0, 190.0, range));

  float blades = w[2] * clamp(growth * 1.5, 0.0, 1.0) * (1.0 - pressed * 0.6);
  float relit = smoothstep(-0.09, 0.1, tufts - shelter);
  float clumps = mix(texture(uNoise, place * 0.0117187500 + 0.63).b, 0.5, smoothstep(200.0, 700.0, range));
  float comb = mix(1.0, mix(0.34, 1.3, relit), (0.4 + 0.6 * blades) * (1.0 - smoothstep(9.0, 55.0, range) * 0.85));
  comb *= mix(1.0, mix(0.5, 1.36, smoothstep(0.22, 0.78, relief2)), blades * (1.0 - smoothstep(10.0, 40.0, range)));
  comb *= mix(1.0, 0.62 + 0.76 * smoothstep(0.3, 0.7, clumps), 0.5 * blades);
  comb *= mix(1.0, 0.82, blades * smoothstep(24.0, 130.0, range));
  comb = mix(comb, 1.24, smoothed * 0.85);
  float wave = texture(uNoise, (place - uFogDrift) * 0.0214843750).r * 0.7 + texture(uNoise, (place - uFogDrift * 0.75) * 0.0419921875 + 0.4).g * 0.3;
  comb *= 1.0 + (smoothstep(0.4, 0.62, wave) - 0.42) * blades * (0.45 + 0.5 * uGust) * (1.0 - smoothed) * (1.0 - smoothstep(110.0, 380.0, range));
  float occlusion = hollow * mix(1.0, 0.5 + 0.5 * smoothstep(0.05, 0.6, relief2), fade) * (1.0 - rut * 0.12);
  float direct = max(dot(lit, uSunDirection), 0.0);
  float flank = smoothstep(0.03, 0.16, slope) * (1.0 - smoothstep(0.05, 0.4, dot(normal, uSunDirection)));
  float upright = (0.16 + 0.5 * max(dot(normal, uSunDirection) + 0.16, 0.0) + 0.7 * pow(max(dot(view, uSunDirection), 0.0), 2.0)) * (1.0 - 0.6 * flank);
  float through = pow(max(dot(-view, uSunDirection), 0.0), 3.0);
  float grazing = pow(1.0 - max(dot(view, normal), 0.0), 2.0);
  vec3 sun = uSunColor * shade * comb;
  vec3 sheen = color * vec3(1.12, 1.0, 0.72) * (upright * 0.75 + through * grazing * 0.85) * blades;
  sheen += color * vec3(1.05, 1.0, 0.9) * (0.2 + 0.3 * through * grazing) * clamp(max(w[1], rut) + w[0] * 0.25, 0.0, 1.0) * mix(0.55, 1.0, rut) * (1.0 - blades);
  vec3 around = mix(uAmbientGround, uAmbientSky, normal.y * 0.5 + 0.5);
  vec3 result = color * around * occlusion + sun * (color * direct * (1.0 - blades * 0.45) + sheen) * mix(1.0, occlusion, 0.5);

  if (!close && range < 9000.0) {
    float panes = glasshouses(spot);
    result = mix(result, stormSky(normalize(vec3(-view.x, 0.24, -view.z))) * 0.82 + 0.1, panes * 0.92);
  }

  if (lake > 0.35) {
    float shore = smoothstep(0.35, 0.5, lake);
    vec2 ripple = textureLod(uNoise, place * 0.0136718750 + uTime * 0.004, 0.0).bg - 0.5;
    vec3 calm = normalize(vec3(ripple.x * 0.03, 1.0, ripple.y * 0.03));
    vec3 mirrored = reflect(-view, calm);
    mirrored.y = abs(mirrored.y) + 0.01;
    float fresnel = 0.03 + 0.9 * pow(1.0 - max(dot(calm, view), 0.0), 4.0);
    result = mix(result, mix(vec3(0.03, 0.04, 0.04), stormSky(normalize(mirrored)) * 1.05, fresnel), shore);
  }

  outColor = vec4(applyStorm(result, vPlace), 1.0);
}
`;

export const COVER_FRAGMENT = /* glsl */ `
in vec2 vUv2;
out vec4 outColor;
uniform highp vec4 uCoverFrame;
\${PARS}
${RIDGE_LAND}

void main() {
  vec2 place = uCoverFrame.xy + (vUv2 - 0.5) / uCoverFrame.z;
  vec2 spot = landSpot(place);
  float height = landHeight(spot, 1.0) - uCoverFrame.w;

  if (!nearLand(spot)) {
    outColor = vec4(height, 0.7, 0.0, 0.6);
    return;
  }

  vec2 uv = landUv(spot);
  vec4 cover = textureLod(uLandCover, uv, 0.0);
  float rut = rutSpread(textureLod(uTrail, uv, 0.0), 1.45);
  outColor = vec4(height, sward(place, cover.r, rut), -0.5 - 0.5 * cover.g, cover.a);
}
`;
