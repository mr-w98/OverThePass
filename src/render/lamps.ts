import { Vector3, Vector4 } from 'three';
import { BOLT, boltUniforms } from './bolt';

export const GLOWS = 6;
export const CLOSE = 3;

export const lampUniforms = {
  uFront: { value: new Vector4() },
  uFrontAim: { value: new Vector3(0, 0, -1) },
  uFrontSide: { value: new Vector3(1, 0, 0) },
  uFrontUp: { value: new Vector3(0, 1, 0) },
  uFar: { value: new Vector3(0, 0, -1) },
  uFrontSoak: { value: 1 },
  uTail: { value: new Vector4() },
  uTailAim: { value: new Vector3(0, 0, 1) },
  uBehind: { value: 0 },
  uBeside: { value: 0 },
  uFace: { value: new Vector3() },
  uCloseAt: { value: Array.from({ length: CLOSE }, () => new Vector4()) },
  uCloseTint: { value: Array.from({ length: CLOSE }, () => new Vector3()) },
  uGlassGrain: { value: 0.003 },
  uGlows: { value: Array.from({ length: GLOWS }, () => new Vector4()) },
  uGlowTints: { value: Array.from({ length: GLOWS }, () => new Vector4()) },
  ...boltUniforms,
};

export const LAMPS = /* glsl */ `
#ifdef CHASE
uniform vec4 uFront;
uniform vec3 uFrontAim;
uniform vec3 uFrontSide;
uniform vec3 uFrontUp;
uniform vec3 uFar;
uniform float uFrontSoak;
uniform vec4 uTail;
uniform vec3 uTailAim;
uniform float uBehind;
uniform float uBeside;
uniform vec3 uFace;
uniform vec4 uGlows[${GLOWS}];
uniform vec4 uGlowTints[${GLOWS}];
#ifndef USE_FOG
uniform vec4 uCloseAt[${CLOSE}];
uniform vec3 uCloseTint[${CLOSE}];
#endif

const float FAR_BEAM = 1.15;
const vec3 HEAD_TINT = vec3(0.96, 0.985, 1.0);
const vec3 TAIL_TINT = vec3(1.0, 0.05, 0.018);
#if defined(CLOAK_COAT) || defined(CLOAK_GEAR)
const float TAIL_SOAK = 0.26;
#elif defined(CLOAK_FAR)
const float TAIL_SOAK = 0.36;
#else
const float TAIL_SOAK = 1.0;
#endif
#if defined(HUNTER_BODY) || defined(HUNTER_HANDS) || defined(HUNTER_FACE) || defined(HUNTER_MOUTH) || defined(HUNTER_EYES) || defined(HUNTER_HAIR) || defined(HUNTER_RAGS) || defined(HUNTER_STRAPS) || defined(HUNTER_FAR)
#define HUNTED
#endif
vec3 gPlace = vec3(0.0);
${BOLT}
float headSpread(vec3 p) {
  vec3 away = p - uFront.xyz;
  float ahead = dot(away, uFrontAim);
  float across = dot(away, uFrontSide) / max(ahead, 0.1);

  return min(uFront.w * 0.5, 1.4) * exp(-across * across * 1.9) * smoothstep(0.1, 1.2, ahead);
}

vec2 headBeams(vec3 p) {
  vec3 away = p - uFront.xyz;
  float ahead = dot(away, uFrontAim);

  if (ahead < 0.1) return vec2(0.0);

  float across = dot(away, uFrontSide) / ahead;
  float lift = dot(away, uFrontUp) / ahead;
  float cut = -0.006 + 0.1 * smoothstep(0.03, 0.42, across);
  float below = smoothstep(cut + 0.016, cut - 0.022, lift) * smoothstep(-1.0, -0.24, lift);
  float wide = exp(-across * across * 0.95);
  float shape = below * (0.46 * wide + exp(-(across - 0.05) * (across - 0.05) * 15.0)) + 0.05 * wide * smoothstep(1.0, 0.0, lift);
  float reach = dot(away, away);
  vec3 gap = away * inversesqrt(reach) - uFar;
  float far = exp(-dot(gap.xz, gap.xz) * 38.0 - gap.y * gap.y * 400.0) * smoothstep(64.0, 900.0, reach) / (1.0 + reach * 0.000065);

  return uFront.w * vec2(shape * smoothstep(0.1, 1.2, ahead) / (1.0 + reach * 0.0019), far * FAR_BEAM);
}

float headBeam(vec3 p) {
  vec2 beams = headBeams(p);

  return beams.x + beams.y;
}

float tailStop() {
  return smoothstep(0.3, 1.6, uTail.w);
}

float tailBeam(vec3 p) {
  vec3 away = p - uTail.xyz;
  float reach = dot(away, away);

  return uTail.w * smoothstep(-0.2, 0.6, dot(away, uTailAim) * inversesqrt(max(reach, 1e-3))) / (1.0 + reach * mix(0.55, 0.36, tailStop()));
}

float tailThrown(vec3 p) {
  vec3 away = p - uTail.xyz;
  float reach = dot(away, away);

  return tailStop() * smoothstep(3.0, 60.0, reach) * smoothstep(0.0, 0.6, dot(away, uTailAim) * inversesqrt(max(reach, 1e-3))) / (1.0 + reach * 0.0045);
}

vec3 glowAt(int i, vec3 p, out vec3 way) {
  vec3 toward = uGlows[i].xyz - p;
  float reach = dot(toward, toward);
  way = toward * inversesqrt(max(reach, 1e-3));

  return uGlowTints[i].rgb * (uGlows[i].w * mix(smoothstep(0.02, 0.62, way.y), 1.0, uGlowTints[i].a) / (1.0 + reach * mix(0.035, 0.12, uGlowTints[i].a)));
}

vec3 lampLight(vec3 n, vec3 p) {
  vec2 beams = headBeams(p);
  float faced = max(dot(n, normalize(uFront.xyz - p)), 0.0);
#ifdef HUNTED
  float soak = uFrontSoak * 0.4;
#elif defined(HOLLOW)
  const float soak = 0.0;
#else
  const float soak = 1.0;
#endif
  vec3 light = HEAD_TINT * (beams.x * (0.2 * soak + 0.8 * faced) + beams.y * (0.04 * soak + 0.96 * faced));
#ifdef HUNTED
  float skim = 1.0 - abs(dot(n, normalize(cameraPosition - p)));
  light *= mix(skim * skim, 1.0, soak);
#endif
#ifdef HUNTED
  float soaked = mix(0.3, 1.0, smoothstep(3.0, 9.0, distance(p, uTail.xyz))) * (1.0 - 0.93 * smoothstep(9.0, 15.5, distance(p, uTail.xyz)));
  soaked *= 1.0 + 0.7 * uBehind;
  light += vec3(0.2, 0.09, 0.07) * (uBehind * soaked * tailBeam(p) * max(dot(n, normalize(uTail.xyz - p)), 0.0));

  vec3 brim = p - uFront.xyz - uFrontAim * 0.5;
  light += HEAD_TINT * (uFront.w * 0.16 * smoothstep(-0.7, 0.2, dot(brim, uFrontAim)) * (0.25 + 0.75 * faced) / (0.35 + dot(brim, brim)));

  if (uBeside > 0.0) {
    vec3 faceGap = p - uFace;
    float regard = exp(-dot(faceGap, faceGap) * 6.5);
    light *= mix(1.0, 0.3 + 0.7 * regard, 0.85 * uBeside);
    vec3 dash = uFront.xyz + uFrontUp * 0.3 - uFrontAim * 0.35 - p;
    float dashSpan = dot(dash, dash);
    float dashFace = max(dot(n, dash * inversesqrt(dashSpan)) * 0.94 + 0.06, 0.0);
    vec3 pool = uFront.xyz + uFrontAim * 2.6 - uFrontUp * 0.6 - p;
    float poolSpan = dot(pool, pool);
    float poolFace = max(dot(n, pool * inversesqrt(poolSpan)), 0.0);
    light += uBeside * (1.0 - 0.62 * uBehind) * (vec3(0.93, 1.0, 0.96) * ((0.05 + 0.6 * regard) * dashFace / (0.5 + dashSpan)) + HEAD_TINT * (uFront.w * (0.1 + 0.16 * regard) * poolFace / (0.8 + poolSpan)));
  }
#else
  float soaked = TAIL_SOAK;
#endif
  light += TAIL_TINT * soaked * tailBeam(p) * (0.22 + 0.78 * max(dot(n, normalize(uTail.xyz - p)), 0.0));

  for (int i = 0; i < ${GLOWS}; i++) {
    if (uGlows[i].w <= 0.0) break;

    vec3 way;
    vec3 glow = glowAt(i, p, way);
    light += glow * (0.25 + 0.75 * max(dot(n, way), 0.0));
  }

  if (uBolt.w > 0.0) {
    float open = boltOpen(p);
    light = light * mix(1.0, open, uBoltReach.w) + boltLight(n, p, open);
  }

  return light;
}

float lampLobe(vec3 n, vec3 view, vec3 way, float sharp) {
  return pow(max(dot(n, normalize(way + view)), 0.0), sharp);
}

vec3 lampShine(vec3 n, vec3 view, float gloss, vec3 p) {
  float sharp = mix(10.0, 380.0, gloss * gloss);
  float body = mix(0.25, 1.5, gloss) * gloss;
  vec3 shine = HEAD_TINT * headBeam(p) * lampLobe(n, view, normalize(uFront.xyz - p), sharp);
  shine += TAIL_TINT * tailBeam(p) * lampLobe(n, view, normalize(uTail.xyz - p), sharp);

  for (int i = 0; i < ${GLOWS}; i++) {
    if (uGlows[i].w <= 0.0) break;

    vec3 way;
    vec3 glow = glowAt(i, p, way);
    shine += glow * lampLobe(n, view, way, sharp);
  }

  return shine * body;
}
#endif
`;

