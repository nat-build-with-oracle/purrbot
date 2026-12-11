// Office 3D's rooms: a pod per room (a floor slab and a low rim, rounded like the app's cards), a light along the rim
// in the room's most urgent state, a plant in the corner, a soft shade on the floor around it, and its name as an HTML
// label over the back rim (the look's own font and tokens; it hides when the room is too small on screen to read).
// Rooms glide when the plan changes; geometry is shared between rooms of the same size.
import * as THREE from "three";
import { CSS2DObject } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { type DeskState, type Room, STATE_WORD } from "./model";
import type { RoomPlan } from "./layout";
import type { OfficePalette } from "./palette";
import { FLOOR_Y } from "./sceneDesks";
import { flatQuad, shadeMaterial } from "./sceneShaders";
import { t } from "../lib/i18n";

const RIM_H = 0.36;
const RIM_T = 0.13;
const RADIUS = 0.6;

function rounded(w: number, d: number, r: number, hole = false) {
  const s = hole ? new THREE.Path() : new THREE.Shape();
  const x = -w / 2;
  const y = -d / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.absarc(x + w - r, y + r, r, -Math.PI / 2, 0, false);
  s.lineTo(x + w, y + d - r);
  s.absarc(x + w - r, y + d - r, r, 0, Math.PI / 2, false);
  s.lineTo(x + r, y + d);
  s.absarc(x + r, y + d - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(x, y + r);
  s.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5, false);
  return s;
}
const extrude = (shape: THREE.Shape, depth: number, y = 0) => new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 6 }).rotateX(-Math.PI / 2).translate(0, y, 0);
function ring(w: number, d: number, thick: number) {
  const s = rounded(w, d, RADIUS) as THREE.Shape;
  s.holes.push(rounded(w - 2 * thick, d - 2 * thick, Math.max(0.05, RADIUS - thick), true) as THREE.Path);
  return s;
}

function plantGeometry() {
  const paint = (g: THREE.BufferGeometry, hex: string) => {
    const c = new THREE.Color(hex);
    const flat = g.index ? g.toNonIndexed() : g;
    const n = flat.getAttribute("position").count;
    flat.setAttribute("color", new THREE.Float32BufferAttribute(Array.from({ length: n * 3 }, (_, i) => [c.r, c.g, c.b][i % 3]), 3));
    return flat;
  };
  const parts = [
    paint(new THREE.CylinderGeometry(0.2, 0.15, 0.3, 8).translate(0, 0.15, 0), "#b8775a"),
    paint(new THREE.IcosahedronGeometry(0.3, 0).scale(1, 1.25, 1).translate(0, 0.62, 0), "#4f9a62"),
    paint(new THREE.IcosahedronGeometry(0.2, 0).translate(0.14, 0.88, 0.05), "#66b679"),
  ];
  const g = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  return g;
}

type View = {
  key: string;
  group: THREE.Group;
  slab: THREE.Mesh;
  rim: THREE.Mesh;
  strip: THREE.Mesh;
  label: CSS2DObject;
  el: HTMLButtonElement;
  dot: HTMLSpanElement;
  name: HTMLSpanElement;
  meta: HTMLSpanElement;
  ask: HTMLSpanElement;
  w: number;
  d: number;
  size: string;
  tgtX: number;
  tgtZ: number;
  tier: string;
  room: Room;
  // the label on screen: its anchor (CSS px), its size as last measured (0: measure again), the tier it would like
  sx: number;
  sy: number;
  lw: number;
  lh: number;
  want: string;
};

