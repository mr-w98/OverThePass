export const ROAD_VERTEX = /* glsl */ `
in vec4 road;
out vec3 vWorld;
out vec3 vSurface;
out vec4 vRoad;

void main() {
  vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
  vSurface = normal;
  vRoad = road;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const ROAD_FRAGMENT = /* glsl */ `
precision highp sampler2DArray;

in vec3 vWorld;
in vec3 vSurface;
in vec4 vRoad;
out vec4 outColor;

__ATMOSPHERE__

#ifdef CHASE
#define NIGHT_PAINT 0.5
#endif

uniform sampler2D uCracked;
uniform sampler2D uCrackedNormal;
uniform sampler2D uAggregate;
uniform sampler2D uAggregateNormal;
uniform sampler2DArray uRoadMap;
uniform sampler2D uSeams;
uniform sampler2D uSoft;
uniform mat4 uSoftMatrix;
uniform mat4 uSoftView;
uniform float uSoftReady;
uniform vec4 uBike;
uniform vec3 uBikeAxis;
uniform vec4 uLamps[LAMP_COUNT];
uniform vec3 uLampColor;
uniform vec4 uBay;
uniform vec4 uBeam;
uniform vec3 uBeamAxis;
uniform float uFrame;
uniform sampler2D uLettering;
uniform vec4 uLetters;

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

vec4 roadMapAt(float s, float d) {
  float layer = floor(s / MAP_SPAN);
  float u = (s - layer * MAP_SPAN + MAP_MARGIN) / (MAP_WIDTH * MAP_TEXEL);

  return texture(uRoadMap, vec3(u, (d / MAP_HALF + 1.0) * 0.5 * MAP_CROSS / MAP_HEIGHT, mod(layer, MAP_LAYERS)));
}

vec4 roadRowAt(float s, float row) {
  float layer = floor(s / MAP_SPAN);
  float u = (s - layer * MAP_SPAN + MAP_MARGIN) / (MAP_WIDTH * MAP_TEXEL);

  return textureLod(uRoadMap, vec3(u, (MAP_CROSS + row + 0.5) / MAP_HEIGHT, mod(layer, MAP_LAYERS)), 0.0);
}

vec4 seamAt(float s, int page) {
  float index = floor(s * 4.0 + 0.5);
  float slot = mod(index, 16000.0);
  vec4 seam = texelFetch(uSeams, ivec2(int(mod(slot, 4000.0)), int(slot / 4000.0) + page), 0);
  seam.x += s - index * 0.25;

  return seam;
}

vec2 veinDistance(vec2 uv, vec2 scale) {
  float reach = 0.16;
  float middle = textureLod(uNoise, uv, 0.0).r;
  float across = textureLod(uNoise, uv + vec2(reach, 0.0) * scale, 0.0).r - textureLod(uNoise, uv - vec2(reach, 0.0) * scale, 0.0).r;
  float along = textureLod(uNoise, uv + vec2(0.0, reach) * scale, 0.0).r - textureLod(uNoise, uv - vec2(0.0, reach) * scale, 0.0).r;
  float slope = length(vec2(across, along)) / (2.0 * reach);

  return vec2(abs(middle - 0.5) / max(slope, 0.01), slope);
}

vec2 rippleLayer(vec2 p, float cell, float rate, float seed, float intensity) {
  vec2 id = floor(p / cell);
  vec2 bend = vec2(0.0);

  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 at = id + vec2(float(x), float(y));
      float phase = hash21(at + seed);
      float clock = uTime * rate + phase;
      float cycle = floor(clock);
      float age = fract(clock);
      vec2 jitter = hash22(at + cycle * 7.13 + seed * 3.1);

      if (hash21(at * 1.7 + cycle + seed) > intensity) continue;

      vec2 away = p - (at + jitter) * cell;
      float range = length(away);
      float front = age * cell * 1.15;
      float ring = (range - front) / (cell * 0.085);
      float wave = sin(ring * 2.6) * exp(-ring * ring * 0.55) * (1.0 - age) * (1.0 - age);
      bend += away / max(range, 1e-4) * wave;
    }
  }

  return bend;
}

