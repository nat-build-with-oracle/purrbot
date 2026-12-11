// Office 3D's run: builds the stage, the rooms and the desks, keeps them in step with what the page passes in, and
// animates them. The camera flies in once, then turns slowly around the office until someone touches it; a click or tap
// on a cat opens its session, a double-click or double-tap on a room flies in to it (Escape or the reset button flies
// back out). The loop runs only while the tab is visible, and with reduced motion only while something still moves;
// everything is disposed on unmount. OfficePage loads this module on demand, so three.js stays out of the main bundle.
import * as THREE from "three";
import { CSS2DObject } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import { catAtlas, glyphAtlas } from "./atlas";
import { type Plan, type SeatPlan, isNarrow } from "./layout";
import { type Desk, type Filter, type Office, STATE_WORD } from "./model";
import type { OfficePalette } from "./palette";
import { FLOOR_Y, buildDesks } from "./sceneDesks";
import { buildRooms } from "./sceneRooms";
import { buildStage } from "./sceneWorld";
import { t } from "../lib/i18n";

export type OfficeEvents = {
  onHover: (desk: Desk | null, x: number, y: number) => void;
  onOpen: (desk: Desk) => void;
  onFocus: (room: string | null) => void;
  onOrbit: (on: boolean) => void;
  onLost: () => void;
};
export type OfficeHandle = {
  update: (office: Office, plan: Plan, filter: Filter) => void;
  setFilter: (f: Filter) => void;
  paint: (p: OfficePalette) => void;
  focus: (room: string | null) => void;
  overview: () => void;
  setOrbit: (on: boolean) => void;
  // CSS px of HUD over the top and the bottom of the canvas: the office is framed in the band between
  setInsets: (top: number, bottom: number) => void;
  dispose: () => void;
};

const POLAR = 0.94; // ~54 degrees from straight down: the isometric feel
const AZIMUTH = Math.PI / 4;
const WIDE = { polar: POLAR, azimuth: AZIMUTH };
const NARROW = { polar: 0.8, azimuth: 0.2 }; // near the long office's front end, a little more from above
const TARGET_Y = 0.4; // the camera looks at the office's middle, a little above the floor
const easeInOut = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

