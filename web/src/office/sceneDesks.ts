// Office 3D's desks: everything at a desk is one instanced mesh per part (desk tops, legs, monitors, screens, chairs,
// cat bodies, tails, cat badges, "!" bubbles, "z"s, halos, floor glows), so 150 desks cost the same draw calls as 2.
// update() takes the model's desks and their seats (a desk keeps its slot and glides to a new seat); step() animates
// them every frame without allocating; pick() finds the cat under a point on the screen.
//
// A desk, seen from the default camera: the monitor at the back of the desk facing us, the cat on its chair in front,
// turned round to look at us (the badge always faces the camera), its tail hanging out beside the chair.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { BODY, CATS } from "./cats";
import { CAT_GRID, CAT_INSET, GLYPH_GRID, catCell, glyphCell } from "./atlas";
import { type Desk, type DeskState, type Filter, hash, passes } from "./model";
import type { SeatPlan } from "./layout";
import { type OfficePalette, mix } from "./palette";
import { catMaterial, flatQuad, glowMaterial, glyphMaterial, instanced, quad, setGlowBlend } from "./sceneShaders";

export const FLOOR_Y = 0.14; // the top of a room's floor slab
const CODE: Record<DeskState, number> = { need: 0, work: 1, idle: 2, sleep: 3, off: 4 };
const ORDER: DeskState[] = ["need", "work", "idle", "sleep", "off"];
// where things stand, relative to the seat (the centre of the desk's floor space)
const CAT = { x: -0.22, z: 0.48 };
const HEAD_Y = 1.5;
const HEAD = 0.86; // the badge's size
const SCREEN = { x: 0.3, y: 1.06, z: -0.5 };
const RING: Record<DeskState, number> = { need: 0.22, work: 0.18, idle: 0.13, sleep: 0.09, off: 0.07 };
// how far a cat fades toward the room: a cat not live is a ghost of itself, so the live ones stand out
const FADE: Record<DeskState, number> = { need: 0, work: 0, idle: 0, sleep: 0.22, off: 0.7 };

const box = (w: number, h: number, d: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const cyl = (r: number, h: number, x: number, y: number, z: number, seg = 10) => new THREE.CylinderGeometry(r, r, h, seg).translate(x, y, z);
function merge(parts: THREE.BufferGeometry[]) {
  const g = mergeGeometries(parts.map((p) => p.toNonIndexed()));
  parts.forEach((p) => p.dispose());
  if (!g) throw new Error("office: could not merge the desk parts");
  return g;
}

const easeOutBack = (x: number) => {
  const c = 1.9;
  return x >= 1 ? 1 : 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2);
};
const bump = (x: number) => (x > 0 && x < 1 ? Math.sin(x * Math.PI) : 0);