vec4 traceReflection(vec3 origin, vec3 ray, float blur, float jitter) {
#if MARCH_STEPS > 0
  if (uSoftReady < 0.5) return vec4(0.0);

  vec2 texSize = vec2(textureSize(uSoft, 0));
  float previousStep = 0.0;
  float travelled = 0.35 + length(origin - cameraPosition) * 0.05 + jitter * 0.4;
  float growth = 1.34;
  float stride = 0.5;

  for (int i = 0; i < MARCH_STEPS; i++) {
    vec3 p = origin + ray * travelled;
    vec4 clip = uSoftMatrix * vec4(p, 1.0);

    if (clip.w <= 0.0) break;

    vec2 uv = clip.xy / clip.w * 0.5 + 0.5;

    if (uv.x < 0.0 || uv.x > 1.0 || uv.y > 1.0 || uv.y < 0.0) break;

    float scene = texelFetch(uSoft, ivec2(uv * texSize), 0).a;
    float depth = -(uSoftView * vec4(p, 1.0)).z;
    float behind = depth - scene;

    if (behind > 0.03 + scene * 0.014 && behind < 0.6 + stride * 1.6) {
      float low = previousStep;
      float high = travelled;

      for (int k = 0; k < 5; k++) {
        float middle = (low + high) * 0.5;
        vec3 q = origin + ray * middle;
        vec4 qc = uSoftMatrix * vec4(q, 1.0);
        vec2 quv = qc.xy / qc.w * 0.5 + 0.5;
        float qs = texelFetch(uSoft, ivec2(quv * texSize), 0).a;
        float qd = -(uSoftView * vec4(q, 1.0)).z;

        if (qd > qs) {
          high = middle;
        } else {
          low = middle;
        }
      }

      vec4 hitClip = uSoftMatrix * vec4(origin + ray * high, 1.0);
      vec2 hit = hitClip.xy / hitClip.w * 0.5 + 0.5;
      float lod = blur * 4.6;
      float reachUp = (0.006 + blur * 0.05);
      vec3 color = textureLod(uSoft, hit, lod).rgb * 0.4;
      color += textureLod(uSoft, hit + vec2(0.0, reachUp), lod).rgb * 0.3;
      color += textureLod(uSoft, hit - vec2(0.0, reachUp), lod).rgb * 0.3;
      vec2 border = smoothstep(vec2(0.0), vec2(0.07, 0.09), hit) * smoothstep(vec2(0.0), vec2(0.07, 0.09), 1.0 - hit);

      float firm = 1.0 - smoothstep(0.35, 1.0, behind / (0.6 + stride * 1.6));

      return vec4(color, border.x * border.y * firm);
    }

    previousStep = travelled;
    stride *= growth;
    travelled += stride;
  }

#endif

  return vec4(0.0);
}

float lineCoverage(float d, float center, float halfWidth, float footprint) {
  float f = max(footprint, 0.004);

  return clamp((halfWidth + f * 0.5 - abs(d - center)) / f, 0.0, 1.0) * min(1.0, 2.0 * halfWidth / f + 0.25);
}

struct Film {
  float cover;
  float inside;
  vec2 inward;
  float lettered;
};

void lay(inout Film film, float cover, float inside, vec2 inward) {
  film.cover = max(film.cover, cover);

  if (inside > film.inside) {
    film.inside = inside;
    film.inward = inward;
  }
}

void layLine(inout Film film, float across, float halfWidth, float footprint, float shown, vec2 axis) {
  float cover = lineCoverage(across, 0.0, halfWidth, footprint) * shown;
  lay(film, cover, shown > 0.5 ? halfWidth - abs(across) : -1.0, axis * -sign(across));
}

void layLetters(inout Film film, float s, float d, vec2 foot) {
  vec2 uv = vec2((uLetters.z - d) * uLetters.w, (s - uLetters.x) * uLetters.y);
  vec2 across = dFdx(uv);
  vec2 along = dFdy(uv);

  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return;

  vec2 field = textureGrad(uLettering, uv, across, along).rg;
  float inside = (field.r - 0.5) * 2.0 * LETTER_RANGE;
  float cover = field.g;
  vec2 inward = vec2(0.0);

  if (max(foot.x, foot.y) < 0.045 && field.r > 0.02 && field.r < 0.98) {
    vec2 texel = 1.0 / vec2(textureSize(uLettering, 0));
    float right = textureLod(uLettering, uv + vec2(texel.x, 0.0), 0.0).r - textureLod(uLettering, uv - vec2(texel.x, 0.0), 0.0).r;
    float ahead = textureLod(uLettering, uv + vec2(0.0, texel.y), 0.0).r - textureLod(uLettering, uv - vec2(0.0, texel.y), 0.0).r;
    inward = normalize(vec2(-right, ahead) + 1e-5);
    float reach = max(length(foot.yx * inward), 0.0025);
    cover = mix(clamp(inside / reach + 0.5, 0.0, 1.0), cover, smoothstep(0.02, 0.045, reach));
  }

  film.lettered = cover;
  lay(film, cover, inside, inward);
}

vec4 leafAt(vec2 plane, float cell, float seed, float density) {
  vec2 id = floor(plane / cell);
  vec2 roll = hash22(id + seed);

  vec2 p = plane - (id + 0.28 + roll * 0.44) * cell;
  float turn = roll.x * 21.0 + roll.y * 9.0;
  p = vec2(p.x * cos(turn) - p.y * sin(turn), p.x * sin(turn) + p.y * cos(turn));
  float size = cell * mix(0.12, 0.24, hash21(id + seed + 3.7));
  p /= size;
  p.y += p.x * p.x * 0.25 * (roll.y - 0.5);
  float blade = (1.0 - p.x * p.x) * (0.46 + 0.16 * sin(p.x * 9.0 + roll.x * 6.0) * 0.4);
  float inside = blade - abs(p.y);
  float shape = smoothstep(0.0, 0.12, inside) * step(abs(p.x), 1.0);
  float vein = 1.0 - smoothstep(0.02, 0.07, abs(p.y));
  float pick = hash21(id * 2.1 + seed);
  vec3 tint = mix(vec3(0.21, 0.115, 0.03), vec3(0.3, 0.2, 0.045), smoothstep(0.3, 0.8, pick));
  tint = mix(tint, vec3(0.15, 0.045, 0.022), step(0.84, pick));
  tint = mix(tint, vec3(0.07, 0.045, 0.024), step(pick, 0.3));

  return vec4(tint * (1.0 - vein * 0.25), shape * step(hash21(id * 1.3 + seed * 5.1), density));
}

