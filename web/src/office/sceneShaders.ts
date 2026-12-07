// Office 3D's own shaders, all for instanced meshes (one draw call per kind, however many desks):
//   cat     a billboard badge: the cat portrait from the atlas in a rounded square, a ring in its state colour, faded or
//           dimmed per instance, tilted when asleep
//   glyph   a billboard from the glyph atlas ("!" bubble, "z"), tinted, fading in and out
//   glow    a soft round light, as a billboard (a monitor's halo) or flat on the floor (the breathing pool under a desk)
//   shade   a soft dark rounded rectangle under each room, so the pods sit on the floor
// Billboards keep a minimum size on screen (uMinPx), so a cat stays a cat when the camera is far away.
import * as THREE from "three";

const SD_ROUND = /* glsl */ `
  float sdRound(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }`;

const BILLBOARD_VERT = /* glsl */ `
  attribute vec2 aCell;
  attribute vec4 aTint;
  #ifdef CAT
    attribute vec4 aRing;
    attribute vec2 aFadeRot;
    varying vec4 vRing;
    varying float vFade;
  #endif
  uniform vec2 uGrid;
  uniform float uInset, uFocal, uMinPx, uMaxBoost;
  varying vec2 vUv, vCellUv;
  varying vec4 vTint;
  void main() {
    vec4 mv = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    float size = length(instanceMatrix[0].xyz);
    float px = size * uFocal / max(-mv.z, 0.01);
    size *= clamp(uMinPx / max(px, 1e-4), 1.0, uMaxBoost);
    vec2 q = position.xy;
    #ifdef CAT
      float c = cos(aFadeRot.y), s = sin(aFadeRot.y);
      q = mat2(c, s, -s, c) * q;
      vRing = aRing;
      vFade = aFadeRot.x;
    #endif
    mv.xy += q * size;
    gl_Position = projectionMatrix * mv;
    vUv = uv;
    vCellUv = (aCell + uInset + uv * (1.0 - 2.0 * uInset)) / uGrid;
    vTint = aTint;
  }`;

const CAT_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uHasMap;
  uniform vec3 uFade;
  varying vec2 vUv, vCellUv;
  varying vec4 vTint, vRing;
  varying float vFade;
  ${SD_ROUND}
  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float d = sdRound(p, vec2(1.0), 0.56);
    float aa = fwidth(d) * 1.25;
    float alpha = 1.0 - smoothstep(-aa, 0.0, d);
    if (alpha < 0.01) discard;
    vec3 img = mix(vTint.rgb, texture2D(uMap, vCellUv).rgb, uHasMap);
    float ring = smoothstep(-vRing.a - aa, -vRing.a, d) * step(0.001, vRing.a);
    vec3 col = mix(img, vRing.rgb, ring) * vTint.a;
    float l = dot(col, vec3(0.299, 0.587, 0.114));
    col = mix(col, mix(vec3(l), uFade, 0.6), vFade);
    gl_FragColor = vec4(col, alpha);
    #include <colorspace_fragment>
  }`;

const GLYPH_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  varying vec2 vUv, vCellUv;
  varying vec4 vTint;
  void main() {
    vec4 t = texture2D(uMap, vCellUv); // premultiplied
    float a = t.a * vTint.a;
    if (a < 0.004) discard;
    gl_FragColor = vec4(linearToOutputTexel(vec4(t.rgb / max(t.a, 1e-4) * vTint.rgb, 1.0)).rgb * a, a);
  }`;

const FLAT_VERT = /* glsl */ `
  attribute vec4 aTint;
  varying vec2 vUv;
  varying vec4 vTint;
  void main() {
    vUv = uv;
    vTint = aTint;
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  }`;

const GLOW_FRAG = /* glsl */ `
  varying vec2 vUv;
  varying vec4 vTint;
  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r2 = dot(p, p);
    float a = exp(-r2 * 3.0) * (1.0 - smoothstep(0.5, 1.0, r2)) * vTint.a;
    if (a < 0.002) discard;
    gl_FragColor = vec4(linearToOutputTexel(vec4(vTint.rgb, 1.0)).rgb * a, a); // premultiplied, after the colour change
  }`;

const SHADE_VERT = /* glsl */ `
  varying vec2 vLocal, vSize;
  void main() {
    vLocal = position.xz;
    vSize = vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[2].xyz));
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  }`;

const SHADE_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uStrength, uSpread;
  varying vec2 vLocal, vSize;
  ${SD_ROUND}
  void main() {
    vec2 p = vLocal * vSize;
    float d = sdRound(p, vSize * 0.5 - uSpread, 0.7);
    float a = (1.0 - smoothstep(-0.3, uSpread, d)) * uStrength;
    if (a < 0.002) discard;
    gl_FragColor = vec4(linearToOutputTexel(vec4(uColor, 1.0)).rgb * a, a);
  }`;

export type BillboardOpts = { grid: [number, number]; inset?: number; minPx?: number; maxBoost?: number };

const billboardUniforms = (o: BillboardOpts) => ({
  uMap: { value: null as THREE.Texture | null },
  uHasMap: { value: 0 },
  uGrid: { value: new THREE.Vector2(...o.grid) },
  uInset: { value: o.inset ?? 0 },
  uFocal: { value: 800 },
  uMinPx: { value: o.minPx ?? 0 },
  uMaxBoost: { value: o.maxBoost ?? 1 },
  uFade: { value: new THREE.Color("#888888") },
});

export function catMaterial(o: BillboardOpts) {
  return new THREE.ShaderMaterial({
    defines: { CAT: "" },
    uniforms: billboardUniforms(o),
    vertexShader: BILLBOARD_VERT,
    fragmentShader: CAT_FRAG,
    alphaToCoverage: true, // smooth edges with MSAA, and depth stays right between overlapping cats
  });
}

export function glyphMaterial(o: BillboardOpts) {
  return new THREE.ShaderMaterial({
    uniforms: billboardUniforms(o),
    vertexShader: BILLBOARD_VERT,
    fragmentShader: GLYPH_FRAG,
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
  });
}

// a halo facing the camera, or (flat) lying on the floor; additive on a dark floor, a soft wash on a light one
export function glowMaterial(flat: boolean) {
  return new THREE.ShaderMaterial({
    uniforms: billboardUniforms({ grid: [1, 1] }),
    vertexShader: flat ? FLAT_VERT : BILLBOARD_VERT,
    fragmentShader: GLOW_FRAG,
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
  });
}
export const setGlowBlend = (m: THREE.ShaderMaterial, dark: boolean) => {
  const b = dark ? THREE.AdditiveBlending : THREE.NormalBlending;
  if (m.blending !== b) (m.blending = b), (m.needsUpdate = true);
};

export function shadeMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color("#000000") }, uStrength: { value: 0.2 }, uSpread: { value: 0.7 } },
    vertexShader: SHADE_VERT,
    fragmentShader: SHADE_FRAG,
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
  });
}

// a unit quad for billboards (x/y in -0.5..0.5) and one lying flat on the floor (x/z)
export const quad = () => new THREE.PlaneGeometry(1, 1);
export const flatQuad = () => new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);

// an instanced attribute the scene rewrites (dynamic usage)
export function instanced(geo: THREE.BufferGeometry, name: string, size: number, count: number) {
  const a = new THREE.InstancedBufferAttribute(new Float32Array(count * size), size);
  a.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute(name, a);
  return a;
}