export const LAMP_SURFACE = /* glsl */ `
#if defined( CHASE ) && defined( STANDARD )
{
  vec3 lampSpot = cameraPosition - vViewPosition * mat3( viewMatrix );
  vec3 lampNormal = normal * mat3( viewMatrix );
  vec3 lampView = normalize( vViewPosition ) * mat3( viewMatrix );
  reflectedLight.directDiffuse += material.diffuseColor * lampLight( lampNormal, lampSpot );
  reflectedLight.directSpecular += lampShine( lampNormal, lampView, 1.0 - material.roughness, lampSpot ) * 0.22;
#ifndef USE_FOG
  for ( int i = 0; i < ${CLOSE}; i ++ ) {
    if ( uCloseAt[ i ].w <= 0.0 ) continue;

    vec3 closeGap = uCloseAt[ i ].xyz - lampSpot;
    float closeSpan = dot( closeGap, closeGap );
    vec3 closeWay = closeGap * inversesqrt( max( closeSpan, 1e-4 ) );
    vec3 closeLight = uCloseTint[ i ] * ( uCloseAt[ i ].w / ( 0.25 + closeSpan ) );
    float closeFace = clamp( dot( lampNormal, closeWay ), 0.0, 1.0 );
#ifdef CLOSE_SKIN
    vec3 closeWrap = max( vec3( dot( lampNormal, closeWay ) ) + vec3( 0.42, 0.16, 0.1 ), 0.0 ) / vec3( 1.42, 1.16, 1.1 );
    reflectedLight.directDiffuse += material.diffuseColor * closeLight * closeWrap;
#else
    reflectedLight.directDiffuse += material.diffuseColor * closeLight * closeFace;
#endif
    float closeGloss = 1.0 - material.roughness;
    float closeSharp = mix( 6.0, 420.0, closeGloss * closeGloss );
    reflectedLight.directSpecular += closeLight * ( lampLobe( lampNormal, lampView, closeWay, closeSharp ) * closeFace * mix( 0.03, 0.75, closeGloss * closeGloss ) );
  }
#endif
#ifdef HUNTER_EYES
  reflectedLight.directSpecular += vec3( 1.0, 0.93, 0.8 ) * ( uBeside * 0.6 * pow( max( dot( lampNormal, lampView ), 0.0 ), 3.0 ) );
#endif
#ifdef HUNTED
  float lampTurn = 1.0 - clamp( dot( lampNormal, lampView ), 0.0, 1.0 );
  float lampRange = distance( lampSpot, uTail.xyz );
  float lampSide = smoothstep( -0.25, 0.55, dot( lampNormal, normalize( uTail.xyz - lampSpot ) ) );
  reflectedLight.directSpecular += TAIL_TINT * ( ( tailStop() + 0.22 * uBehind * ( 1.0 - smoothstep( 7.0, 15.0, lampRange ) ) ) * lampTurn * lampTurn * lampSide * ( 0.6 - 0.4 * lampNormal.y ) * 0.14 * ( 1.0 - smoothstep( 10.0, 19.0, lampRange ) ) * mix( 0.12, 1.0, smoothstep( 0.6, 2.4, distance( cameraPosition, lampSpot ) ) ) );
#ifdef USE_CLEARCOAT
  reflectedLight.directSpecular += lampShine( clearcoatNormal * mat3( viewMatrix ), lampView, 1.0 - material.clearcoatRoughness, lampSpot ) * ( 0.42 * material.clearcoat );
#endif
#endif
}
#endif
`;