float turningScuff(vec2 p, vec2 center, float radius) {
  float ring = length(p - center) - radius;
  float inner = abs(ring) - TRACK_GAUGE;

  return exp(-inner * inner / 0.006);
}

void main() {
  float s = vRoad.x;
  float d = vRoad.y;
  float pavedRight = vRoad.w;
  float distanceToEye = length(vWorld - cameraPosition);
  vec3 view = (cameraPosition - vWorld) / distanceToEye;
  vec3 up = normalize(vSurface);
  vec2 foot = vec2(fwidth(s), fwidth(d));

  vec4 map = roadMapAt(s, d);
  float basin = map.r;
  float silt = map.g;
  float wear = map.b;
  float paintLeft = map.a;

  vec2 plane = vec2(d, s);
  vec4 broad = textureLod(uNoise, plane * vec2(0.021, 0.0061875) + vec2(s * 0.0004375, 0.0), 0.0);
  vec4 middle = textureLod(uNoise, plane * vec2(0.085, 0.031) + vec2(s * 0.0006875, 0.0) + 0.31, 0.0);
  vec4 streaks = texture(uNoise, vec2(d * 0.83, s * 0.0121875));
  float swap = smoothstep(0.42, 0.58, broad.b * 0.5 + middle.r * 0.5);

  float side = d < 0.0 ? -1.0 : 1.0;
  float onLane = step(-3.7, d);
  vec4 trail = roadRowAt(s, d < 0.0 ? 0.0 : 1.0);
  vec4 place = roadRowAt(s, 2.0);
  float girth = mix(TRACK_NARROW, TRACK_WIDE, trail.g);
  float fromCenter = d - side * HALF_LANE - (trail.r - 0.5) * 2.0 * TRACK_SHIFT;
  float fromTrack = abs(fromCenter) - TRACK_GAUGE + (streaks.g - 0.5) * 0.07;
  float rolled = exp(-(fromTrack * fromTrack) / (girth * girth)) * onLane;
  float track = rolled * trail.b;
  float turned = 0.0;
  float slowing = 0.0;

  if (d < 0.0 && s > uBay.x && s < uBay.y) {
    float inward = smoothstep(uBay.x + 1.0, uBay.z - 3.0, s);
    float aside = inward * (1.0 - smoothstep(uBay.w + 3.0, uBay.y - 7.0, s));
    float beside = abs(d - mix(-HALF_LANE, 0.5 * (BAY_OUTER + BAY_INNER), aside) + (middle.b - 0.5) * 0.12) - TRACK_GAUGE;
    turned = exp(-(beside * beside) / 0.026) * smoothstep(0.03, 0.2, aside) * (0.5 + 0.5 * smoothstep(0.3, 0.6, middle.g * 0.6 + streaks.r * 0.4));
    slowing = turned * 4.0 * inward * (1.0 - inward);
    rolled = max(rolled, turned);
    track = max(track, turned * 0.95);
  }

  float outline = fromTrack / girth;
  float rinse = (exp(-pow((outline - 1.75) * 2.4, 2.0)) + 0.7 * exp(-pow((outline + 1.75) * 2.4, 2.0))) * trail.b * onLane;
  float oily = exp(-pow(fromCenter / 0.24, 2.0)) * onLane * smoothstep(0.34, 0.66, middle.g);

  vec4 cut = seamAt(s, SEAM_PAGE);
  float cutTone = floor(cut.w / 8.0) / 63.0;
  vec2 cutEdge = abs(vec2(cut.x, d - cut.z)) - vec2(cut.y, mod(cut.w, 8.0));
  float ragCut = (middle.b - 0.5) * 0.018 + (streaks.b - 0.5) * 0.012;
  float beyondCut = max(cutEdge.x, cutEdge.y) + ragCut;
  float cutFoot = cutEdge.x > cutEdge.y ? foot.x : foot.y;
  float patched = clamp(0.5 - beyondCut / max(cutFoot, 0.006), 0.0, 1.0);

  vec2 uvA = plane * 0.34375;
  vec2 uvB = vec2(0.2496875 * d - 0.1034375 * s, 0.1034375 * d + 0.2496875 * s) + vec2(0.37, 0.71);
  vec3 cracked = mix(texture(uCracked, uvA).rgb, texture(uCracked, uvB).rgb, swap);
  vec2 crackedNormal = mix(texture(uCrackedNormal, uvA).rg, texture(uCrackedNormal, uvB).rg, swap) * 2.0 - 1.0;
  vec2 uvC = plane * 0.74075;
  vec3 aggregate = texture(uAggregate, uvC).rgb;
  vec2 aggregateNormal = texture(uAggregateNormal, uvC).rg * 2.0 - 1.0;

  float coarse = place.g * (1.0 - patched * 0.8);
  float smoothed = track * (1.0 - 0.3 * coarse);
  float exposed = clamp(wear * 1.05 + coarse * 0.35 - patched * 0.5, 0.0, 1.0);
  float height = mix(cracked.g, aggregate.g, 0.35 + exposed * 0.3);
  float stone = height;
  height = mix(height, 0.5 + (height - 0.5) * 0.52, smoothed);
  vec2 micro = crackedNormal * mix(1.0, 0.35, patched) + aggregateNormal * (0.45 + exposed * 0.75);
  micro *= mix(1.0 + coarse * 0.35, 0.5, smoothed);

  float grit = mix(cracked.r, aggregate.r, 0.4 + exposed * 0.25);
  float tone = mix(0.05, 0.098, broad.r * 0.55 + middle.g * 0.45);
  tone *= mix(1.0, mix(0.5, 1.12, cutTone), patched) * (1.0 + 0.16 * (1.0 - rolled) * onLane);
  vec3 albedo = vec3(1.06, 0.96, 0.8) * tone * mix(0.35, 1.65, grit);
  albedo += vec3(0.32, 0.29, 0.24) * smoothstep(0.7, 0.93, aggregate.r) * exposed * mix(0.36, 0.62, max(coarse, smoothed * 0.8));
  albedo = mix(albedo, albedo * vec3(1.04, 1.0, 0.9) + vec3(0.009, 0.0082, 0.006), smoothstep(2.5, 3.6, abs(d)) * 0.8);

  float banded = 0.45 + 0.75 * smoothstep(0.3, 0.7, streaks.b) * smoothstep(0.2, 0.6, streaks.r);
  float rubber = smoothed * banded * (1.0 - 0.45 * coarse);
  float skidLine = (abs(fromCenter + (textureLod(uNoise, vec2(s * 0.0043125, side * 0.21 + 0.37), 0.0).g - 0.5) * 0.46) - TRACK_GAUGE) / 0.085;
  float skid = trail.a * smoothstep(1.25, 0.7, abs(skidLine)) * (0.35 + 0.65 * smoothstep(0.28, 0.66, streaks.b)) * onLane;
  skid = max(skid, slowing * 0.85) * (0.4 + 0.6 * smoothstep(0.36, 0.58, broad.r * 0.45 + middle.b * 0.55));
  skid *= 0.6 + 0.4 * smoothstep(0.3, 0.55, grit);

  float inBay = step(uBay.x + 6.0, s) * step(s, uBay.y - 6.0) * step(d, -3.75);
  float stain = 0.0;

  if (inBay > 0.5) {
    vec2 spot = vec2(s - uBay.z, d);
    skid += 0.7 * (turningScuff(spot, vec2(-3.0, -13.4), 6.4) * step(spot.x, 1.0) + 0.8 * turningScuff(spot, vec2(25.0, -14.6), 7.8) * step(22.0, spot.x)) * (0.25 + 0.75 * smoothstep(0.34, 0.62, middle.r)) * (0.5 + 0.5 * grit);
    float smudge = (middle.r - 0.5) * 0.5 + (streaks.g - 0.5) * 0.2;
    vec2 drip = vec2(length((spot - vec2(6.2, -6.1)) / vec2(0.62, 0.42)), length((spot - vec2(14.6, -6.6)) / vec2(0.46, 0.66))) + smudge;
    stain = 0.85 * (1.0 - smoothstep(0.35, 1.0, drip.x)) + 0.7 * (1.0 - smoothstep(0.3, 1.0, drip.y));
    vec2 beads = vec2(fract(spot.x * 1.9) - 0.5, spot.y + 6.35 + (streaks.g - 0.5) * 0.4) * vec2(0.53, 1.0);
    stain = max(stain, 0.55 * (1.0 - smoothstep(0.03, 0.11, length(beads))) * step(1.0, spot.x) * step(spot.x, 21.0) * smoothstep(0.45, 0.62, middle.g));
  }

  skid = clamp(skid, 0.0, 1.0);
  stain = max(clamp(stain, 0.0, 1.0), oily * 0.3);
  albedo *= (1.0 - 0.48 * rubber) * (1.0 - 0.72 * skid) * (1.0 - 0.66 * stain);
  albedo += vec3(0.034, 0.03, 0.022) * rinse * smoothstep(0.36, 0.64, streaks.r) * (1.0 - patched);

  float wash = silt * smoothstep(0.3, 0.62, streaks.g * 0.5 + middle.r * 0.5);
  float grime = clamp(wash * 1.5, 0.0, 0.82) * (1.0 - smoothed * 0.7);
  albedo = mix(albedo, vec3(0.098, 0.074, 0.047) * mix(0.72, 1.2, grit), grime * 0.78);

  float crackDetail = texture(uNoise, plane * 0.35).b;
  float crack = 0.0;
  float fissure = 0.0;
  float tar = 0.0;

  if (distanceToEye < 30.0) {
    float nearby = 1.0 - smoothstep(13.0, 30.0, distanceToEye);
    vec2 wander = (middle.rg - 0.5) * 0.9 + (crackDetail - 0.5) * 0.12;
    vec2 crackLine = veinDistance((plane + wander) * vec2(0.055, 0.03) + vec2(s * 0.0011875, 0.0), vec2(0.055, 0.03));
    float brittle = place.a * 0.4 + 0.34 * (1.0 - smoothstep(3.4, 7.5, abs(s - uLetters.x - 0.5 / uLetters.y)));
    float crackZone = smoothstep(0.62 - brittle, 0.77 - brittle * 0.88, broad.g) * (1.0 - patched) * nearby;
    crack = (1.0 - smoothstep(0.004, 0.011 + foot.y * 0.7, crackLine.x)) * smoothstep(0.03, 0.075, crackLine.y) * crackZone * min(1.0, 0.012 / max(foot.y, foot.x * 0.25));
    fissure = (1.0 - smoothstep(0.0, 0.05, crackLine.x)) * smoothstep(0.03, 0.075, crackLine.y) * crackZone;

    vec2 tarLine = veinDistance((plane + wander * 0.7) * vec2(0.034, 0.02) + vec2(s * 0.0008125, 0.0) + 0.13, vec2(0.034, 0.02));
    float tarZone = smoothstep(0.5, 0.64, textureLod(uNoise, plane * vec2(0.013, 0.009) + 0.6, 0.0).g) * nearby;
    float bead = 0.028 + 0.022 * crackDetail;
    tar = (1.0 - smoothstep(bead, bead + 0.012 + foot.y * 0.7, tarLine.x)) * smoothstep(0.045, 0.1, tarLine.y) * tarZone;
  }

  vec4 seam = seamAt(s, 0);
  float wobble = (middle.b - 0.5) * 0.22 + (crackDetail - 0.5) * 0.05;
  float joint = abs(seam.x + wobble * 0.6 + d * (hash21(vec2(seam.y, 3.0)) - 0.5) * 0.1);
  float jointKind = hash21(vec2(seam.y, 11.0));
  float jointLine = 1.0 - smoothstep(0.016 + jointKind * 0.035, 0.03 + jointKind * 0.045 + foot.x * 0.7, joint);
  jointLine *= min(1.0, 0.09 / max(foot.x, 0.001)) * (1.0 - patched);

  float sealWidth = 0.022 + 0.016 * crackDetail;
  float seal = 1.0 - smoothstep(sealWidth, sealWidth + 0.01 + cutFoot * 0.7, abs(beyondCut + 0.008));
  seal *= min(1.0, 0.08 / max(cutFoot, 0.001)) * step(0.0, cut.w - 0.01);
  float sealed = step(0.3, fract(cutTone * 7.3));

  crack = max(crack, max(jointLine * (1.0 - step(0.55, jointKind)), seal * (1.0 - sealed) * 0.8));
  tar = max(tar, max(jointLine * step(0.55, jointKind), seal * sealed));

  albedo = mix(albedo, vec3(0.012, 0.0115, 0.011), max(crack * 0.85, tar * 0.88));
  height = mix(height, 0.05, crack * 0.9);
  height = mix(height, 0.62, tar);
  micro *= 1.0 - tar * 0.8;

  float bayMask = step(uBay.x + 14.0, s) * step(s, uBay.y - 14.0);
  float dash = mix(1.0, smoothstep(0.48, 0.5, abs(fract(s / 2.0) - 0.5) * 2.0), bayMask);
  float boxed = step(uBay.z - 0.06, s) * step(s, uBay.w + 0.06);
  float barred = step(BAY_OUTER + 0.29, d) * step(d, BAY_INNER + 0.06);
  Film film = Film(0.0, -1.0, vec2(0.0), 0.0);
  float drift = (middle.r - 0.5) * 0.026;
  float swell = (middle.b - 0.5) * 0.013;
  layLine(film, d + drift, 0.066 + swell, foot.y, 1.0, vec2(1.0, 0.0));
  layLine(film, d - HALF_LINE + drift, 0.052 + swell, foot.y, 1.0, vec2(1.0, 0.0));
  layLine(film, d + HALF_LINE + drift, 0.052 + swell, foot.y, dash, vec2(1.0, 0.0));
  layLine(film, s - uBay.z, 0.06, foot.x, barred, vec2(0.0, 1.0));
  layLine(film, s - uBay.w, 0.06, foot.x, barred, vec2(0.0, 1.0));
  layLine(film, d - BAY_OUTER - 0.35, 0.06, foot.y, boxed, vec2(1.0, 0.0));
  layLine(film, d - BAY_INNER, 0.06, foot.y, boxed, vec2(1.0, 0.0));
  layLetters(film, s, d, foot);

  float yaw = vRoad.z;
  vec2 bearing = vec2(-sin(yaw), -cos(yaw));
  vec2 lit = vec2(dot(uSunDirection.xz, vec2(bearing.y, -bearing.x)), dot(uSunDirection.xz, bearing));
  vec2 rim = vec2(0.0);
  float moat = 0.0;
  float shaded = 0.0;
  float paint = 0.0;
  float skin = 0.0;
  float tacky = 0.0;
  vec3 paintColor = vec3(0.0);

  if (film.cover > 0.0 || film.inside > -LETTER_RANGE) {
    float edgeFoot = dot(film.inward, film.inward) > 0.5 ? max(length(foot.yx * film.inward), 0.001) : max(foot.x, foot.y);
    float blurred = smoothstep(0.004, 0.026, max(foot.y, foot.x * 0.4));
    float closeUp = 1.0 - smoothstep(6.0, 16.0, distanceToEye);
    vec2 scabUv = plane * vec2(1.13, 0.71) + vec2(0.17, 0.43);
    vec4 scab = textureLod(uNoise, scabUv, log2(max(max(foot.y * 1.13, foot.x * 0.42) * 256.0, 1.0)));
    float comb = textureLod(uNoise, vec2(d * 4.7, s * 0.13), log2(max(foot.y * 1203.0, 1.0))).b;

    float age = 1.0 - paintLeft;
    age = mix(age, min(age * 0.6, 0.24), film.lettered);
    float patchy = smoothstep(0.24, 0.66, streaks.r * 0.42 + middle.g * 0.33 + scab.r * 0.25);
    float pressed = rolled * (0.3 + 0.7 * trail.b);
    float worn = clamp(pressed * mix(0.2, 1.0, patchy) * (0.8 + 0.5 * age) + age * age * 1.12 + skid * 0.2, 0.0, 1.0);

    float ragged = (film.inside + ((stone - 0.5) * mix(0.007, 0.02, worn) + (scab.b - 0.5) * 0.0024) * (1.0 - blurred)) / edgeFoot + 0.5;
    float cover = mix(clamp(ragged, 0.0, 1.0), film.cover, max(smoothstep(0.004, 0.016, edgeFoot), step(film.inside, -0.9)));

    float soft = mix(0.055, 0.3, blurred);
    float crest = mix(1.14, 0.4, worn);
    float stones = smoothstep(crest - soft, crest + soft, stone);
    float pit = mix(0.23, 0.37, clamp(smoothstep(0.3, 0.75, scab.r) * 0.7 + age * 0.6, 0.0, 1.0));
    float pores = 1.0 - smoothstep(pit - soft * 0.5, pit + soft * 0.5, stone);

    float brim = exp(-max(film.inside, 0.0) / 0.02);
    float hold = 1.06 - (0.06 + 0.14 * worn) * brim - 0.2 * worn - 0.3 * age - 0.2 * fissure;
    float scar = scab.g * 0.7 + scab.b * 0.3 + (stone - 0.5) * 0.5 * (1.0 - blurred);
    float flaked = smoothstep(hold - soft * 0.6, hold + soft * 0.6, scar);

    float kept = (1.0 - stones) * (1.0 - pores) * (1.0 - flaked);
    paint = cover * kept * (1.0 - crack * 0.94) * (1.0 - tar * 0.9);
    paint *= 1.0 - patched * step(0.55, fract(cutTone * 3.7)) * 0.86;
    skin = clamp(1.0 - worn * 0.75 - age * 0.4 - brim * 0.15, 0.0, 1.0);

    float dirt = clamp((0.14 + 0.5 * age + 0.72 * pressed) * (0.35 + 1.1 * smoothstep(0.62, 0.3, stone)) + (scab.r - 0.5) * 0.22 + (0.5 - comb) * 0.2, 0.0, 1.0);
    paintColor = vec3(0.79, 0.785, 0.645) * mix(0.82, 1.06, grit) * mix(1.0, 0.82 + 0.3 * smoothstep(0.2, 0.62, stone), 1.0 - blurred);
    paintColor = mix(paintColor, vec3(0.315, 0.292, 0.222), dirt * 0.62);
    paintColor *= 1.0 - 0.3 * rubber - 0.45 * skid;
    paintColor = mix(paintColor, vec3(0.3, 0.255, 0.18), grime * 0.42);
    tacky = comb;

    if (closeUp > 0.0) {
      float bevel = max(0.008, edgeFoot * 1.3);
      float t = clamp(ragged * edgeFoot / bevel, 0.0, 1.0);
      vec2 edge = -film.inward * (PAINT_DEPTH / bevel) * 3.2 * smoothstep(0.0, 0.18, t) * (1.0 - t) * (0.35 + 0.65 * skin) * kept * closeUp;
      moat = exp(min(film.inside, 0.0) / 0.009) * (1.0 - cover) * (0.4 + 0.6 * skin) * min(1.0, 0.009 / edgeFoot) * closeUp;
      vec2 grain = vec2(comb - 0.5, (scab.b - 0.5) * 0.5) * 0.07 * cover * closeUp * (1.0 - blurred);
      paintColor *= 1.0 + clamp(dot(edge * 1.1 + grain + micro * 0.65, lit), -0.42, 0.3);
      shaded = moat * (0.14 + 0.5 * max(dot(film.inward, lit), 0.0));
      rim = edge + grain - film.inward * moat * 0.42;
    }
  }

  float threshold = 0.9 - 0.42 * uFilm;
  float pool = smoothstep(threshold, threshold + 0.24, basin);
  float sheet = uFilm * (0.2 + track * 0.34 + smoothstep(0.32, 0.62, basin) * 0.34 - coarse * 0.05) + smoothstep(0.66, 0.95, uFilm) * 0.05;
  float runoff = texture(uNoise, vec2(d * 0.35 + uTime * 0.018, s * 0.11 - uTime * 0.06)).g - 0.5;
  sheet += runoff * 0.2 * uRain * uFilm;
  float tilt = dot(up.xz, vec2(bearing.y, -bearing.x));
  sheet += uFilm * smoothstep(0.022, 0.056, abs(tilt)) * (0.17 + 0.03 * sign(tilt) * clamp(d, -3.0, 3.0));
  sheet += moat * 0.55 * uFilm;
  float detailFade = 1.0 - smoothstep(9.0, 34.0, distanceToEye);
  float reliefHeight = mix(0.5, height, 0.35 + 0.65 * detailFade);
  float level = pool * 1.35 + sheet - reliefHeight * 0.62 + crack * 0.16 * uFilm - paint * (0.02 + 0.06 * skin);
  float flood = smoothstep(0.0, 0.3, level);
  float damp = clamp(uFilm * 1.35 + pool, 0.0, 1.0);

  vec3 wetAlbedo = albedo * mix(1.0, 0.47, damp) * mix(1.0, 0.72, flood);
  vec3 wetPaint = paintColor * mix(1.0, 0.86, damp) * mix(1.0, 0.7, flood);
  vec3 surface = mix(wetAlbedo, wetPaint, paint);
  surface *= 1.0 - shaded;
  float litter = 0.0;

  if (place.r > 0.02) {
    float gather = place.r * (0.1 + 0.85 * smoothstep(2.2, 3.5, abs(d)) + 0.3 * smoothstep(0.6, 0.1, abs(d)) + 0.4 * silt) * (1.0 - 0.9 * rolled) * smoothstep(0.26, 0.56, middle.r * 0.6 + broad.r * 0.4) * onLane;
    float legible = 1.0 - smoothstep(0.012, 0.05, max(foot.x, foot.y));

    if (legible > 0.0) {
      vec4 near = leafAt(plane, 0.16, 1.0, gather);
      vec4 wide = leafAt(plane + 0.071, 0.27, 7.0, gather * 0.8);
      vec4 leaf = near.a > wide.a ? near : wide;
      litter = leaf.a * legible;
      surface = mix(surface, leaf.rgb * mix(0.85, 0.62, damp), litter * 0.94);
    }

    surface = mix(surface, vec3(0.105, 0.066, 0.024), gather * 0.13 * (1.0 - legible));
  }

  vec3 forward = vec3(bearing.x, 0.0, bearing.y);
  forward = normalize(forward - up * dot(forward, up));
  vec3 left = normalize(cross(up, forward));

  float microFade = exp(-distanceToEye * 0.05);
  vec2 slope = micro * mix(1.15, 0.12, flood) * (1.0 - paint * (0.08 + 0.3 * skin)) * (1.0 - litter * 0.8) * microFade;
  slope += rim * mix(1.6, 0.5, flood);

  vec2 wavelets = texture(uNoise, vWorld.xz * 0.900390625 + uWind.xz * uTime * 0.035).gb + texture(uNoise, vWorld.xz * 1.7001953125 - uWind.xz * uTime * 0.05 + 0.4).bg - 1.0;
  float exposedWater = pool * (0.016 + 0.004 * length(uWind));
  slope += wavelets * exposedWater * exp(-distanceToEye * 0.03);

#if RIPPLES == 1
  if (distanceToEye < 22.0) {
    float reach = 1.0 - smoothstep(9.0, 22.0, distanceToEye);
    vec2 rings = rippleLayer(vWorld.xz, 0.2, 1.35, 1.0, uRain * 0.85) + rippleLayer(vWorld.xz + 3.7, 0.125, 1.9, 7.0, uRain * 0.7) * 0.6;
    slope += rings * reach * (0.05 + 0.24 * flood) * smoothstep(0.15, 0.7, flood);
  }
#endif

  float shimmer = (texture(uNoise, vec2(d * 0.7, s * 0.24 + uTime * 0.12)).b - 0.5) * uRain * smoothstep(8.0, 30.0, distanceToEye);
  slope += vec2(shimmer * 0.02, shimmer * 0.05) * flood;

  vec3 normal = normalize(up + left * slope.x * 0.62 + forward * slope.y * 0.62);
  float facing = max(dot(normal, view), 0.02);
  float roughness = mix(mix(0.62, 0.34, damp), 0.05, flood);
  roughness = mix(roughness, roughness * 0.72, smoothed * (1.0 - flood));
  roughness = mix(roughness, mix(0.5, mix(0.3, 0.17, skin) + (0.5 - tacky) * 0.1, damp), paint * (1.0 - flood));
  roughness = mix(roughness, mix(0.8, 0.46, damp), max(grime * 0.7 * (1.0 - pool), litter * 0.6));
  roughness = clamp(roughness + (1.0 - microFade) * (1.0 - flood) * 0.08, 0.03, 1.0);

  float base = mix(0.03, 0.022, flood);
  float gloss = 1.0 - roughness;
  float fresnel = base + (max(gloss, base) - base) * pow(1.0 - facing, 5.0);
  float broken = (1.0 - smoothed) * (1.0 - flood * 0.85) * (1.0 - paint * 0.6) * (1.0 - tar);
  float strength = fresnel * mix(0.35 + 0.65 * damp, 1.0, flood) * (1.0 - (0.32 + 0.14 * coarse) * mix(1.0, 0.55, smoothstep(0.66, 0.92, uFilm)) * broken);
  strength *= (1.0 - 0.6 * skid * (1.0 - pool)) * (1.0 - 0.4 * stain * (1.0 - pool)) * (1.0 - 0.34 * grime * (1.0 - pool)) * (1.0 - 0.6 * litter);

  vec3 bounce = reflect(-view, normal);
  bounce.y = max(bounce.y, 0.012);
  bounce = normalize(bounce);
  vec3 open = mix(stormHaze(bounce), stormSky(bounce), smoothstep(0.03, 0.3, bounce.y));
  open *= mix(1.0, 0.52, uCanopy * smoothstep(0.75, 0.12, bounce.y));

  if (strength > 0.03) {
    float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy + 5.588238 * mod(uFrame, 32.0), vec2(0.06711056, 0.00583715))));
    float jitter = grain * mix(0.3, 1.0, roughness);
    vec4 traced = traceReflection(vWorld + up * (0.03 + distanceToEye * 0.0035), bounce, clamp(roughness, 0.04, 0.8), jitter);
    open = mix(open, traced.rgb, traced.a);
  }

