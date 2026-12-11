// The awaken scene's three.js run: builds the world and the bodies, then animates them frame by frame on scene time
// (plain time, a recorder's time, or the real run's progress). Returns the cleanup, for AwakenScene's effect.
import type { MutableRefObject } from "react";
import * as THREE from "three";
import { coatFor } from "../components/cat";
import { type Score, playScore } from "./score";
import { buildBodies } from "./sceneBodies";
import { buildWorld } from "./sceneWorld";
import { FINALE, T, bright, easeBack, easeOut, span } from "./timeline";

export function runAwakenScene({ el, folder, icon, at, bodies, prog, doneRef, keyRef, scoreRef, dragged, stageRef, setStage, flashEl, shadeEl }: {
  el: HTMLDivElement;
  folder: string;
  icon?: string;
  at?: number;
  bodies?: { icon?: string; folder: string }[];
  prog: MutableRefObject<number | undefined>;
  doneRef: MutableRefObject<boolean>;
  keyRef: MutableRefObject<number>;
  scoreRef: MutableRefObject<Score | null>;
  dragged: MutableRefObject<boolean>;
  stageRef: MutableRefObject<"run" | "title" | "ready">;
  setStage: (s: "run" | "title" | "ready") => void;
  flashEl: MutableRefObject<HTMLDivElement | null>;
  shadeEl: MutableRefObject<HTMLDivElement | null>;
}) {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const gold = new THREE.Color("#ffcf4a");
  const violet = new THREE.Color("#8a5cff");
  const coat = new THREE.Color(coatFor(folder));
  const life = { disposed: false }; // set by the cleanup; a face texture that arrives later is dropped
  let raf = 0;
  const score: Score = at !== undefined || location.hash.includes("rec=1") ? { stop: () => {}, finale: () => {}, setKey: () => {} } : playScore(prog.current === undefined ? "linear" : "follow", keyRef.current);
  scoreRef.current = score;
  let finaleCalled = false;


  const world = buildWorld(el, gold, violet, coat);
  const { renderer, camera, look, portalAt, composer, bloom, faceScene, disposables, starMat, W, warpGeo, warpPos, streaks, warpMat, riftMat, rift, sigilMat, beamMat, coreLight } = world;
  const { NB, SIZE, centers, placeRing, ring, pieces, faces, boltMat, strike, waves, N, sparkGeo, sv, sparkMat, E, emberGeo, ep, eSeed, emberMat, auraMat, rays, rayMat, pulses, glints, glint } = buildBodies(world, { bodies, icon, folder, gold, coat, dragged, life });
  let lastGlintBucket = -1;

  const resize = () => {
    renderer.setSize(innerWidth, innerHeight);
    composer.setSize(innerWidth, innerHeight);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  };
  addEventListener("resize", resize);

  const right = new THREE.Vector3(), up = new THREE.Vector3(), target = new THREE.Vector3(), from = new THREE.Vector3();
  const start = performance.now(); // the user pressed Awaken, so it plays; reduced motion only drops the shake
  let last = start, lastStrike = 0, flashed = false, st = 0, idle = 0, lastRec = 0, orbitAcc = 0;
  const tick = (now: number) => {
    if (life.disposed) return;
    const rec = (window as unknown as { __awakenT?: number }).__awakenT; // set by a recorder, frame by frame
    // a recorder steps time itself (window.__awakenT); otherwise real time, capped so a stalled tab doesn't jump
    const dt = rec !== undefined ? Math.max(0, rec - lastRec) : Math.min(0.05, (now - last) / 1000);
    if (rec !== undefined && rec < lastRec) st = rec; // a recorder rewound: start over from its time
    if (rec !== undefined) lastRec = rec;
    last = now;
    // scene time: with a real run behind it, the assembly follows the run's progress and the finale
    // (charge, burst, reveal) only starts when the run is done; without one it is plain time
    if (at !== undefined) st = at;
    else if (prog.current === undefined || st < T.assemble) {
      // many bots: the pieces take longer to come together (Nat: "ให้ scene มันนานๆ อีกนิด"); the finale and its
      // music still run at normal speed from FINALE on
      st += NB > 1 && st >= T.assemble && st < FINALE ? dt * 0.35 : dt;
      if (prog.current === undefined && st >= FINALE && !finaleCalled) (finaleCalled = true), score.finale();
    }
    else if (!doneRef.current) {
      const target = T.assemble + Math.min(0.97, prog.current) * (T.charge - 0.05 - T.assemble);
      st = Math.max(st, st + (target - st) * Math.min(1, dt * 1.5));
      idle += dt;
    } else {
      if (!finaleCalled && prog.current !== undefined) (finaleCalled = true), score.finale();
      st = Math.max(st, FINALE) + dt;
    }
    const t = st;
    if (NB > 1) {
      if (ring.dragX === null) {
        ring.spinV *= Math.pow(0.04, dt); // momentum fades in about a second
        ring.spin += (ring.spinV + 0.12) * dt; // plus a slow drift, so they float around the beam
      }
      placeRing();
    }
    (window as unknown as { __awakenST?: number; __awakenP?: number; __awakenDone?: boolean }).__awakenST = st; // scene time, for recorders and tests
    (window as unknown as { __awakenP?: number }).__awakenP = prog.current;
    (window as unknown as { __awakenDone?: boolean }).__awakenDone = doneRef.current;

    // camera: thrown through the warp (wide lens, flying back), lands, cranes up, pushes in for the reveal
    const land = easeOut(span(t, T.warp, T.rift));
    const crane = easeOut(span(t, T.rift, T.burst));
    const push = easeOut(span(t, T.burst, T.burst + 2.2));
    camera.fov = 50 + (1 - land) * 38;
    camera.updateProjectionMatrix();
    // the camera circles the body while it forms (following a run: as long as the run takes), then holds
    if (prog.current !== undefined && !doneRef.current && t >= T.assemble) orbitAcc += dt * 0.16;
    const orbitA = (prog.current !== undefined ? orbitAcc : 0.16 * Math.max(0, Math.min(t, T.burst) - T.assemble)) + Math.sin(t * 0.12) * 0.1;
    const dist = 11.5 - land * 1.0 - crane * 1.6 - push * 1.6;
    camera.position.set(Math.sin(orbitA) * dist, 0.9 + crane * 1.4 + push * 0.2, Math.cos(orbitA) * dist);
    const shake = reduced ? 0 : span(t, T.charge, T.burst) * 0.08 + (t > T.burst ? Math.max(0, 0.22 - (t - T.burst) * 0.3) : 0) + (1 - land) * 0.04;
    // smooth shake: sums of sines, not a new random offset every frame (that reads as flicker)
    camera.position.x += (Math.sin(t * 37) + Math.sin(t * 23.3) * 0.6) * shake * 0.4;
    camera.position.y += (Math.sin(t * 41.7) + Math.sin(t * 19.1) * 0.6) * shake * 0.4;
    camera.lookAt(0, look.y + (1 - crane) * 2.4, 0);
    camera.updateMatrixWorld();
    right.setFromMatrixColumn(camera.matrixWorld, 0);
    up.setFromMatrixColumn(camera.matrixWorld, 1);

    // warp streaks
    const warpOn = 1 - span(t, T.rift - 0.4, T.rift + 0.2);
    warpMat.opacity = span(t, 0, 0.15) * warpOn;
    for (let i = 0; i < W; i++) {
      const s = streaks[i];
      const p = ((t * s.speed * 1.6 + s.off) % 1) ** 2;
      const len = 0.06 + 0.25 * warpOn;
      const a = portalAt.clone().add(s.dir.clone().multiplyScalar(p));
      const b = portalAt.clone().add(s.dir.clone().multiplyScalar(Math.min(1.2, p + len)));
      warpPos.set([a.x, a.y, a.z, b.x, b.y, b.z], i * 6);
    }
    warpGeo.attributes.position.needsUpdate = true;

    starMat.opacity = span(t, T.rift - 0.3, T.rift + 1) * 0.9;
    riftMat.uniforms.uTime.value = t;
    const open = easeBack(span(t, 0.05, T.rift)) * (1 - easeOut(span(t, T.burst + 0.8, T.burst + 1.8)));
    riftMat.uniforms.uOpen.value = Math.max(0, open * 0.85);
    rift.quaternion.copy(camera.quaternion);

    sigilMat.uniforms.uTime.value = t;
    sigilMat.uniforms.uDraw.value = easeOut(span(t, T.rift, T.rift + 1.2));
    sigilMat.uniforms.uPower.value = 0.25 * span(t, T.rift, T.rift + 1.2) + 0.75 * span(t, T.charge, T.burst) - (t > T.burst ? Math.min(0.45, (t - T.burst) * 0.3) : 0);

    beamMat.uniforms.uTime.value = t;
    beamMat.uniforms.uDrop.value = easeOut(span(t, T.beam, T.beam + 0.9));
    beamMat.uniforms.uI.value = span(t, T.beam, T.beam + 0.2) * (t < T.burst ? 1 + span(t, T.charge, T.burst) : Math.max(0, 2 - (t - T.burst) * 1.6)); // continuous through the burst

    // pieces: out of the rift, spiralling down the beam, locking into the body with a flare
    // following a real run: the pieces come out of the rift into a vortex around the body and keep circling,
    // each one flies from its orbit into its place as the run progresses, placed pieces wobble as if trying
    // to fit; plain time (preview): straight from the rift into place
    const following = prog.current !== undefined;
    const fwd = new THREE.Vector3().crossVectors(up, right);
    for (const pc of pieces) {
      const k = span(t, T.assemble + pc.delay, T.assemble + pc.delay + 0.95);
      const spread = 1 + 0.55 * (1 - easeOut(span(t, T.charge - 0.5, T.charge + 0.35))); // mosaic gaps close before the charge
      target.copy(pc.c).addScaledVector(right, pc.ox * spread).addScaledVector(up, pc.oy * spread);
      const trying = following && k >= 1 && spread > 1.01 ? 1 : 0;
      if (trying) {
        // placed, not yet fused: a small searching motion
        target.addScaledVector(up, Math.sin(idle * 2.1 + pc.ang) * 0.025).addScaledVector(right, Math.cos(idle * 1.7 + pc.ang * 2) * 0.02);
      }
      if (following && t >= T.assemble) {
        const entry = easeOut(span(idle + (t - T.assemble), pc.delay * 0.7, pc.delay * 0.7 + 1.1)); // out of the rift, one after another
        const oa = pc.ang + idle * (0.7 + (pc.ox + 1.2) * 0.25) + t * 0.2;
        const orad = (1.55 + Math.abs(pc.oy) * 0.5 + (pc.delay % 0.37) * 0.8) * (SIZE / 2.1);
        from.copy(pc.c).addScaledVector(right, Math.cos(oa) * orad).addScaledVector(up, Math.sin(oa * 1.3 + pc.ang) * 0.75).addScaledVector(fwd, Math.sin(oa) * orad * 0.55);
        from.lerpVectors(pc.from, from, entry);
        pc.m.position.lerpVectors(from, target, easeBack(k));
        pc.m.visible = entry > 0.01 && t < T.burst + 0.1;
        pc.mat.opacity = Math.min(1, entry * 3);
      } else {
        const sw = (1 - k) * 1.6;
        from.copy(pc.from).add(new THREE.Vector3(Math.cos(pc.ang + k * 7) * sw, 0, Math.sin(pc.ang + k * 7) * sw));
        pc.m.position.lerpVectors(from, target, easeBack(k));
        pc.m.visible = k > 0 && t < T.burst + 0.1; // until the whole face is fully opaque (rev = 1)
        pc.mat.opacity = Math.min(1, k * 4);
      }
      const roll = following ? (1 - k) * Math.sin(idle * 1.3 + pc.ang) * 0.9 + trying * Math.sin(idle * 3 + pc.ang) * 0.08 : 0;
      pc.m.quaternion
        .copy(camera.quaternion)
        .multiply(new THREE.Quaternion().slerp(pc.spin, 1 - easeOut(k)))
        .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), roll)); // in-plane spin only
      const since = t - (T.assemble + pc.delay + 0.95);
      const lock = k >= 1 && since < 0.6 ? Math.sin(Math.min(1, since / 0.6) * Math.PI) : 0; // a soft glow as it clicks in, no flash
      // a band of light sweeps across the mosaic while it waits (smooth, every 2.6 s)
      const sweepPos = ((idle % 2.6) / 2.6) * 4 - 2;
      const sweep = trying ? Math.exp(-(((pc.ox * 0.8 + pc.oy * 0.6) / 1.2 - sweepPos) ** 2) / 0.06) * 0.45 : 0;
      if (k >= 1 && since >= 0 && since < dt + 1e-6) glint(pc.m.position, t, 0.55); // the moment it clicks in
      const glow = 1 + lock * 0.15 + sweep + bright(t);
      pc.mat.color.setRGB(glow, glow, glow);
      pc.m.scale.setScalar(1 + (1 - k) * 0.6);
    }
    const bucket = Math.floor(idle / 0.4);
    if (prog.current !== undefined && pieces.length && bucket !== lastGlintBucket) {
      lastGlintBucket = bucket;
      const pc = pieces[(bucket * 2654435761) % pieces.length >>> 0];
      if (pc && pc.m.visible && span(t, T.assemble + pc.delay, T.assemble + pc.delay + 0.95) < 1) glint(pc.m.position, t, 0.35);
    }
    for (const g of glints) {
      const age = t - g.born;
      const on = age >= 0 && age < 0.6;
      g.s.visible = on;
      if (!on) continue;
      const env = Math.sin((age / 0.6) * Math.PI); // in and out, no flash
      g.mat.opacity = env;
      g.mat.rotation = age * 2.5;
      g.s.position.copy(g.at);
      g.s.scale.setScalar(g.size * (0.4 + env * 0.8));
    }
    const charge = span(t, T.charge, T.burst);
    coreLight.intensity = span(t, T.assemble, T.charge) * 3 + charge * 10 + (t > T.burst ? Math.max(0, 20 - (t - T.burst) * 18) : 0);
    if (t > T.charge && t < T.burst && now - lastStrike > 110) {
      strike();
      lastStrike = now;
    }
    boltMat.opacity = t > T.charge && t < T.burst ? (0.55 + 0.3 * Math.sin(t * 23)) * span(t, T.charge, T.charge + 0.4) : 0; // smooth, no random flashing

    // flash and title shade follow scene time (no CSS transitions: those jump in a recording and pop live)
    if (flashEl.current) flashEl.current.style.opacity = String(0.9 * span(t, T.burst - 0.05, T.burst + 0.02) * Math.exp(-Math.max(0, t - T.burst - 0.02) / 0.25));
    if (shadeEl.current) shadeEl.current.style.opacity = String(span(t, prog.current === undefined ? T.title : T.assemble, (prog.current === undefined ? T.title : T.assemble) + 0.7));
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
      sparkMat.opacity = Math.max(0, 1 - (t - T.burst) / 3);
      for (let i = 0; i < E; i++) {
        const e = eSeed[i];
        const h = ((t - T.burst) * e.s + e.o) % 5;
        ep.set([Math.cos(e.a + h * 0.4) * e.r, h * 1.1, Math.sin(e.a + h * 0.4) * e.r * 0.6], i * 3);
      }
      emberGeo.attributes.position.needsUpdate = true;
      emberMat.opacity = span(t, T.burst + 0.3, T.burst + 1.5) * 0.85;
    }

    // the whole body, once it has burst into being
    const rev = span(t, T.burst - 0.02, T.burst + 0.1);
    const fb = 1 + bright(t); // the face carries the same charge brightness as the pieces it replaces, then settles
    const pop = t > T.burst ? 1 + Math.max(0, 0.14 - (t - T.burst) * 0.35) : 1;
    faces.forEach(({ sp, mat }, b) => {
      mat.opacity = rev;
      mat.color.setRGB(fb, fb, fb);
      sp.scale.setScalar(SIZE * pop);
      sp.position.copy(centers[b]);
      sp.position.y += Math.sin(t * 1.6 + b * 1.3) * 0.05 * rev; // each bot breathes on its own beat
    });
    for (const [n, m] of pulses.entries()) {
      const ph = ((t - T.assemble) / 2.4 + n * 0.5) % 1;
      const on = t > T.assemble && t < T.burst ? Math.min(1, (t - T.assemble) / 1.5) : 0;
      m.position.copy(look);
      m.quaternion.copy(camera.quaternion);
      m.scale.setScalar(0.6 + ph * 3.2);
      (m.material as THREE.MeshBasicMaterial).opacity = on * Math.sin(ph * Math.PI) * 0.35; // fades in and out
    }
    rays.quaternion.copy(camera.quaternion);
    rays.rotateZ(t * 0.35);
    rays.position.copy(look);
    rayMat.uniforms.uI.value = (span(t, T.assemble, T.assemble + 1.5) * 0.6 + span(t, T.charge, T.burst) * 0.6) * (t < T.burst ? 1 : Math.max(0, 1 - (t - T.burst) / 1.2)) * (0.85 + 0.15 * Math.sin(t * 2.2));
    auraMat.uniforms.uTime.value = t;
    auraMat.uniforms.uI.value = Math.max(span(t, T.charge, T.burst) ** 1.5 * 0.85, span(t, T.burst, T.burst + 0.6)) * (0.75 + Math.sin(t * 9) * 0.08);
    bloom.strength = 0.8 + (1 - land) * 0.6 + charge * 0.5 + (t > T.burst ? Math.max(0, 1.2 - (t - T.burst) * 1.2) : 0);

    if (t > (prog.current === undefined ? T.title : T.assemble) && stageRef.current === "run") setStage("title");
    if (t > T.ready && stageRef.current === "title") setStage("ready");
    composer.render(dt);
    renderer.autoClear = false;
    renderer.render(faceScene, camera);
    renderer.autoClear = true;
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);

  return () => {
    life.disposed = true;
    cancelAnimationFrame(raf);
    removeEventListener("resize", resize);
    score.stop();
    for (const d of disposables) d.dispose();
    composer.dispose();
    renderer.dispose();
    renderer.domElement.remove();
  };
}
