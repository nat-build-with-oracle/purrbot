// The awaken scene's world: renderer, camera and bloom, the stars, the warp streaks, the rift, the sigil circle,
// the pillar of light and the lights. Built once per scene; runScene.ts animates it.
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { NOISE } from "./timeline";

export type World = ReturnType<typeof buildWorld>;

export function buildWorld(el: HTMLDivElement, gold: THREE.Color, violet: THREE.Color, coat: THREE.Color) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(innerWidth, innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  el.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#05040a");
  scene.fog = new THREE.FogExp2("#05040a", 0.03);
  const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 200);
  const look = new THREE.Vector3(0, 2.1, 0); // where the bot stands (its face centre)
  const portalAt = new THREE.Vector3(0, 7.2, -0.6);

  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.9, 0.55, 0.32);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  const add = <O extends THREE.Object3D>(o: O) => (scene.add(o), o);
  // the bot itself is drawn after bloom, in its own pass, so a light icon keeps its colours instead of turning white
  const faceScene = new THREE.Scene();
  const addFace = <O extends THREE.Object3D>(o: O) => (faceScene.add(o), o);
  const disposables: { dispose: () => void }[] = [];
  const keep = <D extends { dispose: () => void }>(x: D) => (disposables.push(x), x);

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

  // warp: streaks of light rushing out of the rift past the camera (crossing over from another dimension)
  const W = 520;
  const warpGeo = keep(new THREE.BufferGeometry());
  const warpPos = new Float32Array(W * 6);
  warpGeo.setAttribute("position", new THREE.BufferAttribute(warpPos, 3));
  const warpCol = new Float32Array(W * 6);
  const streaks = Array.from({ length: W }, (_, i) => {
    const a = Math.random() * Math.PI * 2, r = 0.6 + Math.random() * 7;
    const c = Math.random() < 0.35 ? violet : gold;
    warpCol.set([c.r * 0.2, c.g * 0.2, c.b * 0.2, c.r, c.g, c.b], i * 6);
    return { dir: new THREE.Vector3(Math.cos(a) * r * 1.3, Math.sin(a) * r * 0.9 - 3.5, 12 + Math.random() * 4), off: Math.random(), speed: 0.8 + Math.random() * 0.8 };
  });
  warpGeo.setAttribute("color", new THREE.BufferAttribute(warpCol, 3));
  const warpMat = keep(new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  add(new THREE.LineSegments(warpGeo, warpMat));

  // the rift in the sky: a swirling disc inside a burning ring
  const riftMat = keep(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uOpen: { value: 0 }, uGold: { value: gold }, uViolet: { value: violet } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `${NOISE}
        varying vec2 vUv; uniform float uTime, uOpen; uniform vec3 uGold, uViolet;
        void main(){
          vec2 p = (vUv - 0.5) * 2.0; float r = length(p); float a = atan(p.y, p.x);
          float R = uOpen;                                   // radius opens from 0 to 1
          float swirl = fbm(vec2(a * 2.0 + r * 6.0 - uTime * 3.0, r * 4.0 - uTime));
          float inside = smoothstep(R, R - 0.08, r);
          float rim = smoothstep(0.06, 0.0, abs(r - R)) * 1.6;
          float core = exp(-r * 4.0 / max(R, 0.01)) * inside;
          float arms = smoothstep(0.45, 0.75, fbm(vec2(a * 3.0 - uTime * 2.0 + r * 9.0, r * 3.0)));
          vec3 col = mix(uViolet * 0.6, uGold, arms) * inside * (0.06 + arms * 0.45) + uGold * rim * 0.9 + mix(uViolet, vec3(1.0), 0.5) * core * 0.25;
          gl_FragColor = vec4(col * step(0.001, R), 1.0);
        }`,
    }),
  );
  const rift = add(new THREE.Mesh(keep(new THREE.PlaneGeometry(6, 6)), riftMat));
  rift.position.copy(portalAt);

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
        // every edge is one screen pixel soft (fwidth): hard step() edges and sub-pixel lines shimmered as the
        // circle turned, seen from a low angle (the "blinking" after the light came down)
        float aaLine(float dist, float w, float px){ return (1.0 - smoothstep(w, w + px, dist)) * clamp(w / px + 0.35, 0.0, 1.0); }
        float ring(float r, float at, float w){ return aaLine(abs(r - at), w, fwidth(r) * 1.5); }
        void main(){
          vec2 p = (vUv - 0.5) * 2.0; float r = length(p); float a = atan(p.y, p.x);
          float da = (fwidth(p.x) + fwidth(p.y)) / max(r, 1e-3); // angle change per pixel (fwidth(atan) jumps at the seam)
          float aw = da * 1.5 + 1e-4;
          float sweep = smoothstep(-aw, aw, uDraw * 6.28318 - (a + 3.14159));
          float rot = a + uTime * 0.2, rot2 = a - uTime * 0.3;
          float v = ring(r, 0.92, 0.012) + ring(r, 0.86, 0.006) + ring(r, 0.58, 0.01) + ring(r, 0.30, 0.008);
          float dash = fract(rot2 * 12.0 / 6.28318);
          float dw = da * 12.0 / 6.28318 * 1.5 + 1e-4;
          v += ring(r, 0.72, 0.004) * smoothstep(0.5 - dw, 0.5 + dw, dash) * (1.0 - smoothstep(1.0 - dw, 1.0, dash));
          float tk = abs(fract(rot * 24.0 / 6.28318) - 0.5);
          float tw = da * 24.0 / 6.28318 * 1.5 + 1e-4;
          v += (1.0 - smoothstep(0.06, 0.06 + tw, tk)) * smoothstep(0.86 - fwidth(r), 0.86, r) * (1.0 - smoothstep(0.92, 0.92 + fwidth(r), r)) * 0.6;
          for (int k = 0; k < 6; k++) {
            float ang = float(k) * 1.0472 + uTime * 0.2;
            vec2 d = vec2(cos(ang), sin(ang));
            float dl = abs(dot(p, vec2(-d.y, d.x)) - 0.29);
            v += aaLine(dl, 0.006, fwidth(dl) * 1.5) * (1.0 - smoothstep(0.58, 0.58 + fwidth(r), r)) * 0.8;
          }
          v += smoothstep(0.55, 0.72, noise(vec2(rot * 18.0, 3.0))) * ring(r, 0.79, 0.035) * 0.55;  // rune band, soft threshold
          float glow = exp(-r * 3.2) * (0.25 + uPower * 1.6);
          float cracks = smoothstep(0.75, 0.95, fbm(p * 6.0 + uTime * 0.2)) * uPower * step(r, 0.95);
          vec3 col = mix(uColor, uCoat, 0.25) * (v * sweep * (0.45 + uPower * 1.4) + cracks * 0.9) + uColor * glow * 0.5;
          gl_FragColor = vec4(col * smoothstep(1.0, 0.94, r), 1.0);
        }`,
    }),
  );
  const sigil = add(new THREE.Mesh(keep(new THREE.PlaneGeometry(9, 9)), sigilMat));
  sigil.rotation.x = -Math.PI / 2;
  sigil.position.y = 0.01;

  // pillar of light from the rift to the circle
  const beamMat = keep(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uDrop: { value: 0 }, uI: { value: 0 }, uColor: { value: gold } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `${NOISE}
        varying vec2 vUv; uniform float uTime, uDrop, uI; uniform vec3 uColor;
        void main(){
          float h = vUv.y;
          float reach = smoothstep(1.0 - uDrop - 0.04, 1.0 - uDrop + 0.04, h);
          float streaks = fbm(vec2(vUv.x * 18.0, h * 3.0 + uTime * 2.6));
          float edge = pow(1.0 - abs(vUv.x - 0.5) * 2.0, 0.5);
          gl_FragColor = vec4(mix(uColor, vec3(1.0), 0.35) * reach * (0.10 + streaks * 0.30) * edge * uI, 1.0);
        }`,
    }),
  );
  const beam = add(new THREE.Mesh(keep(new THREE.CylinderGeometry(0.55, 0.8, portalAt.y, 48, 1, true)), beamMat));
  beam.position.set(0, portalAt.y / 2, portalAt.z / 2);

  add(new THREE.AmbientLight("#ffffff", 0.3));
  const coreLight = add(new THREE.PointLight(gold, 0, 14, 1.6));
  coreLight.position.copy(look);

  return { renderer, scene, camera, look, portalAt, composer, bloom, add, faceScene, addFace, disposables, keep, dot, starMat, W, warpGeo, warpPos, streaks, warpMat, riftMat, rift, sigilMat, beamMat, coreLight };
}
