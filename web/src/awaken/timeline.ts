// The scene's timeline (when each beat starts), its easing helpers, and the noise GLSL every shader shares.
export const T = { warp: 0, rift: 1.3, beam: 1.6, assemble: 2.2, charge: 3.9, burst: 6.4, reveal: 6.5, title: 7.0, ready: 7.6 };
export const FINALE = T.charge - 0.6; // scene time where the finale (power-up) starts: 3.1 s before the burst
export const clamp = (x: number) => Math.min(1, Math.max(0, x));
export const span = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
export const easeOut = (x: number) => 1 - (1 - x) ** 3;
// extra brightness of the body: builds through the charge, falls back to normal 0.5 s after the burst
export const bright = (t: number) => 0.25 * (t < T.burst ? span(t, T.charge, T.burst) : Math.max(0, 1 - (t - T.burst) / 0.5));
export const easeBack = (x: number) => 1 + 2.2 * (x - 1) ** 3 + 1.2 * (x - 1) ** 2;

export const NOISE = /* glsl */ `
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
  }
  float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; } return v; }
`;