export function buildRooms(scene: THREE.Scene, onPick: (key: string) => void) {
  const mat = {
    slab: new THREE.MeshLambertMaterial(),
    rim: new THREE.MeshLambertMaterial(),
    plant: new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }),
    shade: shadeMaterial(),
    strip: { need: new THREE.MeshBasicMaterial({ transparent: true, toneMapped: false }), work: new THREE.MeshBasicMaterial({ transparent: true, toneMapped: false }), idle: new THREE.MeshBasicMaterial({ transparent: true, toneMapped: false }) } as Partial<Record<DeskState, THREE.MeshBasicMaterial>>,
  };
  const stripOff = new THREE.MeshBasicMaterial({ visible: false });
  const plantGeo = plantGeometry();
  const shadeGeo = flatQuad();
  let cap = 0;
  let plants: THREE.InstancedMesh | null = null;
  let shades: THREE.InstancedMesh | null = null;
  const views = new Map<string, View>();
  let ranked: View[] = []; // the rooms in the model's order (pinned and urgent first): who keeps a label in a crowd
  let placed = new Float32Array(64); // the labels already placed this frame: x0, y0, x1, y1 each
  // geometry by room size, shared, freed when no room has that size any more
  const shapes = new Map<string, { slab: THREE.BufferGeometry; rim: THREE.BufferGeometry; strip: THREE.BufferGeometry; refs: number }>();
  let pal: OfficePalette | null = null;
  let dirty = true;
  const m4 = new THREE.Matrix4();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  const v3 = new THREE.Vector3();
  const right = new THREE.Vector3();

  function shapeFor(w: number, d: number) {
    const k = `${w.toFixed(2)}x${d.toFixed(2)}`;
    let s = shapes.get(k);
    if (!s) {
      s = { slab: extrude(rounded(w, d, RADIUS) as THREE.Shape, FLOOR_Y), rim: extrude(ring(w, d, RIM_T), RIM_H), strip: extrude(ring(w, d, RIM_T), 0.025, RIM_H), refs: 0 };
      shapes.set(k, s);
    }
    s.refs++;
    return { k, s };
  }
  function release(k: string) {
    const s = shapes.get(k);
    if (!s || --s.refs > 0) return;
    s.slab.dispose();
    s.rim.dispose();
    s.strip.dispose();
    shapes.delete(k);
  }

  function grow(need: number) {
    if (need <= cap && plants && shades) return;
    let size = Math.max(16, cap);
    while (size < need) size *= 2;
    for (const old of [plants, shades]) if (old) (scene.remove(old), old.dispose());
    plants = new THREE.InstancedMesh(plantGeo, mat.plant, size);
    plants.castShadow = true;
    shades = new THREE.InstancedMesh(shadeGeo, mat.shade, size);
    shades.renderOrder = -8;
    for (const x of [plants, shades]) (x.frustumCulled = false), (x.count = 0), scene.add(x);
    cap = size;
    dirty = true;
  }
  grow(16);

  function makeLabel(key: string) {
    const el = document.createElement("button");
    el.type = "button";
    el.className =
      "pointer-events-auto flex max-w-[240px] items-center gap-1.5 whitespace-nowrap rounded-full border border-line bg-card/90 py-[3px] pr-2.5 pl-2 text-[12px] leading-4 font-semibold text-ink shadow-[0_8px_22px_-12px_rgb(0_0_0/0.55)] backdrop-blur-sm transition-opacity duration-200 hover:border-ginger/60 focus-visible:border-ginger data-[focus=1]:border-ginger data-[tier=hide]:pointer-events-none data-[tier=hide]:opacity-0 data-[tier=name]:py-0.5 data-[tier=name]:text-[11px]";
    const dot = document.createElement("span");
    dot.className = "size-2 shrink-0 rounded-full";
    const name = document.createElement("span");
    name.className = "min-w-0 truncate";
    const meta = document.createElement("span");
    meta.className = "shrink-0 font-medium text-faint group-data-[tier=name]:hidden";
    const ask = document.createElement("span");
    ask.className = "hidden shrink-0 rounded-full bg-[#e8a33d] px-1.5 text-[11px] leading-4 font-bold text-[#2a1a03]";
    el.classList.add("group");
    el.append(dot, name, meta, ask);
    el.addEventListener("click", (e) => (e.stopPropagation(), onPick(key)));
    el.addEventListener("pointerdown", (e) => e.stopPropagation());
    return { el, dot, name, meta, ask };
  }

  function fill(v: View) {
    const r = v.room;
    const c = r.counts;
    v.name.textContent = r.name;
    v.meta.textContent = r.desks.length === 0 ? t("no sessions yet") : c.live > 0 ? t("@n live", { "@n": c.live }) : c.sleep > 0 ? t("@n asleep", { "@n": c.sleep }) : t("quiet");
    v.ask.textContent = t("@n needs you", { "@n": c.need });
    v.ask.classList.toggle("hidden", c.need === 0);
    const sessions = r.desks.length === 1 ? t("@n session", { "@n": r.desks.length }) : t("@n sessions", { "@n": r.desks.length });
    v.el.title = t("@summary. Double-click the room or click here to look closer.", {
      "@summary": [`${r.name}: ${sessions}`, c.live ? t("@n live", { "@n": c.live }) : "", c.work ? t("@n working", { "@n": c.work }) : "", c.need ? t("@n needs you", { "@n": c.need }) : ""]
        .filter(Boolean)
        .join(", "),
    });
    v.el.setAttribute("aria-label", v.el.title);
    if (pal) v.dot.style.background = r.desks.length ? pal.state[r.state] : pal.line;
    v.lw = 0; // its text changed: measure it again
  }

  function update(rooms: Room[], plans: RoomPlan[]) {
    grow(rooms.length);
    const plan = new Map(plans.map((p) => [p.key, p]));
    const seen = new Set<string>();
    for (const room of rooms) {
      const p = plan.get(room.key);
      if (!p) continue;
      seen.add(room.key);
      let v = views.get(room.key);
      if (!v) {
        const { k, s } = shapeFor(p.w, p.d);
        const group = new THREE.Group();
        group.position.set(p.x, 0, p.z);
        const slab = new THREE.Mesh(s.slab, mat.slab);
        slab.receiveShadow = true;
        const rim = new THREE.Mesh(s.rim, mat.rim);
        rim.castShadow = true;
        rim.receiveShadow = true;
        const strip = new THREE.Mesh(s.strip, stripOff);
        const parts = makeLabel(room.key);
        const label = new CSS2DObject(parts.el);
        label.center.set(0.5, 1); // the label's bottom edge sits on the back rim
        group.add(slab, rim, strip, label);
        scene.add(group);
        v = { key: room.key, group, slab, rim, strip, label, ...parts, w: p.w, d: p.d, size: k, tgtX: p.x, tgtZ: p.z, tier: "", room, sx: 0, sy: 0, lw: 0, lh: 0, want: "full" };
        views.set(room.key, v);
      } else if (Math.abs(v.w - p.w) > 1e-3 || Math.abs(v.d - p.d) > 1e-3) {
        const { k, s } = shapeFor(p.w, p.d);
        release(v.size);
        v.slab.geometry = s.slab;
        v.rim.geometry = s.rim;
        v.strip.geometry = s.strip;
        v.size = k;
        v.w = p.w;
        v.d = p.d;
      }
      v.room = room;
      v.tgtX = p.x;
      v.tgtZ = p.z;
      v.label.position.set(0, RIM_H + 0.35, -p.d / 2);
      v.strip.material = (room.desks.length && mat.strip[room.state]) || stripOff;
      fill(v);
    }
    for (const [k, v] of views)
      if (!seen.has(k)) {
        scene.remove(v.group);
        v.label.element.remove();
        release(v.size);
        views.delete(k);
      }
    ranked = rooms.map((r) => views.get(r.key)).filter((v): v is View => Boolean(v));
    if (placed.length < ranked.length * 4) placed = new Float32Array(ranked.length * 8);
    dirty = true;
  }

  function paint(p: OfficePalette) {
    pal = p;
    mat.slab.color.set(p.room);
    mat.rim.color.set(p.rim);
    mat.shade.uniforms.uColor.value.set(p.dark ? "#000000" : p.ink);
    mat.shade.uniforms.uStrength.value = p.dark ? 0.42 : 0.1;
    for (const s of ["need", "work", "idle"] as const) mat.strip[s]!.color.set(p.state[s]);
    for (const v of views.values()) fill(v);
  }

  // Glide, pulse the asking rooms' light, and size each label to what the room shows on screen. A label that would sit
  // under the HUD at the top (clipTop, CSS px) hides, and so does one that would cover a label of a room ahead of it
  // in line (the focused room's always shows).
  function step(now: number, dt: number, camera: THREE.PerspectiveCamera, w: number, h: number, focus: string | null, still: boolean, clipTop = 0): boolean {
    const ease = still ? 1 : 1 - Math.exp(-dt * 6);
    let moving = false;
    mat.strip.need!.opacity = still ? 0.9 : 0.6 + 0.4 * Math.sin(now * 5);
    mat.strip.work!.opacity = 0.85;
    mat.strip.idle!.opacity = 0.45;
    right.setFromMatrixColumn(camera.matrixWorld, 0).normalize();
    let i = 0;
    for (const v of views.values()) {
      const g = v.group.position;
      const dx = v.tgtX - g.x;
      const dz = v.tgtZ - g.z;
      if (Math.abs(dx) + Math.abs(dz) > 0.002) {
        g.x += dx * ease;
        g.z += dz * ease;
        moving = true;
      } else if (dx || dz) (g.x = v.tgtX), (g.z = v.tgtZ), (moving = true);
      if (moving || dirty) {
        m4.makeTranslation(g.x + v.w / 2 - 0.62, FLOOR_Y, g.z - v.d / 2 + 0.62);
        plants!.setMatrixAt(i, m4);
        m4.makeScale(v.w + 1.7, 1, v.d + 1.7).setPosition(g.x, 0.003, g.z);
        shades!.setMatrixAt(i, m4);
      }
      i++;
      // how wide the room is on screen decides what its label shows
      v1.set(g.x, 0.6, g.z).addScaledVector(right, v.w / 2).project(camera);
      v2.set(g.x, 0.6, g.z).addScaledVector(right, -v.w / 2).project(camera);
      const px = Math.hypot((v1.x - v2.x) * w, (v1.y - v2.y) * h) / 2;
      v3.set(g.x, FLOOR_Y + RIM_H + 0.35, g.z - v.d / 2).project(camera);
      v.sx = (0.5 + v3.x * 0.5) * w;
      v.sy = (0.5 - v3.y * 0.5) * h;
      v.want = v.sy - 22 < clipTop ? "hide" : v.key === focus || px >= 150 ? "full" : px >= 64 ? "name" : "hide";
      const f = v.key === focus ? "1" : "0";
      if (v.el.dataset.focus !== f) v.el.dataset.focus = f;
    }
    // in line order, each label takes its place unless one ahead of it is there already
    let n = 0;
    for (const v of ranked) {
      let tier = v.want;
      if (tier !== "hide") {
        if (!v.lw) (v.lw = v.el.offsetWidth), (v.lh = v.el.offsetHeight); // once per change of text or tier
        const x0 = v.sx - v.lw / 2 - 3, x1 = v.sx + v.lw / 2 + 3, y0 = v.sy - v.lh - 2, y1 = v.sy + 2;
        let clear = true;
        if (v.key !== focus)
          for (let k = 0; k < n && clear; k += 4) if (x0 < placed[k + 2] && x1 > placed[k] && y0 < placed[k + 3] && y1 > placed[k + 1]) clear = false;
        if (clear) (placed[n] = x0), (placed[n + 1] = y0), (placed[n + 2] = x1), (placed[n + 3] = y1), (n += 4);
        else tier = "hide";
      }
      if (tier !== v.tier) {
        if ((tier === "name") !== (v.tier === "name")) v.lw = 0; // the name-only label is narrower
        v.tier = tier;
        v.el.dataset.tier = tier;
      }
    }
    plants!.count = shades!.count = views.size;
    if (moving || dirty) (plants!.instanceMatrix.needsUpdate = true), (shades!.instanceMatrix.needsUpdate = true);
    const was = dirty;
    dirty = false;
    return moving || was;
  }

  // the room under a point of the floor, where the rooms stand now
  function at(x: number, z: number): string | null {
    for (const v of views.values()) if (Math.abs(x - v.group.position.x) <= v.w / 2 && Math.abs(z - v.group.position.z) <= v.d / 2) return v.key;
    return null;
  }
  const box = (key: string) => {
    const v = views.get(key);
    return v ? { x: v.tgtX, z: v.tgtZ, w: v.w, d: v.d } : null;
  };

  function dispose() {
    for (const v of views.values()) (scene.remove(v.group), v.label.element.remove());
    views.clear();
    for (const s of shapes.values()) (s.slab.dispose(), s.rim.dispose(), s.strip.dispose());
    shapes.clear();
    for (const x of [plants, shades]) if (x) (scene.remove(x), x.dispose());
    plantGeo.dispose();
    shadeGeo.dispose();
    for (const x of [mat.slab, mat.rim, mat.plant, mat.shade, stripOff, ...Object.values(mat.strip)]) x?.dispose();
  }

  return { update, paint, step, at, box, dispose };
}
export type RoomLayer = ReturnType<typeof buildRooms>;
