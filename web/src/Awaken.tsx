// Awaken: a full-screen scene for a bot's birth, the way a hero descends in a game cutscene.
//   0.0s  a sigil circle draws itself on the ground, stars come out
//   0.6s  a pillar of light comes down from the sky onto the circle
//   1.4s  crystal shards spiral down the pillar and lock together into a core (the transformation)
//   2.8s  the core charges: lightning, the circle burns brighter, the camera shakes
//   3.6s  burst: white flash, shockwaves along the ground, a fountain of sparks
//   3.7s  the bot appears out of the light inside a rising aura, and its name is written over it
// Three.js with bloom; the sound is synthesised with Web Audio (no files). Click or Enter continues
// once the bot has appeared; Esc skips at any time. With reduced motion the scene jumps to the end.
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { coatFor } from "./cat";

const T = { circle: 0, beam: 0.6, shards: 1.4, charge: 2.8, burst: 3.6, reveal: 3.7, title: 4.3, ready: 4.8 };
const clamp = (x: number) => Math.min(1, Math.max(0, x));
const span = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
const easeOut = (x: number) => 1 - (1 - x) ** 3;
const easeBack = (x: number) => 1 + 2.2 * (x - 1) ** 3 + 1.2 * (x - 1) ** 2;

const NOISE = /* glsl */ `
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
  }
  float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; } return v; }
`;

// The bot's face as a texture: its own icon when it has one, else its cat drawn large.
async function faceTexture(icon: string | undefined, folder: string): Promise<THREE.Texture> {
  const coat = coatFor(folder);
  // the same cat as cat.tsx, as a plain SVG string
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40" width="512" height="512"><path d="M6 35V13.5L4.5 4.5l9 6h13l9-6L34 13.5V35a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3Z" fill="${coat}"/><ellipse cx="14.5" cy="23" rx="2.4" ry="3" fill="#161210"/><ellipse cx="25.5" cy="23" rx="2.4" ry="3" fill="#161210"/><circle cx="15.3" cy="22" r=".9" fill="#fff" opacity=".85"/><circle cx="26.3" cy="22" r=".9" fill="#fff" opacity=".85"/><path d="M18.6 28.2h2.8L20 29.8Z" fill="#161210" opacity=".75"/></svg>`;
  const src = icon ?? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.src = src;
  await img.decode().catch(() => {});
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const g = c.getContext("2d")!;
  g.save();
  g.beginPath();
  g.roundRect(16, 16, 480, 480, 120);
  g.clip();
  g.drawImage(img, 16, 16, 480, 480);
  g.restore();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Synthesised score: a rumble and a rising chord under the descent, a boom at the burst, shimmer after.
function playScore() {
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AC) return () => {};
  const ac = new AC();
  const out = score(ac);
  return () => {
    out.gain.setTargetAtTime(0, ac.currentTime, 0.15);
    setTimeout(() => ac.close().catch(() => {}), 600);
  };
}