export function buildDesks(scene: THREE.Scene, opts: { phone: boolean }) {
  // the parts, each moved into place inside the desk's floor space, so one matrix per desk places them all
  const geo = {
    top: box(1.5, 0.07, 0.76, 0, 0.74, -0.38),
    legs: merge([box(0.06, 0.7, 0.7, -0.7, 0.36, -0.38), box(0.06, 0.7, 0.7, 0.7, 0.36, -0.38), box(1.34, 0.34, 0.03, 0, 0.46, -0.72)]),
    frame: merge([box(0.68, 0.44, 0.045, SCREEN.x, SCREEN.y, -0.56), box(0.06, 0.2, 0.04, SCREEN.x, 0.86, -0.6), box(0.28, 0.025, 0.18, SCREEN.x, 0.787, -0.58)]),
    screen: new THREE.PlaneGeometry(0.62, 0.38).translate(SCREEN.x, SCREEN.y, -0.535),
    chair: merge([box(0.52, 0.07, 0.5, CAT.x, 0.46, CAT.z), box(0.52, 0.5, 0.06, CAT.x, 0.75, CAT.z + 0.27), cyl(0.04, 0.42, CAT.x, 0.24, CAT.z), cyl(0.26, 0.04, CAT.x, 0.03, CAT.z, 12)]),
    body: new THREE.CapsuleGeometry(0.25, 0.24, 3, 10),
    // the tail from its root: out to the side, down, and up into a curl
    tail: new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.16, -0.1, 0.06), new THREE.Vector3(0.34, -0.02, 0.1), new THREE.Vector3(0.42, 0.22, 0.08), new THREE.Vector3(0.36, 0.38, 0.02)]), 14, 0.048, 6),
  };
  const mat = {
    top: new THREE.MeshLambertMaterial(),
    legs: new THREE.MeshLambertMaterial(),
    frame: new THREE.MeshLambertMaterial(),
    screen: new THREE.MeshBasicMaterial({ toneMapped: false }),
    chair: new THREE.MeshLambertMaterial(),
    body: new THREE.MeshLambertMaterial(),
    tail: new THREE.MeshLambertMaterial(),
    cat: catMaterial({ grid: [CAT_GRID.cols, CAT_GRID.rows], inset: CAT_INSET, minPx: opts.phone ? 24 : 28, maxBoost: 2.6 }),
    bubble: glyphMaterial({ grid: [GLYPH_GRID.cols, GLYPH_GRID.rows], minPx: opts.phone ? 22 : 26, maxBoost: 3.2 }),
    zee: glyphMaterial({ grid: [GLYPH_GRID.cols, GLYPH_GRID.rows], minPx: opts.phone ? 9 : 11, maxBoost: 2.2 }),
    halo: glowMaterial(false),
    pool: glowMaterial(true),
  };
  mat.bubble.depthTest = false; // "needs you" is never hidden behind another room

  type Meshes = ReturnType<typeof alloc>;
  let cap = 0;
  let m: Meshes | null = null;
  // per desk slot: where it is and is going, when it came and changed, its beat, how dimmed by the filter
  let curX = new Float32Array(0), curZ = new Float32Array(0), tgtX = new Float32Array(0), tgtZ = new Float32Array(0);
  let born = new Float32Array(0), changed = new Float32Array(0), phase = new Float32Array(0), dim = new Float32Array(0), dimTo = new Float32Array(0), headY = new Float32Array(0), headS = new Float32Array(0);
  let code = new Uint8Array(0);
  let desks: Desk[] = [];
  let n = 0;
  let hover = -1;
  let staticDirty = true;
  let colorsDirty = true;
  let pal: OfficePalette | null = null;

  const col = {
    state: ORDER.map(() => new THREE.Color()),
    screenOff: new THREE.Color(),
    floor: new THREE.Color(),
    body: new THREE.Color(BODY),
    point: CATS.map((c) => new THREE.Color(c.point)),
    white: new THREE.Color(1, 1, 1),
  };
  const tmpC = new THREE.Color();
  const m4 = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const rot = new THREE.Quaternion();
  const scl = new THREE.Vector3();
  const UP = new THREE.Vector3(0, 1, 0);
  const right = new THREE.Vector3();
  const v = new THREE.Vector3();
  const camPos = new THREE.Vector3();
  const camDir = new THREE.Vector3();
  let focal = 800;
  // how much bigger a billboard is drawn than its world size (its minimum size on screen), at this depth
  const boost = (size: number, depth: number, minPx: number, maxBoost: number) => Math.max(1, Math.min(maxBoost, minPx / ((size * focal) / Math.max(depth, 0.1))));

  function alloc(size: number) {
    const im = <G extends THREE.BufferGeometry, M extends THREE.Material>(g: G, mt: M, shadow: boolean, count = size) => {
      const mesh = new THREE.InstancedMesh(g, mt, count);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.count = 0;
      mesh.frustumCulled = false; // the office is one place; its bounds change as desks move
      mesh.castShadow = shadow;
      scene.add(mesh);
      return mesh;
    };
    const withColor = (mesh: THREE.InstancedMesh) => {
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(size * 3).fill(1), 3);
      mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
      return mesh;
    };
    const top = im(geo.top, mat.top, true);
    top.receiveShadow = true;
    const catGeo = quad();
    const bubbleGeo = quad();
    const zeeGeo = quad();
    const haloGeo = quad();
    const poolGeo = flatQuad();
    const out = {
      top,
      legs: im(geo.legs, mat.legs, true),
      frame: im(geo.frame, mat.frame, true),
      screen: withColor(im(geo.screen, mat.screen, false)),
      chair: im(geo.chair, mat.chair, true),
      body: withColor(im(geo.body, mat.body, true)),
      tail: withColor(im(geo.tail, mat.tail, true)),
      cat: im(catGeo, mat.cat, false),
      catCell: instanced(catGeo, "aCell", 2, size),
      catTint: instanced(catGeo, "aTint", 4, size),
      catRing: instanced(catGeo, "aRing", 4, size),
      catFade: instanced(catGeo, "aFadeRot", 2, size),
      bubble: im(bubbleGeo, mat.bubble, false),
      bubbleCell: instanced(bubbleGeo, "aCell", 2, size),
      bubbleTint: instanced(bubbleGeo, "aTint", 4, size),
      zee: im(zeeGeo, mat.zee, false, size * 3),
      zeeCell: instanced(zeeGeo, "aCell", 2, size * 3),
      zeeTint: instanced(zeeGeo, "aTint", 4, size * 3),
      halo: im(haloGeo, mat.halo, false),
      haloTint: instanced(haloGeo, "aTint", 4, size),
      pool: im(poolGeo, mat.pool, false),
      poolTint: instanced(poolGeo, "aTint", 4, size),
      geos: [catGeo, bubbleGeo, zeeGeo, haloGeo, poolGeo],
    };
    const [bx, by] = glyphCell(0);
    const [zx, zy] = glyphCell(1);
    for (let i = 0; i < size; i++) out.bubbleCell.setXY(i, bx, by);
    for (let i = 0; i < size * 3; i++) out.zeeCell.setXY(i, zx, zy);
    // draw order of the see-through things: floor pools, then halos, then the glyphs on top
    out.pool.renderOrder = 1;
    out.halo.renderOrder = 2;
    out.zee.renderOrder = 3;
    out.bubble.renderOrder = 4;
    return out;
  }

  function freeMeshes(x: Meshes) {
    for (const mesh of [x.top, x.legs, x.frame, x.screen, x.chair, x.body, x.tail, x.cat, x.bubble, x.zee, x.halo, x.pool]) {
      scene.remove(mesh);
      mesh.dispose();
    }
    x.geos.forEach((g) => g.dispose());
  }

  function grow(need: number) {
    let size = Math.max(64, cap);
    while (size < need) size *= 2;
    if (size === cap && m) return;
    if (m) freeMeshes(m);
    m = alloc(size);
    cap = size;
    const keep = <A extends Float32Array | Uint8Array>(a: A, make: (k: number) => A) => {
      const b = make(size);
      b.set(a.subarray(0, Math.min(a.length, size)));
      return b;
    };
    const f = (k: number) => new Float32Array(k);
    curX = keep(curX, f); curZ = keep(curZ, f); tgtX = keep(tgtX, f); tgtZ = keep(tgtZ, f);
    born = keep(born, f); changed = keep(changed, f); phase = keep(phase, f); dim = keep(dim, f); dimTo = keep(dimTo, f);
    headY = keep(headY, f); headS = keep(headS, f);
    code = keep(code, (k) => new Uint8Array(k));
    staticDirty = colorsDirty = true;
  }
  grow(64);

  // new desks and seats from the model; desks keep their slot data (where they stand now, their beat) by session id
  function update(next: Desk[], seats: Map<string, SeatPlan>, filter: Filter, t: number) {
    grow(next.length);
    const was = new Map<string, number>();
    desks.forEach((d, i) => was.set(d.id, i));
    const old = { curX: curX.slice(), curZ: curZ.slice(), born: born.slice(), changed: changed.slice(), dim: dim.slice(), code: code.slice() };
    next.forEach((d, i) => {
      const seat = seats.get(d.id);
      const j = was.get(d.id);
      tgtX[i] = seat?.x ?? 0;
      tgtZ[i] = seat?.z ?? 0;
      phase[i] = (hash(d.id) % 6283) / 1000;
      code[i] = CODE[d.state];
      dimTo[i] = passes(d.state, filter) ? 0 : 1;
      if (j === undefined) {
        curX[i] = tgtX[i];
        curZ[i] = tgtZ[i];
        born[i] = desks.length === 0 ? t + ((hash(d.id) >>> 8) % 1000) / 2500 : t; // a fresh office pops in, one cat after another
        changed[i] = -10;
        dim[i] = dimTo[i];
      } else {
        curX[i] = old.curX[j];
        curZ[i] = old.curZ[j];
        born[i] = old.born[j];
        changed[i] = old.code[j] !== code[i] ? t : old.changed[j];
        dim[i] = old.dim[j];
      }
    });
    desks = next;
    n = next.length;
    if (hover >= n) hover = -1;
    staticDirty = colorsDirty = true;
    const mm = m!;
    for (const mesh of [mm.top, mm.legs, mm.frame, mm.screen, mm.chair, mm.body, mm.tail, mm.cat]) mesh.count = n;
    for (let i = 0; i < n; i++) {
      const [cx, cy] = catCell(desks[i].cat);
      mm.catCell.setXY(i, cx, cy);
    }
    mm.catCell.needsUpdate = true;
  }

  function setFilter(filter: Filter) {
    for (let i = 0; i < n; i++) dimTo[i] = passes(desks[i].state, filter) ? 0 : 1;
  }

  function paint(p: OfficePalette) {
    pal = p;
    mat.top.color.set(p.desk);
    mat.legs.color.set(p.leg);
    mat.frame.color.set(p.frame);
    mat.chair.color.set(p.chair);
    ORDER.forEach((s, k) => col.state[k].set(p.state[s]));
    col.screenOff.set(p.screenOff);
    // faded toward the room's colour; on a dark floor toward a lighter grey, so it reads as faded and not just darker
    const ghost = p.dark ? mix(p.room, p.ink, 0.3) : p.room;
    col.floor.set(ghost);
    mat.cat.uniforms.uFade.value.set(ghost);
    setGlowBlend(mat.halo, p.dark);
    setGlowBlend(mat.pool, p.dark);
    colorsDirty = true;
  }

  const setMap = (cats: THREE.Texture | null, glyphs: THREE.Texture) => {
    mat.cat.uniforms.uMap.value = cats;
    mat.cat.uniforms.uHasMap.value = cats ? 1 : 0; // until the portraits load: a badge in the cat's point colour
    mat.bubble.uniforms.uMap.value = glyphs;
    mat.zee.uniforms.uMap.value = glyphs;
  };
  const setFocal = (f: number) => {
    focal = f;
    for (const x of [mat.cat, mat.bubble, mat.zee]) x.uniforms.uFocal.value = f;
  };

  const place = (mesh: THREE.InstancedMesh, i: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, ry = 0) => {
    pos.set(x, y, z);
    if (ry) rot.setFromAxisAngle(UP, ry);
    else rot.identity();
    scl.set(sx, sy, sz);
    m4.compose(pos, rot, scl);
    mesh.setMatrixAt(i, m4);
  };

  // one frame: glide, pop, bob, wag, glow; `still` (reduced motion) holds every pose
  function step(t: number, dt: number, camera: THREE.PerspectiveCamera, still: boolean): boolean {
    const mm = m!;
    if (!pal) return false;
    const ease = still ? 1 : 1 - Math.exp(-dt * 6);
    const dimEase = still ? 1 : 1 - Math.exp(-dt * 8);
    const dark = pal.dark;
    let moving = false;
    right.setFromMatrixColumn(camera.matrixWorld, 0).normalize();
    camPos.setFromMatrixPosition(camera.matrixWorld);
    camDir.setFromMatrixColumn(camera.matrixWorld, 2).multiplyScalar(-1);
    // a world-up step shows on screen shortened by the camera's tilt: lifts are divided by it
    const upY = Math.max(0.3, v.setFromMatrixColumn(camera.matrixWorld, 1).normalize().y);
    const headMin = mat.cat.uniforms.uMinPx.value as number, headMax = mat.cat.uniforms.uMaxBoost.value as number;
    const bubMin = mat.bubble.uniforms.uMinPx.value as number, bubMax = mat.bubble.uniforms.uMaxBoost.value as number;
    let bubbles = 0, zees = 0, halos = 0, pools = 0;
    const T = still ? 0 : t; // the beat: frozen when the person asks for less motion

    for (let i = 0; i < n; i++) {
      const s = code[i];
      const ph = phase[i];
      // glide to the seat
      const dx = tgtX[i] - curX[i];
      const dz = tgtZ[i] - curZ[i];
      if (Math.abs(dx) + Math.abs(dz) > 0.002) {
        curX[i] += dx * ease;
        curZ[i] += dz * ease;
        moving = true;
      } else if (dx || dz) {
        curX[i] = tgtX[i];
        curZ[i] = tgtZ[i];
        moving = true;
      }
      const dd = dimTo[i] - dim[i];
      if (dd) {
        dim[i] = Math.abs(dd) < 0.01 ? dimTo[i] : dim[i] + dd * dimEase;
        colorsDirty = true;
      }
      const age = still ? 1 : (t - born[i]) / 0.55;
      const pop = easeOutBack(Math.max(0, Math.min(1, age)));
      if (age < 1.05) moving = true;
      const x = curX[i];
      const z = curZ[i];
      const cx = x + CAT.x;
      const cz = z + CAT.z;
      const live = s <= 2;
      const d = dim[i];

      // the cat: bob, breath, tilt, by state
      let bob = 0, tilt = 0, breath = 0;
      if (s === 1) (bob = Math.abs(Math.sin(T * 7 + ph)) * 0.055), (tilt = Math.sin(T * 3.5 + ph) * 0.05), (breath = Math.sin(T * 7 + ph) * 0.02);
      else if (s === 0) (bob = Math.sin(T * 4 + ph) * 0.035 + 0.02), (tilt = Math.sin(T * 9 + ph) * 0.07), (breath = Math.sin(T * 2.4 + ph) * 0.02);
      else if (s === 2) (bob = Math.sin(T * 1.6 + ph) * 0.018), (breath = Math.sin(T * 1.6 + ph) * 0.025);
      else if (s === 3) (bob = -0.07 + Math.sin(T * 0.9 + ph) * 0.015), (tilt = 0.34 + Math.sin(T * 0.9 + ph) * 0.03), (breath = Math.sin(T * 0.9 + ph) * 0.035);
      const changePop = 1 + 0.2 * bump(still ? 1 : (t - changed[i]) / 0.45);
      const hs = HEAD * pop * changePop * (i === hover ? 1.14 : 1);
      headY[i] = FLOOR_Y + HEAD_Y + bob;
      headS[i] = hs;
      const depth = (cx - camPos.x) * camDir.x + (headY[i] - camPos.y) * camDir.y + (cz - camPos.z) * camDir.z;
      const headTop = (0.5 * hs * boost(hs, depth, headMin, headMax)) / upY; // the badge's top edge above its centre
      place(mm.cat, i, cx, headY[i], cz, hs, hs, hs);
      mm.catFade.setXY(i, Math.max(FADE[ORDER[s]], d * 0.82), tilt);
      place(mm.body, i, cx, FLOOR_Y + 0.84 + bob * 0.5, cz, pop, pop * (1 + breath), pop * 0.92);
      const wag = s === 1 ? Math.sin(T * 6 + ph) * 0.35 : s === 0 ? Math.sin(T * 10 + ph) * 0.5 : s === 2 ? Math.sin(T * 1.8 + ph) * 0.18 : s === 3 ? Math.sin(T * 0.6 + ph) * 0.05 : 0;
      place(mm.tail, i, cx + 0.2, FLOOR_Y + 0.6, cz + 0.2, pop, pop, pop, wag - 0.3);

      // the screen: the state's colour, flickering while it works, pulsing while it asks
      if (s === 1) tmpC.copy(col.state[1]).multiplyScalar(0.78 + 0.22 * (0.5 + 0.5 * Math.sin(T * 13 + ph * 5) * Math.sin(T * 7.3 + ph)));
      else if (s === 0) tmpC.copy(col.state[0]).multiplyScalar(0.8 + 0.2 * Math.sin(T * 5 + ph));
      else if (s === 2) tmpC.copy(col.screenOff).lerp(col.state[2], 0.42);
      else tmpC.copy(col.screenOff).multiplyScalar(s === 3 ? 0.85 : 1);
      if (d > 0) tmpC.lerp(col.screenOff, d * 0.8);
      mm.screen.setColorAt(i, tmpC);

      // the ring: brighter as it asks
      if (s === 0) {
        tmpC.copy(col.state[s]);
        if (s === 0) tmpC.multiplyScalar(0.85 + 0.25 * (0.5 + 0.5 * Math.sin(T * 5 + ph)));
        if (i === hover) tmpC.lerp(col.white, 0.25);
        mm.catRing.setXYZW(i, tmpC.r, tmpC.g, tmpC.b, RING[ORDER[s]]);
      }

      const on = 1 - d * 0.85;
      // the "!" bubble, bouncing over a cat that asks
      if (s === 0) {
        const bounce = Math.abs(Math.sin(T * 4.2 + ph)) * 0.24;
        const bs = 0.62 * pop * (1 + 0.05 * Math.sin(T * 8 + ph));
        const lift = headTop + (0.5 * bs * boost(bs, depth, bubMin, bubMax)) / upY + 0.06;
        place(mm.bubble, bubbles, cx, headY[i] + lift + bounce, cz, bs, bs, bs);
        mm.bubbleTint.setXYZW(bubbles, 1, 1, 1, on);
        bubbles++;
      }
      // three "z"s drifting up and away from a sleeping cat, to the screen's right whichever way the camera looks
      if (s === 3) {
        for (let k = 0; k < 3; k++) {
          const p = still ? 0.2 + k * 0.3 : (T * 0.28 + k / 3 + ph) % 1;
          const side = 0.26 + p * 0.42 + Math.sin(p * 6.283) * 0.05;
          const zs = (0.2 + p * 0.2) * pop;
          place(mm.zee, zees, cx + right.x * side, headY[i] + headTop * 0.7 + p * 0.95, cz + right.z * side, zs, zs, zs);
          const c = col.state[3];
          mm.zeeTint.setXYZW(zees, c.r, c.g, c.b, Math.pow(Math.sin(p * Math.PI), 0.8) * (1 - d) * (still ? 0.9 : 1));
          zees++;
        }
      }
      // halos: a working monitor glows; an idle one barely; a cat that asks has a warm light behind it
      if (live && d < 0.99) {
        const strong = dark ? 1 : 0.62;
        if (s === 1) {
          const hz = 1.5 * (0.9 + 0.1 * Math.sin(T * 4 + ph));
          place(mm.halo, halos, x + SCREEN.x, FLOOR_Y + SCREEN.y, z + SCREEN.z + 0.06, hz, hz, hz);
          const c = col.state[1];
          mm.haloTint.setXYZW(halos++, c.r, c.g, c.b, 0.55 * strong * (1 - d));
        } else if (s === 2) {
          place(mm.halo, halos, x + SCREEN.x, FLOOR_Y + SCREEN.y, z + SCREEN.z + 0.06, 0.95, 0.95, 0.95);
          const c = col.state[2];
          mm.haloTint.setXYZW(halos++, c.r, c.g, c.b, (0.14 + 0.08 * Math.sin(T * 1.3 + ph)) * strong * (1 - d));
        } else {
          const hz = 1.55 * pop;
          place(mm.halo, halos, cx, headY[i], cz - 0.05, hz, hz, hz);
          const c = col.state[0];
          mm.haloTint.setXYZW(halos++, c.r, c.g, c.b, (0.3 + 0.2 * Math.sin(T * 5 + ph)) * strong * (1 - d));
        }
        // the pool of light on the floor: steady while working, pulsing while asking, breathing while idle
        const breathe = 0.5 + 0.5 * Math.sin(T * 1.3 + ph);
        const ps = (s === 0 ? 2.5 * (1 + 0.06 * Math.sin(T * 5 + ph)) : s === 1 ? 2.25 : 2.1 + 0.15 * breathe) * pop;
        place(mm.pool, pools, x, FLOOR_Y + 0.012, z + 0.05, ps, 1, ps);
        const a = s === 0 ? 0.46 : s === 1 ? 0.3 : 0.1 + 0.2 * breathe;
        const c = col.state[s];
        mm.poolTint.setXYZW(pools++, c.r, c.g, c.b, a * (dark ? 1 : 0.7) * (1 - d));
      }
    }

    // the furniture only moves when desks move or pop in
    if (staticDirty || moving) {
      for (let i = 0; i < n; i++) {
        const age = still ? 1 : (t - born[i]) / 0.55;
        const s = easeOutBack(Math.max(0, Math.min(1, age)));
        place(mm.top, i, curX[i], FLOOR_Y, curZ[i], s, s, s);
        mm.legs.setMatrixAt(i, m4);
        mm.frame.setMatrixAt(i, m4);
        mm.screen.setMatrixAt(i, m4);
        mm.chair.setMatrixAt(i, m4);
      }
      for (const mesh of [mm.top, mm.legs, mm.frame, mm.screen, mm.chair]) mesh.instanceMatrix.needsUpdate = true;
    }
    if (colorsDirty) {
      for (let i = 0; i < n; i++) {
        const s = code[i];
        const f = Math.max(FADE[ORDER[s]], dim[i] * 0.8);
        const pt = col.point[desks[i].cat];
        tmpC.copy(col.body).lerp(col.floor, f * 0.85);
        if (s === 3) tmpC.multiplyScalar(0.9);
        mm.body.setColorAt(i, tmpC);
        tmpC.copy(pt).lerp(col.floor, f * 0.85);
        mm.tail.setColorAt(i, tmpC);
        mm.catTint.setXYZW(i, pt.r, pt.g, pt.b, s === 3 ? 0.86 : 1);
        if (s !== 0) {
          tmpC.copy(col.state[s]);
          if (i === hover) tmpC.lerp(col.white, 0.25);
          mm.catRing.setXYZW(i, tmpC.r, tmpC.g, tmpC.b, RING[ORDER[s]]);
        }
      }
      mm.body.instanceColor!.needsUpdate = true;
      mm.tail.instanceColor!.needsUpdate = true;
      mm.catTint.needsUpdate = true;
    }
    mm.bubble.count = bubbles;
    mm.zee.count = zees;
    mm.halo.count = halos;
    mm.pool.count = pools;
    for (const mesh of [mm.cat, mm.body, mm.tail, mm.bubble, mm.zee, mm.halo, mm.pool]) mesh.instanceMatrix.needsUpdate = true;
    for (const a of [mm.catFade, mm.catRing, mm.bubbleTint, mm.zeeTint, mm.haloTint, mm.poolTint]) a.needsUpdate = true;
    mm.screen.instanceColor!.needsUpdate = true;
    const shadows = staticDirty || moving;
    staticDirty = false;
    colorsDirty = false;
    return shadows;
  }

  // the cat under a point (CSS px inside the canvas), nearest to the camera; -1 for none
  function pick(px: number, py: number, w: number, h: number, camera: THREE.PerspectiveCamera, touch: boolean): number {
    const focal = h / (2 * Math.tan((camera.fov * Math.PI) / 360));
    const minPx = mat.cat.uniforms.uMinPx.value as number;
    const maxBoost = mat.cat.uniforms.uMaxBoost.value as number;
    camPos.setFromMatrixPosition(camera.matrixWorld);
    camDir.setFromMatrixColumn(camera.matrixWorld, 2).multiplyScalar(-1);
    let best = -1;
    let bestDepth = Infinity;
    for (let i = 0; i < n; i++) {
      v.set(curX[i] + CAT.x, headY[i] || FLOOR_Y + HEAD_Y, curZ[i] + CAT.z);
      const depth = (v.x - camPos.x) * camDir.x + (v.y - camPos.y) * camDir.y + (v.z - camPos.z) * camDir.z;
      if (depth <= 0.1) continue;
      const size = headS[i] || HEAD;
      const k = Math.max(1, Math.min(maxBoost, minPx / ((size * focal) / depth)));
      const r = (0.5 * size * k * focal) / depth + (touch ? 10 : 2);
      v.project(camera);
      const sx = (v.x * 0.5 + 0.5) * w - px;
      const sy = (-v.y * 0.5 + 0.5) * h - py;
      if (sx * sx + sy * sy <= r * r && depth < bestDepth) (best = i), (bestDepth = depth);
    }
    return best;
  }

  const setHover = (i: number) => {
    if (i === hover) return false;
    hover = i;
    colorsDirty = true;
    return true;
  };
  // where a desk's cat is now (for tags and the camera)
  const catAt = (i: number, out: THREE.Vector3) => out.set(curX[i] + CAT.x, (headY[i] || FLOOR_Y + HEAD_Y) + (headS[i] || HEAD) * 0.62, curZ[i] + CAT.z);

  function dispose() {
    if (m) freeMeshes(m);
    m = null;
    Object.values(geo).forEach((g) => g.dispose());
    Object.values(mat).forEach((x) => x.dispose());
  }

  return { update, setFilter, paint, setMap, setFocal, step, pick, setHover, catAt, desk: (i: number) => desks[i], count: () => n, dispose };
}
export type DeskLayer = ReturnType<typeof buildDesks>;