export function createOffice(host: HTMLElement, opts: { phone: boolean; reduced: boolean; palette: OfficePalette; orbit: boolean } & OfficeEvents): OfficeHandle {
  const stage = buildStage(host, opts);
  const { renderer, canvas, labels, scene, camera, controls } = stage;
  const desks = buildDesks(scene, opts);
  const rooms = buildRooms(scene, (key) => focus(key));
  const still = opts.reduced;

  let alive = true;
  let raf = 0;
  let inFrame = false; // a frame is drawing now (see the loop below)
  let again = false; // something asked for one more frame while it drew
  let last = performance.now();
  let time = 0;
  let w = 1;
  let h = 1;
  let orbit = opts.orbit && !still;
  let touched = false; // the person moved the camera: stop framing the office for them
  let swayT = -1; // a narrow screen's sway: time since it started (-1: not swaying), around this azimuth
  let swayBase = 0;
  let focused: string | null = null;
  let plan: Plan | null = null;
  let framed: { x: number; z: number; r: number } | null = null;
  let filter: Filter = "all";
  let pal = opts.palette;
  const tween = { on: false, t0: 0, dur: 1, fromP: new THREE.Vector3(), toP: new THREE.Vector3(), fromT: new THREE.Vector3(), toT: new THREE.Vector3() };
  const sph = new THREE.Spherical();
  const tmp = new THREE.Vector3();
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), -FLOOR_Y);
  const hit = new THREE.Vector3();

  // the pictures: the glyphs now, the cats as soon as their images are in
  const glyphTex = new THREE.CanvasTexture(glyphAtlas());
  glyphTex.colorSpace = THREE.SRGBColorSpace;
  glyphTex.premultiplyAlpha = true;
  let catTex: THREE.Texture | null = null;
  desks.setMap(null, glyphTex);
  void catAtlas().then((c) => {
    if (!alive) return;
    catTex = new THREE.CanvasTexture(c);
    catTex.colorSpace = THREE.SRGBColorSpace;
    catTex.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
    desks.setMap(catTex, glyphTex);
    kick();
  });

  function paint(p: OfficePalette) {
    pal = p;
    stage.paint(p);
    desks.paint(p);
    rooms.paint(p);
    if (focused) showTags(focused);
    kick();
  }
  paint(pal);

  // ── the camera ──
  // Where it rests: the isometric diamond on a wide canvas; on a narrow one (a phone, a tablet beside the sidebar) the
  // office is planned long (layout.ts) and seen from near its front end, a little more from above, so it fills the
  // screen. It frames the office in the band the HUD leaves free (inset: CSS px of HUD at the top and the bottom).
  let inset = { top: 0, bottom: 0 };
  let narrow = false;
  const rest = () => (narrow ? NARROW : WIDE);
  // How far back the camera stands, looking from (polar, azimuth), for a box around the target (half sizes hx, hz; from
  // the floor up to where the cats' heads end) to fit that band. Each corner is checked in the camera's own axes; the
  // nearer ones count bigger, as perspective draws them.
  function fitBox(polar: number, azimuth: number, hx: number, hz: number, ty: number) {
    const tv = Math.tan((camera.fov * Math.PI) / 360);
    const tb = tv * Math.max(0.35, (h - inset.top - inset.bottom) / h);
    const th = tv * camera.aspect;
    const sp = Math.sin(polar), cp = Math.cos(polar), st = Math.sin(azimuth), ct = Math.cos(azimuth);
    const ax = Math.max(3, hx), az = Math.max(3, hz);
    let d = 0;
    for (let i = 0; i < 8; i++) {
      const x = i & 1 ? ax : -ax;
      const y = (i & 2 ? 2.3 : 0) - ty;
      const z = i & 4 ? az : -az;
      const right = x * ct - z * st;
      const up = -x * cp * st + y * sp - z * cp * ct;
      const ahead = -x * sp * st - y * cp - z * sp * ct; // how much farther from the camera than the target
      d = Math.max(d, Math.abs(right) / th - ahead, Math.abs(up) / tb - ahead);
    }
    return d * 1.05 + 0.8;
  }
  const officeFit = (polar: number, azimuth: number) => (plan ? fitBox(polar, azimuth, (plan.bounds.maxX - plan.bounds.minX) / 2, (plan.bounds.maxZ - plan.bounds.minZ) / 2, TARGET_Y) : 20);
  // the middle of the picture sits in the middle of that band, not under the HUD
  const offset = () => {
    const dy = Math.round((inset.bottom - inset.top) / 2);
    if (dy) camera.setViewOffset(w, h, 0, dy, w, h);
    else camera.clearViewOffset();
  };
  // after a size change, keep the office framed: snap to it, or steer a camera flight already on its way
  function reframe() {
    const was = narrow;
    narrow = isNarrow(w, h - inset.top - inset.bottom);
    if (!plan || touched || focused) return;
    if (!tween.on || was !== narrow) return overview(true);
    sph.setFromVector3(tmp.copy(tween.toP).sub(tween.toT));
    sph.radius = officeFit(sph.phi, sph.theta);
    tween.toP.setFromSpherical(sph).add(tween.toT);
  }
  function flyTo(target: THREE.Vector3, dist: number, polar?: number, azimuth?: number, instant = false, dur = 1) {
    sph.setFromVector3(tmp.copy(camera.position).sub(controls.target));
    const to = new THREE.Vector3().setFromSphericalCoords(dist, polar ?? Math.min(Math.max(sph.phi, 0.55), 1.1), azimuth ?? sph.theta).add(target);
    if (instant || still) {
      tween.on = false;
      controls.target.copy(target);
      camera.position.copy(to);
      controls.update();
    } else Object.assign(tween, { on: true, t0: time, dur }), tween.fromP.copy(camera.position), tween.toP.copy(to), tween.fromT.copy(controls.target), tween.toT.copy(target);
    kick();
  }
  // the whole office, framed again (and kept framed while the camera turns); a narrow screen also turns back to its
  // resting angle, since its office is planned long for that view
  function overview(instant = false) {
    if (!plan) return;
    touched = false;
    setFocus(null);
    const r = rest();
    sph.setFromVector3(tmp.copy(camera.position).sub(controls.target));
    const az = narrow ? r.azimuth : sph.theta;
    flyTo(new THREE.Vector3(plan.center.x, TARGET_Y, plan.center.z), officeFit(r.polar, az), r.polar, az, instant);
  }
  function focus(key: string | null) {
    if (!key) return overview();
    const b = rooms.box(key);
    if (!b) return;
    setFocus(key);
    sph.setFromVector3(tmp.copy(camera.position).sub(controls.target));
    const phi = Math.min(Math.max(sph.phi, 0.6), 1.0);
    flyTo(new THREE.Vector3(b.x, 0.7, b.z), Math.max(7, fitBox(phi, sph.theta, b.w / 2, b.d / 2, 0.7)), phi, undefined, false, 0.9);
  }
  function setFocus(key: string | null) {
    if (focused === key) return;
    focused = key;
    if (key) showTags(key);
    else clearTags();
    opts.onFocus(key);
  }
  const stopOrbit = () => {
    if (!orbit) return;
    orbit = false;
    opts.onOrbit(false);
  };
  controls.addEventListener("start", () => {
    touched = true;
    tween.on = false;
    stopOrbit();
    opts.onHover(null, 0, 0);
  });
  controls.addEventListener("change", () => kick());

  // ── the focused room's cats get a name tag ──
  let tags: { obj: CSS2DObject; i: number }[] = [];
  function clearTags() {
    for (const x of tags) (scene.remove(x.obj), x.obj.element.remove());
    tags = [];
  }
  function showTags(key: string) {
    clearTags();
    for (let i = 0; i < desks.count(); i++) {
      const d = desks.desk(i);
      if (d.room !== key) continue;
      const el = document.createElement("button");
      el.type = "button";
      el.className = "pointer-events-auto flex max-w-[150px] flex-col items-start rounded-lg border border-line bg-card/95 px-2 py-1 text-left shadow-[0_8px_20px_-12px_rgb(0_0_0/0.5)] backdrop-blur-sm transition-opacity duration-150 hover:border-ginger/60 data-[hide=1]:pointer-events-none data-[hide=1]:opacity-0";
      const title = document.createElement("span");
      title.className = "w-full truncate text-[11.5px] leading-4 font-semibold text-ink";
      title.textContent = d.title;
      const state = document.createElement("span");
      state.className = "flex items-center gap-1 text-[10.5px] leading-[14px] font-semibold";
      state.style.color = pal.state[d.state];
      state.textContent = `● ${STATE_WORD[d.state]}`;
      el.append(title, state);
      el.title = t("@title (@state): open the chat", { "@title": d.title, "@state": STATE_WORD[d.state] });
      el.addEventListener("pointerdown", (e) => e.stopPropagation());
      el.addEventListener("click", (e) => (e.stopPropagation(), opts.onOpen(d)));
      const obj = new CSS2DObject(el);
      obj.center.set(0.5, 0); // hangs under the cat, clear of its "!" and "z"s
      scene.add(obj);
      tags.push({ obj, i });
    }
  }

  // ── pointing: hover a cat (mouse), click or tap it to open, double-click or double-tap a room ──
  const local = (e: { clientX: number; clientY: number }) => {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  function roomUnder(x: number, y: number) {
    ndc.set((x / w) * 2 - 1, -(y / h) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    return ray.ray.intersectPlane(ground, hit) ? rooms.at(hit.x, hit.z) : null;
  }
  let hoverQueued = false;
  let hoverAt = { x: 0, y: 0 };
  const onMove = (e: PointerEvent) => {
    if (e.pointerType !== "mouse" || e.buttons) return;
    hoverAt = local(e);
    if (hoverQueued) return;
    hoverQueued = true;
    requestAnimationFrame(() => {
      hoverQueued = false;
      if (!alive) return;
      const i = desks.pick(hoverAt.x, hoverAt.y, w, h, camera, false);
      if (desks.setHover(i)) (canvas.style.cursor = i >= 0 ? "pointer" : ""), kick();
      opts.onHover(i >= 0 ? desks.desk(i) : null, hoverAt.x, hoverAt.y);
    });
  };
  const onLeave = () => {
    if (desks.setHover(-1)) kick();
    canvas.style.cursor = "";
    opts.onHover(null, 0, 0);
  };
  const pointers = new Set<number>();
  let down: { x: number; y: number; at: number; multi: boolean } | null = null;
  let lastTap = { at: -1e9, x: 0, y: 0 };
  const onDown = (e: PointerEvent) => {
    pointers.add(e.pointerId);
    if (pointers.size === 1) down = { ...local(e), at: performance.now(), multi: false };
    else if (down) down.multi = true;
  };
  const onUp = (e: PointerEvent) => {
    pointers.delete(e.pointerId);
    const d = down;
    if (!d || pointers.size > 0) return;
    down = null;
    const p = local(e);
    const touch = e.pointerType !== "mouse";
    if (d.multi || Math.hypot(p.x - d.x, p.y - d.y) > (touch ? 12 : 5) || performance.now() - d.at > 650) return;
    const now = performance.now();
    const double = now - lastTap.at < 400 && Math.hypot(p.x - lastTap.x, p.y - lastTap.y) < 32;
    lastTap = { at: double ? -1e9 : now, ...p };
    const i = desks.pick(p.x, p.y, w, h, camera, touch);
    if (i >= 0) return opts.onOpen(desks.desk(i));
    if (double) {
      const key = roomUnder(p.x, p.y);
      if (key) focus(key);
      else overview();
    }
  };
  const onCancel = (e: PointerEvent) => (pointers.delete(e.pointerId), (down = null));
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape" && focused) overview();
  };
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerleave", onLeave);
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("pointercancel", onCancel);
  addEventListener("keydown", onKey);

  // ── size, visibility, a lost GPU context ──
  const resize = () => {
    const nw = Math.max(1, host.clientWidth);
    const nh = Math.max(1, host.clientHeight);
    if (nw === w && nh === h) return kick();
    w = nw;
    h = nh;
    renderer.setSize(w, h, false);
    labels.setSize(w, h);
    camera.aspect = w / h;
    offset();
    desks.setFocal(h / (2 * Math.tan((camera.fov * Math.PI) / 360)));
    reframe();
    kick();
  };
  const ro = new ResizeObserver(resize);
  ro.observe(host);
  resize();
  const onVisible = () => {
    if (document.hidden) (cancelAnimationFrame(raf), (raf = 0));
    else kick();
  };
  document.addEventListener("visibilitychange", onVisible);
  const onLost = (e: Event) => {
    e.preventDefault();
    cancelAnimationFrame(raf);
    raf = 0;
    alive = false;
    opts.onLost();
  };
  canvas.addEventListener("webglcontextlost", onLost);

  // ── the loop ──
  // One frame at a time: a kick() while a frame is drawing (the controls report a change from inside it) only asks for
  // one more, and never queues a second callback beside the one the frame itself asks for (two per frame would double
  // every frame, and the page drowns in frames).
  function frame(now: number) {
    raf = 0;
    if (!alive || document.hidden) return;
    inFrame = true;
    again = false;
    let busy = false;
    try {
      busy = draw(now);
    } finally {
      inFrame = false;
    }
    // reduced motion: draw only while something still moves, then wait for the next change
    if (!still || again || busy) raf = requestAnimationFrame(frame);
  }
  function kick() {
    if (inFrame) return void (again = true);
    if (raf || !alive || document.hidden) return;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  }
  function draw(now: number): boolean {
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    time += dt;
    if (tween.on) {
      const k = Math.min(1, (time - tween.t0) / tween.dur);
      const e = easeInOut(k);
      controls.target.lerpVectors(tween.fromT, tween.toT, e);
      camera.position.lerpVectors(tween.fromP, tween.toP, e);
      if (k >= 1) tween.on = false;
    }
    if (plan) {
      // panning stays over the office
      const b = plan.bounds;
      controls.target.x = Math.min(b.maxX + 4, Math.max(b.minX - 4, controls.target.x));
      controls.target.z = Math.min(b.maxZ + 4, Math.max(b.minZ - 4, controls.target.z));
      controls.target.y = Math.min(3, Math.max(0, controls.target.y));
    }
    const auto = orbit && !tween.on;
    controls.autoRotate = auto && !narrow;
    const camMoved = controls.update(dt);
    // a narrow screen sways a little to either side instead of turning all the way round (its office is long)
    if (auto && narrow) {
      sph.setFromVector3(tmp.copy(camera.position).sub(controls.target));
      if (swayT < 0) (swayBase = sph.theta), (swayT = 0);
      swayT += dt;
      sph.theta = swayBase + 0.3 * Math.sin(swayT * 0.33);
      camera.position.setFromSpherical(sph).add(controls.target);
    } else swayT = -1;
    // while nobody has the camera, it keeps the whole office in frame as it turns
    if (plan && !touched && !focused && !tween.on) {
      sph.setFromVector3(tmp.copy(camera.position).sub(controls.target));
      const want = officeFit(sph.phi, sph.theta);
      if (Math.abs(want - sph.radius) > 0.01) {
        sph.radius += (want - sph.radius) * (still ? 1 : 1 - Math.exp(-dt * 1.6));
        camera.position.setFromSpherical(sph).add(controls.target);
      }
    }
    camera.updateMatrixWorld();
    const deskMoved = desks.step(time, dt, camera, still);
    const roomMoved = rooms.step(time, dt, camera, w, h, focused, still, inset.top);
    for (const tag of tags) {
      desks.catAt(tag.i, tag.obj.position);
      tag.obj.position.y = FLOOR_Y + 0.2;
      tag.obj.position.z += 0.42;
      // a tag under the HUD at the top hides
      const hide = (0.5 - tmp.copy(tag.obj.position).project(camera).y * 0.5) * h < inset.top ? "1" : "0";
      if (tag.obj.element.dataset.hide !== hide) tag.obj.element.dataset.hide = hide;
    }
    if (deskMoved || roomMoved) renderer.shadowMap.needsUpdate = true;
    renderer.render(scene, camera);
    labels.render(scene, camera);
    return tween.on || camMoved || deskMoved || roomMoved;
  }

  return {
    update(office, next, f) {
      if (!alive) return;
      const first = !plan;
      plan = next;
      filter = f;
      const seats = new Map<string, SeatPlan>(next.seats.map((s) => [s.id, s]));
      rooms.update(office.rooms, next.rooms);
      desks.update(office.desks, seats, filter, time);
      stage.frame(next.center, next.radius);
      controls.minDistance = 4;
      controls.maxDistance = fitBox(WIDE.polar, 0, next.radius, next.radius, TARGET_Y) * 1.8 + 10;
      if (focused && !office.rooms.some((r) => r.key === focused)) setFocus(null);
      else if (focused) showTags(focused);
      // frame the office until the person takes the camera; the first time, fly in
      const moved = !framed || Math.hypot(framed.x - next.center.x, framed.z - next.center.z) > 0.8 || Math.abs(framed.r - next.radius) > next.radius * 0.06;
      if (first) {
        framed = { x: next.center.x, z: next.center.z, r: next.radius };
        narrow = isNarrow(w, h - inset.top - inset.bottom);
        const r = rest();
        const target = new THREE.Vector3(next.center.x, TARGET_Y, next.center.z);
        const d = officeFit(r.polar, r.azimuth);
        if (still) flyTo(target, d, r.polar, r.azimuth, true);
        else {
          controls.target.copy(target);
          camera.position.setFromSphericalCoords(d * 1.75, 0.62, r.azimuth - 0.7).add(target);
          controls.update();
          flyTo(target, d, r.polar, r.azimuth, false, 1.8);
        }
      } else if (moved && !touched && !focused) {
        framed = { x: next.center.x, z: next.center.z, r: next.radius };
        overview();
      }
      kick();
    },
    setFilter(f) {
      filter = f;
      desks.setFilter(f);
      kick();
    },
    paint,
    focus,
    overview: () => overview(),
    setOrbit(on) {
      orbit = on && !still; // a camera flight under way finishes first (autoRotate waits for it)
      kick();
    },
    setInsets(top, bottom) {
      if (Math.abs(top - inset.top) < 1 && Math.abs(bottom - inset.bottom) < 1) return;
      inset = { top, bottom };
      offset();
      reframe();
      kick();
    },
    dispose() {
      alive = false;
      cancelAnimationFrame(raf);
      ro.disconnect();
      document.removeEventListener("visibilitychange", onVisible);
      removeEventListener("keydown", onKey);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerleave", onLeave);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onCancel);
      canvas.removeEventListener("webglcontextlost", onLost);
      clearTags();
      desks.dispose();
      rooms.dispose();
      glyphTex.dispose();
      catTex?.dispose();
      stage.dispose();
    },
  };
}