// The score itself, on any audio context (live, or offline to render it to a file for a video).
function score(ac: BaseAudioContext) {
  const out = ac.createGain();
  out.gain.value = 0.32;
  out.connect(ac.destination);
  const now = ac.currentTime;
  const noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  // rumble
  const rumble = ac.createBufferSource();
  rumble.buffer = noiseBuf;
  rumble.loop = true;
  const lp = ac.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.setValueAtTime(90, now);
  lp.frequency.exponentialRampToValueAtTime(900, now + T.burst);
  const rg = ac.createGain();
  rg.gain.setValueAtTime(0.0001, now);
  rg.gain.exponentialRampToValueAtTime(0.9, now + T.burst - 0.05);
  rg.gain.exponentialRampToValueAtTime(0.0001, now + T.burst + 0.4);
  rumble.connect(lp).connect(rg).connect(out);
  rumble.start(now);
  rumble.stop(now + T.burst + 0.5);
  // rising chord (detuned saws through an opening filter)
  const chordF = ac.createBiquadFilter();
  chordF.type = "lowpass";
  chordF.frequency.setValueAtTime(200, now);
  chordF.frequency.exponentialRampToValueAtTime(4000, now + T.burst);
  const cg = ac.createGain();
  cg.gain.setValueAtTime(0.0001, now);
  cg.gain.exponentialRampToValueAtTime(0.18, now + T.burst);
  cg.gain.exponentialRampToValueAtTime(0.06, now + T.burst + 1.5);
  cg.gain.exponentialRampToValueAtTime(0.0001, now + T.burst + 4);
  chordF.connect(cg).connect(out);
  for (const [f, det] of [[110, -8], [110, 7], [164.8, 0], [220, -5], [277.2, 6], [329.6, 0]]) {
    const o = ac.createOscillator();
    o.type = "sawtooth";
    o.frequency.setValueAtTime(f / 2, now);
    o.frequency.exponentialRampToValueAtTime(f, now + T.burst);
    o.detune.value = det;
    o.connect(chordF);
    o.start(now);
    o.stop(now + T.burst + 4.2);
  }
  // boom
  const boom = ac.createOscillator();
  boom.type = "sine";
  boom.frequency.setValueAtTime(140, now + T.burst);
  boom.frequency.exponentialRampToValueAtTime(32, now + T.burst + 1.2);
  const bg = ac.createGain();
  bg.gain.setValueAtTime(0.0001, now);
  bg.gain.setValueAtTime(1.1, now + T.burst);
  bg.gain.exponentialRampToValueAtTime(0.0001, now + T.burst + 1.6);
  boom.connect(bg).connect(out);
  boom.start(now + T.burst);
  boom.stop(now + T.burst + 1.7);
  const crack = ac.createBufferSource();
  crack.buffer = noiseBuf;
  const kg = ac.createGain();
  kg.gain.setValueAtTime(0.0001, now);
  kg.gain.setValueAtTime(0.7, now + T.burst);
  kg.gain.exponentialRampToValueAtTime(0.0001, now + T.burst + 0.7);
  crack.connect(kg).connect(out);
  crack.start(now + T.burst);
  // shimmer
  for (let i = 0; i < 7; i++) {
    const o = ac.createOscillator();
    o.type = "triangle";
    o.frequency.value = 880 * 2 ** ([0, 4, 7, 11, 12, 16, 19][i] / 12);
    const g = ac.createGain();
    const t0 = now + T.reveal + i * 0.09;
    g.gain.setValueAtTime(0.0001, now);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.05, t0 + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.8);
    o.connect(g).connect(out);
    o.start(t0);
    o.stop(t0 + 1.9);
  }
  return out;
}

// For recording a video of the scene: the score rendered offline as a 16-bit mono WAV, base64.
export async function scoreWav(seconds = 9): Promise<string> {
  const rate = 44100;
  const ac = new OfflineAudioContext(1, rate * seconds, rate);
  score(ac);
  const buf = await ac.startRendering();
  const pcm = buf.getChannelData(0);
  const bytes = new DataView(new ArrayBuffer(44 + pcm.length * 2));
  const str = (o: number, s: string) => [...s].forEach((c, i) => bytes.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF"); bytes.setUint32(4, 36 + pcm.length * 2, true); str(8, "WAVE"); str(12, "fmt ");
  bytes.setUint32(16, 16, true); bytes.setUint16(20, 1, true); bytes.setUint16(22, 1, true);
  bytes.setUint32(24, rate, true); bytes.setUint32(28, rate * 2, true); bytes.setUint16(32, 2, true); bytes.setUint16(34, 16, true);
  str(36, "data"); bytes.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) bytes.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 0x7fff, true);
  let bin = "";
  const u8 = new Uint8Array(bytes.buffer);
  for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode(...u8.subarray(i, i + 0x8000));
  return btoa(bin);
}

