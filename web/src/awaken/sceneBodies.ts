// The awaken scene's bodies and effects: the bot's face in pieces (one body per bot on a turning ring), lightning,
// shockwaves, sparks and embers, the aura, light rays, pulse rings and star glints. runScene.ts animates them.
import * as THREE from "three";
import type { MutableRefObject } from "react";
import { faceTexture } from "./faceTexture";
import type { World } from "./sceneWorld";
import { NOISE } from "./timeline";

export function buildBodies(
  { renderer, look, portalAt, add, addFace, disposables, keep, dot }: World,
  { bodies, icon, folder, gold, coat, dragged, life }: {
    bodies?: { icon?: string; folder: string }[];
    icon?: string;
    folder: string;
    gold: THREE.Color;
    coat: THREE.Color;
    dragged: MutableRefObject<boolean>;
    life: { disposed: boolean };
  },
) {
  // the body: the bot's face cut into pieces that come through the rift and lock together.
  // Awaken all: one body per bot, standing on a ring around the beam, all assembling at the same time
  const BODIES = bodies && bodies.length > 1 ? bodies : [{ icon, folder }];
  const NB = BODIES.length;
  const RING = NB > 1 ? 1.6 + 0.42 * NB : 0;
  const G = NB > 1 ? 5 : 8, SIZE = NB > 1 ? Math.max(0.75, 2.1 * Math.min(0.7, 2.6 / Math.sqrt(NB) / 2.1)) : 2.1;
  const centers = BODIES.map(() => look.clone());
  // the ring turns: a slow drift, and a mouse / finger drag spins it (Nat: "เอาเมาส์ลาก แล้วหมุนน้องที่ลอยๆ"), with a
  // little momentum after letting go
  const ring = { spin: 0, spinV: 0, dragX: null as number | null }; // spin, its momentum, and the drag in progress
  const placeRing = () => {
    if (NB === 1) return;
    BODIES.forEach((_, b) => {
      const a = (b / NB) * Math.PI * 2 + Math.PI / 2 + ring.spin; // the first bot faces the camera
      centers[b].set(Math.cos(a) * RING, look.y + 0.45, Math.sin(a) * RING); // above the title line
    });
  };
  placeRing();
  const down = (e: PointerEvent) => ((ring.dragX = e.clientX), (dragged.current = false));
  const move = (e: PointerEvent) => {
    if (ring.dragX === null || NB === 1) return;
    const dx = e.clientX - ring.dragX;
    ring.dragX = e.clientX;
    if (Math.abs(dx) > 0) dragged.current = true;
    ring.spin += dx * 0.008;
    ring.spinV = dx * 0.008 * 60;
  };
  const release = () => (ring.dragX = null);
  renderer.domElement.addEventListener("pointerdown", down);
  addEventListener("pointermove", move);
  addEventListener("pointerup", release);
  disposables.push({ dispose: () => (renderer.domElement.removeEventListener("pointerdown", down), removeEventListener("pointermove", move), removeEventListener("pointerup", release)) });
  type Piece = { m: THREE.Mesh; mat: THREE.MeshBasicMaterial; ox: number; oy: number; delay: number; from: THREE.Vector3; spin: THREE.Quaternion; ang: number; c: THREE.Vector3 };
  const pieces: Piece[] = [];
  const faces = BODIES.map((_, b) => {
    const mat = keep(new THREE.SpriteMaterial({ transparent: true, opacity: 0, depthWrite: false, depthTest: false, toneMapped: false, color: new THREE.Color(1, 1, 1) }));
    const sp = addFace(new THREE.Sprite(mat));
    sp.position.copy(centers[b]);
    sp.scale.setScalar(SIZE);
    sp.renderOrder = 10;
    return { sp, mat };
  });
  BODIES.forEach((body, b) => faceTexture(body.icon, body.folder).then((tex) => {
    if (life.disposed) return tex.dispose();
    keep(tex);
    faces[b].mat.map = tex;
    faces[b].mat.needsUpdate = true;
    const cell = SIZE / G, mid = (G - 1) / 2;
    const geo = keep(new THREE.PlaneGeometry(cell * 1.02, cell * 1.02));
    // centre first, edges last: the body builds outward from the heart
    const order = [...Array(G * G).keys()].sort((a, c) => Math.hypot((a % G) - mid, Math.floor(a / G) - mid) - Math.hypot((c % G) - mid, Math.floor(c / G) - mid));
    order.forEach((idx, n) => {
      const gx = idx % G, gy = Math.floor(idx / G);
      const t = tex.clone();
      t.needsUpdate = true;
      t.repeat.set(1 / G, 1 / G);
      t.offset.set(gx / G, 1 - (gy + 1) / G);
      keep(t);
      const mat = keep(new THREE.MeshBasicMaterial({ map: t, transparent: true, opacity: 0, toneMapped: false, depthWrite: false, depthTest: false, side: THREE.FrontSide }));
      const m = addFace(new THREE.Mesh(geo, mat));
      m.renderOrder = 9;
      // a turn in the screen plane plus a small tilt: never edge-on, never flipped (full 3-axis spins strobed)
      const spin = new THREE.Quaternion().setFromEuler(new THREE.Euler((Math.random() - 0.5) * 0.9, (Math.random() - 0.5) * 0.9, (Math.random() - 0.5) * 5));
      pieces.push({
        m, mat, spin, ang: Math.random() * Math.PI * 2, c: centers[b],
        ox: (gx + 0.5) * cell - SIZE / 2, oy: SIZE / 2 - (gy + 0.5) * cell,
        delay: (n / (G * G)) * 1.1 + (NB > 1 ? (b / NB) * 0.25 : 0),
        from: portalAt.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 0.3, (Math.random() - 0.5) * 1.2)),
      });
    });
  }));

  // lightning around the assembled body
  const boltGeo = keep(new THREE.BufferGeometry());
  const boltPos = new Float32Array(10 * 12 * 2 * 3);
  boltGeo.setAttribute("position", new THREE.BufferAttribute(boltPos, 3));
  const boltMat = keep(new THREE.LineBasicMaterial({ color: "#fff1b8", transparent: true, opacity: 0, blending: THREE.AdditiveBlending }));
  add(new THREE.LineSegments(boltGeo, boltMat));
  const strike = () => {
    let k = 0;
    for (let b = 0; b < 10; b++) {
      const dir = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() * 0.4 - 0.2).normalize();
      let p = look.clone().addScaledVector(dir, 0.9);
      for (let s = 0; s < 12; s++) {
        const q = p.clone().addScaledVector(dir, 0.2).add(new THREE.Vector3((Math.random() - 0.5) * 0.25, (Math.random() - 0.5) * 0.25, (Math.random() - 0.5) * 0.25));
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

  // burst sparks, then embers that keep rising while the bot stands there
  const N = 1600;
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
  const E = 260;
  const emberGeo = keep(new THREE.BufferGeometry());
  const ep = new Float32Array(E * 3), eSeed = Array.from({ length: E }, () => ({ a: Math.random() * Math.PI * 2, r: 0.4 + Math.random() * 2.6, s: 0.4 + Math.random() * 0.9, o: Math.random() * 5 }));
  emberGeo.setAttribute("position", new THREE.BufferAttribute(ep, 3));
  const emberMat = keep(new THREE.PointsMaterial({ color: "#ffcf6a", size: 0.12, map: dot, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  add(new THREE.Points(emberGeo, emberMat));

  // aura flames behind the bot
  const auraMat = keep(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.BackSide,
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
  const aura = add(new THREE.Mesh(keep(new THREE.CylinderGeometry(1.0, 1.6, 4.4, 64, 1, true)), auraMat));

  // light rays turning around the body while it forms (soft, additive, through bloom)
  const rayMat = keep(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: { uI: { value: 0 }, uColor: { value: gold } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `varying vec2 vUv; uniform float uI; uniform vec3 uColor;
        void main(){
          float along = smoothstep(0.0, 0.18, vUv.y) * (1.0 - smoothstep(0.35, 1.0, vUv.y)); // from the centre outward
          float across = pow(1.0 - abs(vUv.x - 0.5) * 2.0, 2.0);
          gl_FragColor = vec4(mix(uColor, vec3(1.0), 0.3) * along * across * uI, 1.0);
        }`,
    }),
  );
  const rays = add(new THREE.Group());
  rays.position.copy(look);
  const rayGeo = keep(new THREE.PlaneGeometry(0.7, 7.5));
  rayGeo.translate(0, 3.25, 0); // grows out from the centre
  for (let i = 0; i < 9; i++) {
    const m = new THREE.Mesh(rayGeo, rayMat);
    m.rotation.z = (i / 9) * Math.PI * 2;
    m.scale.set(0.6 + (i % 3) * 0.3, 0.8 + ((i * 7) % 5) * 0.08, 1);
    rays.add(m);
  }

  // pulse rings: soft light expanding from the body while it forms
  const pulseMat = keep(new THREE.MeshBasicMaterial({ color: gold, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  const pulses = [0, 1].map(() => {
    const m = add(new THREE.Mesh(keep(new THREE.RingGeometry(0.85, 1, 96)), pulseMat.clone()));
    keep(m.material as THREE.Material);
    return m;
  });

  // star glints: a four-point sparkle where a piece locks in, and now and then on a circling piece
  const starCanvas = document.createElement("canvas");
  starCanvas.width = starCanvas.height = 128;
  const sg = starCanvas.getContext("2d")!;
  const sgr = sg.createRadialGradient(64, 64, 0, 64, 64, 64);
  sgr.addColorStop(0, "rgba(255,255,255,1)");
  sgr.addColorStop(0.15, "rgba(255,240,200,0.6)");
  sgr.addColorStop(1, "rgba(255,200,100,0)");
  sg.fillStyle = sgr;
  sg.fillRect(0, 0, 128, 128);
  sg.globalCompositeOperation = "lighter";
  for (const [w, h] of [[128, 6], [6, 128]]) {
    const lg = sg.createLinearGradient(64 - w / 2, 64 - h / 2, 64 + w / 2, 64 + h / 2);
    lg.addColorStop(0, "rgba(255,240,200,0)");
    lg.addColorStop(0.5, "rgba(255,250,235,0.95)");
    lg.addColorStop(1, "rgba(255,240,200,0)");
    sg.fillStyle = lg;
    sg.fillRect(64 - w / 2, 64 - h / 2, w, h);
  }
  const starTex = keep(new THREE.CanvasTexture(starCanvas));
  type Glint = { s: THREE.Sprite; mat: THREE.SpriteMaterial; born: number; at: THREE.Vector3; size: number };
  const glints: Glint[] = Array.from({ length: 28 }, () => {
    const mat = keep(new THREE.SpriteMaterial({ map: starTex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, toneMapped: false }));
    const sp = addFace(new THREE.Sprite(mat));
    sp.renderOrder = 12;
    sp.visible = false;
    return { s: sp, mat, born: -99, at: new THREE.Vector3(), size: 0.4 };
  });
  let glintNext = 0;
  const glint = (where: THREE.Vector3, t0: number, size: number) => {
    const g = glints[glintNext++ % glints.length];
    g.born = t0;
    g.at.copy(where);
    g.size = size;
  };
  aura.position.y = look.y + 0.1;

  return { NB, SIZE, centers, placeRing, ring, pieces, faces, boltMat, strike, waves, N, sparkGeo, sv, sparkMat, E, emberGeo, ep, eSeed, emberMat, auraMat, rays, rayMat, pulses, glints, glint };
}
