/** GLSL ES 3.00 sources for the three passes (drop, bleed, composite). Uniform names: u<Thing>, varyings: v<Thing>. */

export const QUAD_VERT = `#version 300 es
precision highp float;
uniform vec4 uRect;      // x, y, w, h in clip space (-1..1), y up
layout(location = 0) in vec2 aPos; // 0..1
out vec2 vUv;
void main() {
  vUv = vec2(aPos.x, 1.0 - aPos.y);                // y = 0 at the top of the figure
  gl_Position = vec4(uRect.xy + aPos * uRect.zw, 0.0, 1.0);
}`;

const NOISE = `
float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21) + uSeed);
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
             mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * vnoise(p); p *= 2.03; a *= 0.5; }
  return v;
}`;

/** Drop pass: a soft, noise-edged disc, combined into the ink texture with MAX blending. */
export const DROP_FRAG = `#version 300 es
precision highp float;
uniform float uSeed;
uniform float uStrength;
in vec2 vUv;
out vec4 o;
${NOISE}
void main() {
  vec2 c = vUv * 2.0 - 1.0;
  float d = length(c) + (fbm(vUv * 7.0) - 0.5) * 0.5;
  float v = (1.0 - smoothstep(0.35, 1.0, d)) * uStrength;
  o = vec4(v, 0.0, 0.0, 1.0);
}`;

/** Bleed pass: ink creeps toward the blurred mean of its neighbours, unevenly (paper fibre). */
export const BLEED_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uSrc;
uniform vec2 uTexel;
uniform float uSeed;
uniform float uBleed;    // 0 when not bleeding
in vec2 vUv;
out vec4 o;
${NOISE}
void main() {
  vec2 uv = vec2(vUv.x, 1.0 - vUv.y);
  float c = texture(uSrc, uv).r;
  float s = 0.0;
  for (int y = -1; y <= 1; y++)
    for (int x = -1; x <= 1; x++)
      s += texture(uSrc, uv + vec2(float(x), float(y)) * uTexel * 1.5).r;
  float avg = s / 9.0;
  float fibre = 0.55 + 0.9 * fbm(uv * 38.0);
  float gain = 0.955 + 0.05 * fibre;
  float spread = max(c, avg * gain * 1.08);
  o = vec4(min(1.0, mix(c, spread, uBleed)), 0.0, 0.0, 1.0);
}`;

/** Composite pass for one figure: cursor ink, scroll ink, mask, wash and edge darkening. */
export const COMPOSITE_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uCursorInk;
uniform sampler2D uMask;
uniform vec2 uMaskTexel;
uniform float uSeed;
uniform float uScroll;    // front height from the base
uniform float uDormant;   // 0..1 dormant wash level after the bloom-in
uniform float uBloom;     // 0..1 bloom-in progress
uniform float uSettle;    // 0..1 settle to solid after completion
uniform float uFade;      // 1 full ink .. 0 dried away
uniform float uAspect;    // width / height
uniform vec2 uSeeds[4];
uniform vec3 uInk;
in vec2 vUv;
out vec4 o;
${NOISE}

float scrollInk(vec2 uv, float front) {
  float f = front - 0.15 * fbm(vec2(uv.x * 4.0, front));
  return 1.0 - smoothstep(f - 0.08, f, 1.0 - uv.y);
}

float blurMask(vec2 uv, float r) {
  float s = texture(uMask, uv).a * 2.0;
  s += texture(uMask, uv + vec2(r, 0.0) * uMaskTexel).a;
  s += texture(uMask, uv - vec2(r, 0.0) * uMaskTexel).a;
  s += texture(uMask, uv + vec2(0.0, r) * uMaskTexel).a;
  s += texture(uMask, uv - vec2(0.0, r) * uMaskTexel).a;
  return s / 6.0;
}

void main() {
  float cursor = texture(uCursorInk, vUv).r;
  float ink = max(max(cursor, scrollInk(vUv, uScroll)), uSettle);
  float edge = 0.5 + 0.08 * fbm(vUv * 6.0);
  float a = smoothstep(edge - 0.06, edge + 0.06, ink);
  float rim = clamp(fwidth(ink) * 18.0, 0.0, 0.35) * step(0.001, ink) * (1.0 - uSettle);
  float wash = fbm(vUv * vec2(5.0 * uAspect, 5.0) + 3.1);

  float mask = blurMask(vUv, 1.2);
  float pool = clamp((texture(uMask, vUv).a - blurMask(vUv, 4.0)) * 1.6, 0.0, 0.3);

  // Dormant bloom spreads from the seed points.
  float reach = 0.0;
  for (int i = 0; i < 4; i++) {
    vec2 dv = (vUv - uSeeds[i]) * vec2(uAspect, 1.0);
    float dist = length(dv) + (fbm(vUv * 8.0) - 0.5) * 0.25;
    reach = max(reach, 1.0 - smoothstep(uBloom * 1.9 - 0.2, uBloom * 1.9, dist));
  }
  float dormant = uDormant * reach * (0.55 + 0.45 * wash);

  // Drying away: the ink retreats in blotches along the paper fibre rather than fading as a whole.
  float erode = 0.1 + 0.8 * fbm(vUv * vec2(4.0 * uAspect, 4.0) + 7.7);
  float kept = 1.0 - smoothstep(erode - 0.12, erode + 0.12, 1.0 - uFade);
  float body = (a * mix(0.72, 1.0, wash) + rim + pool * a) * kept;
  float fibre = 0.94 + 0.06 * vnoise(vUv * 220.0);
  float alpha = mask * clamp(max(body, dormant), 0.0, 1.0) * fibre;
  o = vec4(uInk * alpha, alpha);
}`;