export function AwakenScene({
  name,
  title,
  folder,
  icon,
  canFinish,
  onFinish,
  onSkip,
  at,
}: {
  name: string;
  title?: string;
  folder: string;
  icon?: string;
  canFinish: boolean; // the bot exists on disk (the create request came back)
  onFinish: () => void;
  onSkip: () => void;
  at?: number; // freeze the scene at this second (for screenshots of a frame)
}) {
  const host = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState<"run" | "title" | "ready">("run");
  const [flash, setFlash] = useState(false);
  const finish = useRef(onFinish);
  finish.current = onFinish;
  const skip = useRef(onSkip);
  skip.current = onSkip;
  const ok = useRef(canFinish);
  ok.current = canFinish;
  const stageRef = useRef(stage);
  stageRef.current = stage;

  useEffect(() => {
    const el = host.current!;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const gold = new THREE.Color("#ffcf4a");
    const coat = new THREE.Color(coatFor(folder));
    let disposed = false;
    let raf = 0;
    const stopScore = at !== undefined || location.hash.includes("rec=1") ? () => {} : playScore();

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(innerWidth, innerHeight);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#05040a");
    scene.fog = new THREE.FogExp2("#05040a", 0.035);
    const camera = new THREE.PerspectiveCamera(48, innerWidth / innerHeight, 0.1, 200);
    const look = new THREE.Vector3(0, 1.7, 0);

    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.9, 0.55, 0.32);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());

    const add = <T extends THREE.Object3D>(o: T) => (scene.add(o), o);
    const disposables: { dispose: () => void }[] = [];
    const keep = <T extends { dispose: () => void }>(x: T) => (disposables.push(x), x);

    // a soft round dot, so sparks and stars are not squares
    const dotCanvas = document.createElement("canvas");
    dotCanvas.width = dotCanvas.height = 64;
    const dg = dotCanvas.getContext("2d")!;
    const grad = dg.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, "rgba(255,255,255,1)");
    grad.addColorStop(0.35, "rgba(255,255,255,0.55)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    dg.fillStyle = grad;
    dg.fillRect(0, 0, 64, 64);
    const dot = keep(new THREE.CanvasTexture(dotCanvas));

    // stars
    const starGeo = keep(new THREE.BufferGeometry());
    const starPos = new Float32Array(2400 * 3);
    for (let i = 0; i < 2400; i++) {
      const r = 40 + Math.random() * 60, th = Math.random() * Math.PI * 2, ph = Math.acos(Math.random() * 1.6 - 0.6);
      starPos.set([r * Math.sin(ph) * Math.cos(th), r * Math.cos(ph), r * Math.sin(ph) * Math.sin(th)], i * 3);
    }
    starGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
    const starMat = keep(new THREE.PointsMaterial({ color: "#cfd8ff", size: 0.35, map: dot, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
    add(new THREE.Points(starGeo, starMat));

    // sigil circle on the ground
    const sigilMat = keep(
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: { uTime: { value: 0 }, uDraw: { value: 0 }, uPower: { value: 0 }, uColor: { value: gold }, uCoat: { value: coat } },
        vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
        fragmentShader: `${NOISE}
          varying vec2 vUv; uniform float uTime, uDraw, uPower; uniform vec3 uColor, uCoat;
          float ring(float r, float at, float w){ return smoothstep(w, 0.0, abs(r - at)); }
          void main(){
            vec2 p = (vUv - 0.5) * 2.0; float r = length(p); float a = atan(p.y, p.x);
            float sweep = step((a + 3.14159) / 6.28318, uDraw);            // the circle draws itself around
            float rot = a + uTime * 0.25, rot2 = a - uTime * 0.4;
            float v = ring(r, 0.92, 0.012) + ring(r, 0.86, 0.006) + ring(r, 0.58, 0.01) + ring(r, 0.30, 0.008);
            v += ring(r, 0.72, 0.004) * step(0.5, fract(rot2 * 12.0 / 6.28318));          // dashed ring
            v += smoothstep(0.012, 0.0, abs(fract(rot * 24.0 / 6.28318) - 0.5) * 0.12) * step(0.86, r) * step(r, 0.92); // ticks
            // hexagram between the inner rings
            for (int k = 0; k < 6; k++) {
              float ang = float(k) * 1.0472 + uTime * 0.25;
              vec2 d = vec2(cos(ang), sin(ang));
              float line = abs(dot(p, vec2(-d.y, d.x)) - 0.5 * 0.58) ;
              v += smoothstep(0.01, 0.0, line) * step(r, 0.58) * 0.8;
            }
            float glyph = step(0.62, noise(vec2(rot * 18.0, 3.0))) * ring(r, 0.79, 0.035) * 0.55;  // rune band
            v += glyph;
            float glow = exp(-r * 3.2) * (0.25 + uPower * 1.6);
            float cracks = smoothstep(0.75, 0.95, fbm(p * 6.0 + uTime * 0.2)) * uPower * step(r, 0.95);
            vec3 col = mix(uColor, uCoat, 0.25) * (v * sweep * (0.45 + uPower * 1.4) + cracks * 0.9) + uColor * glow * 0.5;
            float fade = smoothstep(1.0, 0.94, r);
            gl_FragColor = vec4(col * fade, 1.0);
          }`,
      }),
    );
    const sigil = add(new THREE.Mesh(keep(new THREE.PlaneGeometry(9, 9)), sigilMat));
    sigil.rotation.x = -Math.PI / 2;
    sigil.position.y = 0.01;

    // pillar of light from the sky
    const beamMat = keep(
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: { uTime: { value: 0 }, uDrop: { value: 0 }, uI: { value: 0 }, uColor: { value: gold } },
        vertexShader: `varying vec2 vUv; varying float vY; void main(){ vUv = uv; vY = position.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
        fragmentShader: `${NOISE}
          varying vec2 vUv; varying float vY; uniform float uTime, uDrop, uI; uniform vec3 uColor;
          void main(){
            float h = vUv.y;                                   // 0 bottom .. 1 top
            float reach = smoothstep(1.0 - uDrop - 0.04, 1.0 - uDrop + 0.04, h); // comes down from the top
            float streaks = fbm(vec2(vUv.x * 18.0, h * 3.0 + uTime * 2.6));
            float edge = pow(1.0 - abs(vUv.x - 0.5) * 2.0, 0.5);
            float a = reach * (0.10 + streaks * 0.30) * edge * uI;
            gl_FragColor = vec4(mix(uColor, vec3(1.0), 0.35) * a, 1.0);
          }`,
      }),
    );
    const beam = add(new THREE.Mesh(keep(new THREE.CylinderGeometry(0.55, 0.85, 34, 48, 1, true)), beamMat));
    beam.position.y = 17;

    // shards that spiral down and lock into the core
    const shardGeo = keep(new THREE.OctahedronGeometry(0.16, 0));
    shardGeo.scale(0.6, 1.8, 0.6);
    const shardMat = keep(new THREE.MeshStandardMaterial({ color: "#fff3c4", emissive: gold, emissiveIntensity: 2.2, metalness: 0.6, roughness: 0.2 }));
    const shards = Array.from({ length: 30 }, (_, i) => {
      const m = add(new THREE.Mesh(shardGeo, shardMat));
      const phi = Math.acos(1 - (2 * (i + 0.5)) / 30), th = Math.PI * (1 + Math.sqrt(5)) * i;
      const target = new THREE.Vector3(Math.sin(phi) * Math.cos(th), Math.cos(phi), Math.sin(phi) * Math.sin(th)).multiplyScalar(0.62).add(new THREE.Vector3(0, 1.7, 0));
      return { m, target, delay: (i / 30) * 0.7, angle: (i / 30) * Math.PI * 6, spin: new THREE.Vector3(Math.random(), Math.random(), Math.random()) };
    });
    add(new THREE.AmbientLight("#ffffff", 0.3));
    const coreLight = add(new THREE.PointLight(gold, 0, 14, 1.6));
    coreLight.position.copy(look);

    const core = add(new THREE.Mesh(keep(new THREE.IcosahedronGeometry(0.42, 1)), keep(new THREE.MeshBasicMaterial({ color: "#fff7dc", transparent: true, opacity: 0 }))));
    core.position.copy(look);

    // lightning
    const boltGeo = keep(new THREE.BufferGeometry());
    const boltPos = new Float32Array(8 * 12 * 2 * 3);
    boltGeo.setAttribute("position", new THREE.BufferAttribute(boltPos, 3));
    const boltMat = keep(new THREE.LineBasicMaterial({ color: "#fff1b8", transparent: true, opacity: 0, blending: THREE.AdditiveBlending }));
    add(new THREE.LineSegments(boltGeo, boltMat));
    const strike = () => {
      let k = 0;
      for (let b = 0; b < 8; b++) {
        const dir = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.9 - 0.45, Math.random() - 0.5).normalize();
        let p = look.clone();
        for (let s = 0; s < 12; s++) {
          const q = p.clone().addScaledVector(dir, 0.22).add(new THREE.Vector3((Math.random() - 0.5) * 0.25, (Math.random() - 0.5) * 0.25, (Math.random() - 0.5) * 0.25));
          boltPos.set([p.x, p.y, p.z, q.x, q.y, q.z], k);
          k += 6;
          p = q;
        }
      }
      boltGeo.attributes.position.needsUpdate = true;
    };

    // shockwaves along the ground
    const waves = [0, 0.18, 0.4].map((delay) => {
      const mat = keep(new THREE.MeshBasicMaterial({ color: gold, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false }));
      const m = add(new THREE.Mesh(keep(new THREE.RingGeometry(0.92, 1, 128)), mat));
      m.rotation.x = -Math.PI / 2;
      m.position.y = 0.03;
      return { m, mat, delay };
    });

    // sparks
    const N = 1800;
    const sparkGeo = keep(new THREE.BufferGeometry());
    const sp = new Float32Array(N * 3), sv = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      sp.set([look.x, look.y, look.z], i * 3);
      const dir = new THREE.Vector3(Math.random() - 0.5, Math.random() * 1.2 - 0.25, Math.random() - 0.5).normalize().multiplyScalar(3 + Math.random() * 9);
      sv.set([dir.x, dir.y, dir.z], i * 3);
    }
    sparkGeo.setAttribute("position", new THREE.BufferAttribute(sp, 3));
    const sparkMat = keep(new THREE.PointsMaterial({ color: "#ffd56a", size: 0.16, map: dot, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    add(new THREE.Points(sparkGeo, sparkMat));

    // aura flames around the bot
    const auraMat = keep(
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: { uTime: { value: 0 }, uI: { value: 0 }, uColor: { value: gold }, uCoat: { value: coat } },
        vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
        fragmentShader: `${NOISE}
          varying vec2 vUv; uniform float uTime, uI; uniform vec3 uColor, uCoat;
          void main(){
            float h = vUv.y;
            float n = fbm(vec2(vUv.x * 10.0, h * 2.5 - uTime * 2.2));
            float flame = smoothstep(0.25, 0.9, n + (1.0 - h) * 0.55 - h * 0.35);
            vec3 col = mix(uColor, mix(uCoat, vec3(1.0), 0.3), h * 0.6);
            gl_FragColor = vec4(col * flame * (1.0 - h) * uI * 0.55, 1.0);
          }`,
      }),
    );
    auraMat.side = THREE.BackSide; // only the far wall: flames rise behind the bot, never over its face
    const aura = add(new THREE.Mesh(keep(new THREE.CylinderGeometry(0.9, 1.5, 4.2, 64, 1, true)), auraMat));
    aura.position.y = 1.9;

    // the bot
    const faceMat = keep(new THREE.SpriteMaterial({ transparent: true, opacity: 0, depthWrite: false, depthTest: false, toneMapped: false, color: new THREE.Color(0.82, 0.82, 0.82) }));
    const face = add(new THREE.Sprite(faceMat));
    face.position.copy(look);
    face.scale.setScalar(0.001);
    face.renderOrder = 10;
    faceTexture(icon, folder).then((tex) => {
      if (disposed) return tex.dispose();
      keep(tex);
      faceMat.map = tex;
      faceMat.needsUpdate = true;
    });

    const resize = () => {
      renderer.setSize(innerWidth, innerHeight);
      composer.setSize(innerWidth, innerHeight);
      camera.aspect = innerWidth / innerHeight;
      camera.updateProjectionMatrix();
    };
    addEventListener("resize", resize);

    const start = performance.now(); // the user pressed Awaken, so it plays; reduced motion only drops the shake
    let last = start, lastStrike = 0, flashed = false;
    const tick = (now: number) => {
      if (disposed) return;
      const rec = (window as unknown as { __awakenT?: number }).__awakenT; // set by a recorder, frame by frame
      const t = rec ?? at ?? (now - start) / 1000;
      const dt = rec !== undefined ? 1 / 30 : Math.min(0.05, (now - last) / 1000);
      last = now;

      // camera: starts low looking up at the falling light, cranes up and pushes in for the reveal
      const crane = easeOut(span(t, 0, T.burst));
      const push = easeOut(span(t, T.burst, T.burst + 2.2));
      camera.position.set(Math.sin(t * 0.12) * 1.2, 0.6 + crane * 1.3 + push * 0.2, 10.5 - crane * 2.2 - push * 1.6);
      const shake = reduced ? 0 : span(t, T.charge, T.burst) * 0.08 + (t > T.burst ? Math.max(0, 0.22 - (t - T.burst) * 0.3) : 0);
      camera.position.x += (Math.random() - 0.5) * shake;
      camera.position.y += (Math.random() - 0.5) * shake;
      camera.lookAt(look.x, look.y + (1 - crane) * 1.6, look.z);

      starMat.opacity = span(t, 0, 1.5) * 0.9;
      sigilMat.uniforms.uTime.value = t;
      sigilMat.uniforms.uDraw.value = easeOut(span(t, T.circle, T.circle + 1.4));
      sigilMat.uniforms.uPower.value = 0.25 * span(t, 0, 1.4) + 0.75 * span(t, T.charge, T.burst) - (t > T.burst ? Math.min(0.45, (t - T.burst) * 0.3) : 0);

      beamMat.uniforms.uTime.value = t;
      beamMat.uniforms.uDrop.value = easeOut(span(t, T.beam, T.beam + 1.3));
      beamMat.uniforms.uI.value = span(t, T.beam, T.beam + 0.3) * (t < T.burst ? 1 + span(t, T.charge, T.burst) : Math.max(0.15, 1 - (t - T.burst) * 0.9));

      for (const s of shards) {
        const k = span(t, T.shards + s.delay, T.shards + s.delay + 1.0);
        const r = (1 - k) * 2.6 + 0.0001;
        const ang = s.angle + k * 5;
        const from = new THREE.Vector3(Math.cos(ang) * r, 9 - k * 9, Math.sin(ang) * r).add(look);
        s.m.position.lerpVectors(from, s.target, easeBack(k));
        s.m.visible = t > T.shards + s.delay && t < T.burst;
        s.m.lookAt(look);
        s.m.rotateX(Math.PI / 2 + (1 - k) * s.spin.x * 8);
        const hum = 1 + Math.sin(t * 40 + s.angle) * 0.06 * span(t, T.charge, T.burst);
        s.m.scale.setScalar(hum);
      }
      const charge = span(t, T.charge, T.burst);
      core.material.opacity = span(t, T.shards + 1.4, T.charge) * 0.9 * (t < T.burst + 0.3 ? 1 : 0);
      core.scale.setScalar(0.6 + charge * 0.8 + Math.sin(t * 30) * 0.04 * charge);
      core.rotation.y += dt * (1 + charge * 12);
      coreLight.intensity = span(t, T.shards, T.charge) * 3 + charge * 10 + (t > T.burst ? Math.max(0, 20 - (t - T.burst) * 18) : 0);

      if (t > T.charge && t < T.burst && now - lastStrike > 55) {
        strike();
        lastStrike = now;
      }
      boltMat.opacity = t > T.charge && t < T.burst ? 0.55 + Math.random() * 0.45 : 0;

      if (t >= T.burst && !flashed) {
        flashed = true;
        setFlash(true);
        setTimeout(() => setFlash(false), 700);
      }
      for (const w of waves) {
        const k = span(t, T.burst + w.delay, T.burst + w.delay + 1.6);
        w.m.scale.setScalar(0.4 + easeOut(k) * 9);
        w.mat.opacity = k > 0 && k < 1 ? (1 - k) * 0.9 : 0;
      }
      if (t > T.burst) {
        const pos = sparkGeo.attributes.position.array as Float32Array;
        for (let i = 0; i < N; i++) {
          sv[i * 3 + 1] -= 4.5 * dt;
          for (let j = 0; j < 3; j++) {
            sv[i * 3 + j] *= 1 - 1.2 * dt;
            pos[i * 3 + j] += sv[i * 3 + j] * dt;
          }
          if (pos[i * 3 + 1] < 0.02) {
            pos[i * 3 + 1] = 0.02;
            sv[i * 3 + 1] *= -0.3;
          }
        }
        sparkGeo.attributes.position.needsUpdate = true;
        sparkMat.opacity = Math.max(0, 1 - (t - T.burst) / 3.2);
      }

      const rev = span(t, T.reveal, T.reveal + 0.9);
      faceMat.opacity = rev;
      face.scale.setScalar(0.001 + easeBack(rev) * 2.3);
      face.position.y = look.y + 0.15 + Math.sin(t * 1.6) * 0.06 * rev;
      auraMat.uniforms.uTime.value = t;
      auraMat.uniforms.uI.value = span(t, T.burst, T.burst + 0.6) * (0.75 + Math.sin(t * 9) * 0.08);
      bloom.strength = 0.8 + charge * 0.5 + (t > T.burst ? Math.max(0, 1.2 - (t - T.burst) * 1.2) : 0);

      if (t > T.title && stageRef.current === "run") setStage("title");
      if (t > T.ready && stageRef.current === "title") setStage("ready");
      composer.render(dt);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      removeEventListener("resize", resize);
      stopScore();
      for (const d of disposables) d.dispose();
      composer.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [folder, icon, at]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") skip.current();
      else if ((e.key === "Enter" || e.key === " ") && stageRef.current === "ready" && ok.current) finish.current();
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, []);

  const ready = stage === "ready" && canFinish;
  return (
    <div
      className={`fixed inset-0 z-[100] bg-[#05040a] ${ready ? "cursor-pointer" : ""}`}
      onClick={() => ready && onFinish()}
      role="dialog"
      aria-label={`Awakening ${name}`}
    >
      <div ref={host} className="absolute inset-0" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[42vh] bg-[linear-gradient(to_top,rgb(5_4_10/0.85),transparent)] transition-opacity duration-700" style={{ opacity: stage === "run" ? 0 : 1 }} />
      <div className="pointer-events-none absolute inset-0 bg-white transition-opacity duration-700 ease-out" style={{ opacity: flash ? 0.9 : 0 }} />
      {stage !== "run" && (
        <div className="pointer-events-none absolute inset-x-0 bottom-[13vh] flex flex-col items-center text-center text-[#fff6dc]">
          <p className="animate-[aw-fade_600ms_ease-out_both] text-[13px] font-semibold tracking-[0.5em] text-[#ffcf4a] uppercase">Awakened</p>
          <h2 className="mt-3 animate-[aw-title_900ms_cubic-bezier(.2,.8,.2,1)_both] text-[clamp(40px,7vw,88px)] leading-none font-bold drop-shadow-[0_0_24px_rgb(255_207_74/0.6)]">
            {name}
          </h2>
          {title && <p className="mt-4 animate-[aw-fade_900ms_300ms_ease-out_both] text-[17px] text-[#f3e3b5]/85">{title}</p>}
        </div>
      )}
      <div className="absolute inset-x-0 bottom-6 flex justify-center gap-3 text-[12.5px] text-white/55">
        {ready ? (
          <span className="animate-[aw-fade_500ms_ease-out_both] rounded-full border border-white/20 px-4 py-1.5 text-white/85">Click or press Enter to meet {name}</span>
        ) : stage === "ready" ? (
          <span>Writing the bot's folder…</span>
        ) : null}
        <button
          type="button"
          onClick={(e) => (e.stopPropagation(), onSkip())}
          className="rounded-full px-3 py-1.5 hover:bg-white/10 hover:text-white"
        >
          Esc to skip
        </button>
      </div>
    </div>
  );
}