#ifdef CHASE
  vec3 lampGlow = surface * lampLight(normal, vWorld) * (2.1 - 1.1 * flood);
  lampGlow += lampShine(normal, view, gloss, vWorld) * (0.16 + strength * 1.5);
  lampGlow += TAIL_TINT * tailThrown(vWorld) * (surface * 0.2 + 0.005 * flood + 0.028 * strength);
  vec3 fromHead = vWorld - uFront.xyz;
  float kept = smoothstep(2.0, 11.0, length(fromHead)) / (1.0 + dot(fromHead, fromHead) * 0.00004);
  lampGlow += paintColor * paint * mix(0.5, 1.0, paintLeft) * headSpread(vWorld) * kept * NIGHT_PAINT * (1.0 - 0.7 * pool) * boltShade(vWorld);
#else
  vec3 lampGlow = vec3(0.0);

  for (int i = 0; i < LAMP_COUNT; i++) {
    if (uLamps[i].w <= 0.0) continue;

    vec3 toLamp = uLamps[i].xyz - vWorld;
    float range = length(toLamp);
    vec3 dir = toLamp / range;
    float falloff = uLamps[i].w / (1.0 + range * range * 0.22);
    vec3 halfway = normalize(dir + view);
    float shine = pow(max(dot(normal, halfway), 0.0), mix(24.0, 420.0, gloss * gloss));
    lampGlow += uLampColor * falloff * (surface * max(dot(normal, dir), 0.0) + shine * (0.12 + strength * 1.6) * gloss);
  }

  if (uBeam.w > 0.0) {
    vec3 fromBeam = vWorld - uBeam.xyz;
    float range = length(fromBeam);
    vec3 dir = fromBeam / range;
    float cone = smoothstep(0.78, 0.998, dot(dir, uBeamAxis));
    float glow = uBeam.w * cone * cone * smoothstep(1.5, 9.0, range) * 0.55 / (1.0 + range * range * 0.004);
    vec3 halfway = normalize(view - dir);
    float shine = pow(max(dot(normal, halfway), 0.0), mix(18.0, 260.0, gloss * gloss));
    float bounced = pow(max(dot(view, -dir), 0.0), 24.0);
    lampGlow += vec3(0.92, 0.96, 1.0) * glow * (vec3(dot(surface, vec3(0.333))) * max(dot(normal, -dir), 0.0) * 2.6 + shine * 0.2 * gloss + paint * paintLeft * (0.035 + 0.06 * bounced) * (1.0 - pool));
  }
