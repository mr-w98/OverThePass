export const LENS_COMPOSITE = /* glsl */ `
vec3 applyLens(vec3 color, vec2 uv, float aspect) {
  vec4 lens = textureLod(uLens, uv, 0.0);
  float drop = clamp(lens.b, 0.0, 1.0) * uLensAmount;

  if (drop < 0.004) return color;

  vec2 bend = (lens.rg * 2.0 - 1.0) * vec2(1.0 / aspect, 1.0) * 0.2;
  vec3 gathered = vec3(0.0);
  float weight = 0.0;

  for (int i = 0; i < 7; i++) {
    float turn = float(i) * 2.399963 + 0.7;
    float reach = sqrt(float(i) / 6.0);
    vec2 spread = vec2(cos(turn) / aspect, sin(turn)) * 0.021 * reach;
    vec2 at = clamp(uv - bend + spread, vec2(0.004), vec2(0.996));
    vec4 near = textureLod(uCockpit, at, 3.6);
    near.a = min(near.a, 1.0);
    vec3 far = textureLod(uSoft, at, 2.6).rgb * (1.0 - near.a) + near.rgb;
    float brighter = 1.0 + 1.4 * dot(far, vec3(0.33));
    gathered += far * brighter;
    weight += brighter;
  }

  vec3 wide = textureLod(uSoft, vec2(mix(uv.x, 0.5, 0.4), 0.52), 6.0).rgb;
  gathered = mix(gathered / weight, wide, 0.14);

  float soil = smoothstep(0.34, 0.06, lens.a);
  float light = 1.0 + (max(lens.a, 0.38) - 0.5) * 0.9;
  vec3 seen = mix(gathered * light, vec3(0.019, 0.016, 0.0115) + gathered * 0.06, soil * 0.94);

  return mix(color, seen, drop);
}
`;
