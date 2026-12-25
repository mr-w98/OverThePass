import { ATMOSPHERE_FUNCTIONS, ATMOSPHERE_PARS } from '../../render/atmosphere';
import { HASHES, RIPPLES, TRACE } from './wetGlsl';

export const FLOOD_VERTEX = /* glsl */ `
in vec4 aFlow;
out vec3 vWorld;
out vec3 vSurface;
out vec4 vFlow;

void main() {
  vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
  vSurface = normal;
  vFlow = aFlow;
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
`;

export const FLOOD_FRAGMENT = /* glsl */ `
in vec3 vWorld;
in vec3 vSurface;
in vec4 vFlow;
out vec4 outColor;
${ATMOSPHERE_PARS}
${ATMOSPHERE_FUNCTIONS}
${HASHES}
${RIPPLES}
${TRACE}

vec4 carried(vec2 place, vec2 scale, float speed, vec2 offset) {
  return texture(uNoise, vec2(place.x * scale.x, (place.y - uTime * speed) * scale.y) + offset);
}

void main() {
  float fall = step(1.0, vFlow.z);
  float gutter = step(3.5, vFlow.z);
  float depth = mix(vFlow.z, 0.1, fall);
  float s = vFlow.x;
  float run = vFlow.y;
  float deep = smoothstep(0.035, 0.12, depth);
  float range = length(vWorld - cameraPosition);
  vec3 view = (cameraPosition - vWorld) / range;
  vec3 up = normalize(vSurface);

  float bend = (texture(uNoise, vec2(s * 0.05, run * 0.07)).g - 0.5) * 0.7;
  vec2 place = vec2(s + bend, run);
  vec4 slow = carried(place, vec2(0.43, 0.13), 0.45, vec2(0.0));
  vec4 slowFine = carried(place, vec2(1.31, 0.47), 0.6, vec2(0.37, 0.11));
  vec4 quick = carried(place, vec2(0.39, 0.071), 1.9, vec2(0.61, 0.0));
  vec4 quickFine = carried(place, vec2(1.27, 0.23), 2.5, vec2(0.13, 0.43));
  vec4 wide = mix(slow, quick, deep);
  vec4 fine = mix(slowFine, quickFine, deep);
  vec4 grain = carried(place + 3.1, vec2(3.7, 1.13), mix(0.7, 2.1, deep), vec2(0.21, 0.57));

  float lap = (fine.g - 0.5) * 0.014 + (wide.b - 0.5) * 0.012;
  float strewn = smoothstep(3.9, 5.2, abs(run));
  float channel = smoothstep(0.44, 0.6, texture(uNoise, vec2(s * 0.071, run * 0.031)).g * 0.7 + wide.r * 0.3);
  float cover = smoothstep(0.001, 0.0085, depth + lap - strewn * 0.02) * mix(1.0, channel, strewn) * (1.0 - smoothstep(5.6, 7.2, abs(run)));
  float threads = 0.0;

  if (fall > 0.5) {
    float wander = textureLod(uNoise, vec2(run * 0.041, s * 0.013), 0.0).g - 0.5;
    float swell = textureLod(uNoise, vec2(run * 0.093 + 0.37, s * 0.021), 0.0).b;
    float lane = s + wander * 2.2;
    vec4 broad = texture(uNoise, vec2(lane * 0.43, (run - uTime * 2.4) * 0.13));
    vec4 thin = texture(uNoise, vec2(lane * 1.7 + broad.r * 0.25, (run - uTime * 3.8) * 0.31) + 0.43);
    vec4 spit = texture(uNoise, vec2(lane * 4.1, (run - uTime * 4.6) * 0.9) + 0.17);
    float core = clamp(vFlow.z - 2.0 - gutter * 2.0 + wander * 0.5, 0.0, 1.0);
    threads = thin.g * 0.42 + broad.b * 0.28 + spit.r * 0.3;
    cover = smoothstep(0.58, 0.92, core * mix(0.28, 0.5, swell) + threads * 0.78) * smoothstep(0.02, 0.3, core) * smoothstep(0.0, 4.5, run + swell * 3.0 - 1.5);
    vec4 pool = texture(uNoise, vec2(lane * 0.71, run * 0.083) + 0.29);
    vec4 rough = texture(uNoise, vec2(lane * 2.9, (run - uTime * 1.5) * 1.1) + 0.61);
    vec4 crumb = texture(uNoise, vec2(lane * 8.3, (run - uTime * 1.7) * 3.9) + 0.07);
    float film = smoothstep(0.42, 0.6, core * 0.62 + pool.g * 0.34 + rough.r * 0.12) * smoothstep(0.0, 6.0, run);
    cover = mix(cover, film, gutter);
    threads = mix(threads * mix(0.86, 1.1, crumb.g), 0.3 + smoothstep(0.55, 0.72, rough.b * 0.5 + crumb.r * 0.3 + thin.g * 0.2) * 0.3, gutter);
  }

  if (cover < 0.01) discard;

  float choppy = smoothstep(0.52, 0.74, fine.b * 0.6 + grain.g * 0.4);
  float fleck = smoothstep(0.56, 0.74, grain.b * 0.55 + fine.g * 0.45);
  float margin = smoothstep(0.018, 0.004, abs(depth + lap - 0.012)) * smoothstep(0.42, 0.62, grain.r * 0.5 + fine.r * 0.5);
  float shear = smoothstep(0.035, 0.0, abs(depth - 0.078 - (wide.g - 0.5) * 0.05)) * smoothstep(0.44, 0.66, grain.g * 0.5 + fine.b * 0.5);
  float foam = clamp(choppy * fleck * mix(0.08, 0.8, deep) + margin * 0.55 + shear * 0.75, 0.0, 1.0);

  foam = mix(foam, smoothstep(0.42, 0.62, threads), fall);

  vec2 slope = (grain.gb - 0.5) * mix(0.1, 0.34, deep) + (fine.gb - 0.5) * mix(0.07, 0.3, deep) + (wide.gb - 0.5) * mix(0.02, 0.12, deep);
  slope *= mix(1.0, 0.45, smoothstep(12.0, 60.0, range));

  if (range < 20.0) {
    vec2 rings = rippleLayer(vWorld.xz, 0.2, 1.35, 1.0, uRain * 0.85) + rippleLayer(vWorld.xz + 3.7, 0.125, 1.9, 7.0, uRain * 0.7) * 0.6;
    slope += rings * (1.0 - smoothstep(9.0, 20.0, range)) * mix(0.26, 0.1, deep);
  }

  vec3 ahead = vec3(-sin(vFlow.w), 0.0, -cos(vFlow.w));
  ahead = normalize(ahead - up * dot(ahead, up));
  vec3 left = normalize(cross(up, ahead));
  vec3 normal = normalize(up + ahead * slope.x + left * slope.y);

  vec3 silt = mix(vec3(0.15, 0.112, 0.07), vec3(0.09, 0.063, 0.037), deep) * mix(0.72, 1.3, wide.r * 0.6 + fine.r * 0.4);
  vec3 body = mix(silt, vec3(0.3, 0.272, 0.222), foam);
  float close = fall * (1.0 - gutter) * (1.0 - smoothstep(9.0, 30.0, range));
  foam *= 1.0 - close * (0.35 + 0.45 * smoothstep(0.62, 0.38, grain.b * 0.5 + grain.r * 0.5));
  body = mix(body, mix(silt * 1.25, vec3(0.3, 0.272, 0.222), foam), close);
  body *= 1.0 + gutter * 0.55;
  float murk = mix(mix(0.34, 0.93, smoothstep(0.012, 0.085, depth)), 0.6, gutter);
  murk *= 1.0 - close * 0.4;
  murk = max(murk, foam * 0.9) * cover;

  float gloss = mix(mix(0.93, 0.82, deep), 0.4, foam);
  float facing = max(dot(normal, view), 0.02);
  float fresnel = 0.022 + (gloss - 0.022) * pow(1.0 - facing, 5.0);
  vec3 bounce = reflect(-view, normal);
  bounce.y = max(bounce.y, 0.015);
  bounce = normalize(bounce);
  vec3 open = mix(stormHaze(bounce), stormSky(bounce), smoothstep(0.03, 0.3, bounce.y));
  open *= mix(1.0, 0.52, uCanopy * smoothstep(0.75, 0.12, bounce.y));

  if (fresnel > 0.05) {
    vec4 traced = traceReflection(vWorld + up * (0.03 + range * 0.0035), bounce, 1.0 - gloss);
    open = mix(open, traced.rgb, traced.a);
  }

  vec3 color = body * (uAmbientSky + uSunColor * max(dot(normal, uSunDirection), 0.0) * 0.3) * (1.0 - 0.42 * uCanopy);
  vec3 glint = open * fresnel * (1.0 - 0.6 * foam);
#ifdef CHASE
  color += body * lampLight(normal, vWorld);
  vec3 fromFront = vWorld - uFront.xyz;
  float thrown = headSpread(vWorld) * smoothstep(5.0, 20.0, length(fromFront)) / (1.0 + dot(fromFront, fromFront) * 0.00009);
  float crest = textureLod(uNoise, vec2(place.x * 0.83, (place.y - uTime * mix(0.6, 2.2, deep)) * 0.19) + 0.31, 1.0).b * 0.55 + textureLod(uNoise, vec2(place.x * 1.9, (place.y - uTime * mix(0.7, 2.6, deep)) * 0.43) + 0.77, 1.0).g * 0.45;
  color += body * HEAD_TINT * thrown * mix(0.6, 1.3, foam) * mix(1.0, 0.55, fall);
  glint += HEAD_TINT * thrown * smoothstep(0.55, 0.72, crest) * mix(0.16, 0.6, deep) * smoothstep(8.0, 30.0, range) * (1.0 - fall * (1.0 - gutter * 0.8));
  glint += lampShine(normal, view, gloss, vWorld) * (0.2 + fresnel * 1.5);
#endif
  float shown = clamp(murk + fresnel * cover, 0.0, 1.0);
  color = applyStorm((color * murk + glint * cover) / max(shown, 0.02), vWorld);

  outColor = vec4(color, shown);
}
`;