#endif

  vec3 ambient = uAmbientSky * (1.0 + 0.9 * dot(normal.xz - up.xz, uSunDirection.xz)) + uSunColor * max(dot(normal, uSunDirection), 0.0) * 0.32;
  ambient *= 1.0 - 0.42 * uCanopy;

  vec3 toBike = vWorld - uBike.xyz;
  float alongBike = dot(toBike, uBikeAxis);
  float acrossBike = dot(toBike, normalize(cross(vec3(0.0, 1.0, 0.0), uBikeAxis)));
  float shade = exp(-pow(max(abs(alongBike) - 0.55, 0.0) / 0.5, 2.0) - pow(acrossBike / 0.42, 2.0));
  float occlusion = 1.0 - 0.72 * shade;

  vec3 color = surface * ambient * occlusion * mix(1.0, 0.55 + 0.45 * height, 0.6 * detailFade);
  color = color * (1.0 - strength) + open * strength * mix(1.0, occlusion, 0.85);
  color += lampGlow;

  float ragged = (texture(uNoise, vec2(s * 0.31, sign(d) * 0.37)).g - 0.5) * 0.2 + (height - 0.5) * 0.07;
  float limit = d < 0.0 ? pavedRight : HALF_PAVED;
  float bitten = place.b * (0.16 * smoothstep(0.52, 0.8, texture(uNoise, vec2(s * 0.083, side * 0.29 + 0.5)).g) + 0.05 * smoothstep(0.4, 0.7, crackDetail)) * (1.0 - bayMask * step(d, -3.7));
  float inside = limit - 0.07 + ragged * 0.6 - bitten - abs(d);
  float coverage = clamp(inside / max(foot.y, 0.004) + 0.5, 0.0, 1.0);
  float dirt = 1.0 - smoothstep(0.0, 0.34, inside + (middle.b - 0.5) * 0.22);
  color = mix(color, color * vec3(1.0, 0.965, 0.89) * 0.93, dirt * (1.0 - flood) * 0.7);

  if (coverage < 0.5) discard;

  outColor = vec4(applyStorm(color, vWorld), 1.0);
}
`;
