// Office 3D (Nat 2026-12-07: "go with office 3d … make that super cool"): the god view in 3D. Every bot is a room (the
// app's own grouping, bots.ts: a repo with all its worktrees, an Oracle by name; in a team workspace, its members), every
// session a Siamese cat at a desk, and what each one does shows at a glance: a glowing monitor and a bobbing cat work,
// an amber "!" asks you, a soft light breathes in an open pane, drifting "z"s sleep, a faded cat is not live.
// Route #/office; #/office?demo=48 shows a made-up fleet. The data is what the app already polls (sessions, herdr,
// working, waiting) plus GET /api/keep for the Sleep choices. The three.js scene loads on demand (runOffice.ts); the
// list stands in when there is no WebGL, and on request.
import { useEffect, useMemo, useRef, useState } from "react";
import { useLive } from "../lib/data";
import type { BusEventType } from "../lib/bus";
import { Box, Info, List, Maximize2, Orbit, Pause, X } from "lucide-react";
import type { HerdrAgent, SessionInfo, Workspace } from "../lib/api";
import { botKeyOf } from "../lib/bots";
import { useSize } from "../mobile/useSize";
import { ago } from "../lib/util";
import { demoFleet, isDemoId } from "./demo";
import { isNarrow, layoutAspect, planOffice } from "./layout";
import { type Desk, type Filter, type KeepEntry, type Office, FILTERS, STATE_WORD, buildOffice, passes, steadyOrder } from "./model";
import { type OfficePalette, readPalette } from "./palette";
import { CatFace, OfficeList, StatePill } from "./OfficeList";
import type { OfficeHandle } from "./runOffice";
import { t } from "../lib/i18n";
import { useWorkspace } from "../workspace/context";

type Props = { sessions: SessionInfo[] | null; herdr: HerdrAgent[]; working: string[]; waiting: string[]; ws: Workspace | null; pinned: string[]; machine: string | null; demo?: number };

const keyOf = (cwd: string) => {
  const k = botKeyOf(cwd);
  return { key: k.key, name: k.key ? k.name : t("Elsewhere") };
};

function useMedia(q: string) {
  const [on, setOn] = useState(() => matchMedia(q).matches);
  useEffect(() => {
    const mq = matchMedia(q);
    const f = () => setOn(mq.matches);
    mq.addEventListener("change", f);
    return () => mq.removeEventListener("change", f);
  }, [q]);
  return on;
}

// three.js needs WebGL 2; ask once, and give the test context straight back (iOS keeps only a few)
function hasWebGL() {
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    return Boolean(gl);
  } catch {
    return false;
  }
}

// the look's colours, again whenever the theme switch (or a look) changes them
function usePalette() {
  const [p, setP] = useState<OfficePalette>(readPalette);
  useEffect(() => {
    const mo = new MutationObserver(() => setP(readPalette()));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-skin"] });
    return () => mo.disconnect();
  }, []);
  return p;
}

// each session's Sleep choice (keep.ts); a server without /api/keep just has none
const KEEP_EVENTS: BusEventType[] = ["agents.changed"];
function useKeep(on: boolean) {
  const [keep, setKeep] = useState<Record<string, KeepEntry> | null>(null);
  // again when a pane moves (the keeper wakes and sleeps panes: bus agents.changed), on focus and a slow safety poll
  useLive(
    KEEP_EVENTS,
    () =>
      void fetch("/api/keep")
        .then((r) => (r.ok ? r.json() : null))
        .then((k) => setKeep(k && typeof k === "object" && !Array.isArray(k) && !("error" in k) ? (k as Record<string, KeepEntry>) : null))
        .catch(() => {}),
    { enabled: on },
  );
  return keep;
}

export function OfficePage({ sessions, herdr, working, waiting, ws, pinned, machine, demo }: Props) {
  const size = useSize();
  const phone = size === "phone";
  const reduced = useMedia("(prefers-reduced-motion: reduce)");
  const webgl = useMemo(hasWebGL, []);
  const palette = usePalette();
  const keep = useKeep(!demo);
  const { switchTo } = useWorkspace();
  const [view, setView] = useState<"3d" | "list">(() => (localStorage.getItem("purrbot-office-view") === "list" ? "list" : "3d"));
  const [filter, setFilter] = useState<Filter>("all");
  const [orbit, setOrbit] = useState(true);
  const [focus, setFocus] = useState<string | null>(null);
  const [legend, setLegend] = useState(false);
  const [lost, setLost] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [hover, setHover] = useState<Desk | null>(null);
  const tip = useRef<HTMLDivElement>(null);
  const scene = useRef<OfficeHandle | null>(null);
  const [tick, setTick] = useState(() => Date.now());
  useEffect(() => {
    if (!demo) return;
    const timer = setInterval(() => setTick(Date.now()), 5000);
    return () => clearInterval(timer);
  }, [demo]);
  useEffect(() => {
    localStorage.setItem("purrbot-office-view", view);
  }, [view]);
  useEffect(() => {
    if (!note) return;
    const timer = setTimeout(() => setNote(null), 4000);
    return () => clearTimeout(timer);
  }, [note]);

  // a team workspace shows its own people: panes and asks of its members' folders only
  const office: Office | null = useMemo(() => {
    if (demo) return buildOffice({ ...demoFleet(demo, tick), now: tick, keyOf });
    if (!sessions) return null;
    let h = herdr;
    let wk = working;
    let wt = waiting;
    if (ws) {
      const keys = new Set(ws.bots.map((b) => botKeyOf(b.cwd).key));
      const ids = new Set(sessions.map((s) => s.sessionId));
      h = herdr.filter((a) => ids.has(a.sessionId) || keys.has(botKeyOf(a.cwd ?? "").key));
      for (const a of h) ids.add(a.sessionId);
      wk = working.filter((x) => ids.has(x));
      wt = waiting.filter((x) => ids.has(x));
    }
    return buildOffice({ sessions, herdr: h, working: wk, waiting: wt, keep, bots: ws?.bots, pinned, now: Date.now(), keyOf });
  }, [demo, tick, sessions, herdr, working, waiting, keep, ws, pinned]);

  const show3d = view === "3d" && webgl && !lost;
  // the canvas, and how much of it the HUD covers at the top and the bottom: the camera frames the office in the band
  // between, and a narrow band (taller than wide) gets a long office (layout.ts)
  const pageBox = useRef<HTMLDivElement>(null);
  const topHud = useRef<HTMLDivElement>(null);
  const bottomHud = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0, top: 0, bottom: 0 });
  useEffect(() => {
    if (!show3d) return;
    const measure = () => {
      const p = pageBox.current?.getBoundingClientRect();
      const topBox = topHud.current?.getBoundingClientRect();
      const b = bottomHud.current?.getBoundingClientRect();
      if (!p || !topBox || !b) return;
      const next = { w: Math.round(p.width), h: Math.round(p.height), top: Math.round(topBox.bottom - p.top), bottom: Math.round(p.bottom - b.top) };
      setBox((x) => (x.w === next.w && x.h === next.h && x.top === next.top && x.bottom === next.bottom ? x : next));
    };
    measure();
    const ro = new ResizeObserver(measure);
    for (const el of [pageBox.current, topHud.current, bottomHud.current]) if (el) ro.observe(el);
    return () => ro.disconnect();
  }, [show3d]);
  const insets = useMemo(() => ({ top: box.top, bottom: box.bottom }), [box.top, box.bottom]);
  const narrow = box.w ? isNarrow(box.w, box.h - box.top - box.bottom) : phone;

  // rooms keep their place: ranked freely for the first seconds (while the polls come in), steady after that
  const order = useRef(new Map<string, number>());
  const since = useRef(0);
  const plan = useMemo(() => {
    if (!office) return null;
    if (!since.current) since.current = Date.now();
    const rooms = steadyOrder(office.rooms, order.current, Date.now() - since.current < 4000);
    return { rooms, plan: planOffice(rooms, layoutAspect(narrow)) };
  }, [office, narrow]);
  const c = office?.counts;
  const onOpen = (d: Desk) => {
    if (isDemoId(d.id)) return setNote(t("A demo cat (@title): there is no chat behind it.", { "@title": d.title }));
    location.hash = `#/s/${d.id}`;
  };
  const hrefOf = (d: Desk) => (isDemoId(d.id) ? undefined : `#/s/${d.id}`);
  const onHover = (d: Desk | null, x: number, y: number) => {
    setHover((h) => (h?.id === d?.id ? h : d));
    const el = tip.current;
    if (!el || !d) return;
    const area = el.parentElement!.getBoundingClientRect();
    const left = Math.min(x + 16, area.width - el.offsetWidth - 12);
    const top = y + 18 + el.offsetHeight > area.height - 8 ? y - el.offsetHeight - 12 : y + 18;
    el.style.transform = `translate(${Math.max(8, left)}px, ${Math.max(8, top)}px)`;
  };

  const chip = (on: boolean) =>
    `flex shrink-0 items-center rounded-full border py-1.5 leading-4 font-semibold backdrop-blur-md transition-colors ${phone ? "gap-1 px-2 text-[12.5px]" : "gap-1.5 px-3 text-[13px]"} ${on ? "border-ink bg-ink text-bg" : "border-line bg-card/85 text-soft hover:text-ink"}`;
  const needText = c?.need ? { color: palette.dark ? palette.state.need : "#9a5f10" } : undefined;
  const iconBtn = "grid size-9 shrink-0 place-items-center rounded-full border border-line bg-card/85 text-soft backdrop-blur-md hover:text-ink disabled:opacity-40";
  const countOf = (f: Filter) => (!c ? 0 : f === "all" ? c.desks : f === "live" ? c.live : f === "work" ? c.work : c.need);

  const header = (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-start gap-3">
        <div className="pointer-events-auto min-w-0 flex-1">
          <p className="text-[13.5px] leading-5 text-soft tabular" aria-live="polite">
            {c && phone ? (
              // a phone has room for the two that matter; the chips below carry every count
              <>
                <span className="font-semibold text-ink">{t("@n live", { "@n": c.live })}</span>
                {" · "}
                {c.need ? (
                  <span className="font-semibold" style={needText}>
                    {c.need === 1 ? t("@n needs you", { "@n": c.need }) : t("@n need you", { "@n": c.need })}
                  </span>
                ) : (
                  t("@n working", { "@n": c.work })
                )}
              </>
            ) : c ? (
              <>
                <span className="font-semibold text-ink">{t("@n live", { "@n": c.live })}</span>
                {" · "}
                {t("@n working", { "@n": c.work })}
                {" · "}
                <span className="font-semibold" style={needText}>
                  {c.need === 1 ? t("@n needs you", { "@n": c.need }) : t("@n need you", { "@n": c.need })}
                </span>
                {(!box.w || box.w >= 720) && (
                  <span className="text-faint">
                    {" · "}
                    {office!.rooms.length === 1 ? t("@n room", { "@n": office!.rooms.length }) : t("@n rooms", { "@n": office!.rooms.length })}
                    {machine && !demo ? ` · ${machine}` : ""}
                  </span>
                )}
              </>
            ) : (
              t("Opening the office…")
            )}
          </p>
        </div>
        <div className="pointer-events-auto flex shrink-0 items-center gap-2">
          {demo && (
            <a href="#/office" title={t("Leave the demo: back to the real office")} className="flex items-center gap-1 rounded-full bg-ginger-wash px-2.5 py-1 text-[12px] leading-4 font-semibold text-ginger">
              {phone ? t("Demo") : t("Demo · @n cats", { "@n": c?.desks ?? 0 })} <X size={12} />
            </a>
          )}
          <div role="group" aria-label={t("View")} className="flex rounded-full border border-line bg-card/85 p-0.5 backdrop-blur-md">
            {(
              [
                ["3d", "3D", Box],
                ["list", t("List"), List],
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                aria-pressed={view === id}
                disabled={id === "3d" && !webgl}
                title={id === "3d" && !webgl ? t("3D needs WebGL, which this browser has turned off") : t("@label view", { "@label": label })}
                onClick={() => (setView(id), id === "3d" && setLost(false))}
                className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12.5px] leading-4 font-semibold disabled:opacity-40 ${view === id ? "bg-ink text-bg" : "text-soft hover:text-ink"}`}
              >
                <Icon size={13} strokeWidth={2.2} /> {label}
              </button>
            ))}
          </div>
        </div>
      </div>
      <div role="group" aria-label={t("Show")} className={`pointer-events-auto -mx-1 flex overflow-x-auto px-1 pb-1 [scrollbar-width:none]! ${phone ? "gap-1" : "flex-wrap gap-1.5"}`}>
        {FILTERS.map((f) => (
          <button key={f.id} type="button" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)} className={chip(filter === f.id)}>
            {f.id === "need" && <span className="size-2 rounded-full" style={{ background: palette.state.need }} />}
            {f.id === "work" && <span className="size-2 rounded-full" style={{ background: palette.state.work }} />}
            {f.label}
            <span className={`tabular ${filter === f.id ? "opacity-70" : "text-faint"}`}>{countOf(f.id)}</span>
          </button>
        ))}
      </div>
    </div>
  );

  const legendItems = (
    <ul className="flex flex-col gap-1.5 text-[12.5px] leading-4 text-soft">
      <li className="flex items-center gap-2">
        <span className="grid size-4 place-items-center rounded-full text-[10px] font-black text-white" style={{ background: "#e8a33d" }}>!</span> {t("Needs you")}
      </li>
      <li className="flex items-center gap-2">
        <span className="size-4 rounded-full" style={{ background: palette.state.work, boxShadow: `0 0 10px 1px ${palette.state.work}` }} /> {t("Working: the monitor glows")}
      </li>
      <li className="flex items-center gap-2">
        <span className="size-4 rounded-full opacity-80" style={{ background: palette.state.idle }} /> {t("Live, idle: a soft light breathes")}
      </li>
      <li className="flex items-center gap-2">
        <span className="grid size-4 place-items-center text-[13px] leading-none font-extrabold" style={{ color: palette.state.sleep }}>z</span> {t("Asleep: wakes on a message")}
      </li>
      <li className="flex items-center gap-2">
        <span className="size-4 rounded-full border-2 opacity-70" style={{ borderColor: palette.state.off }} /> {t("Not live: faded")}
      </li>
    </ul>
  );

  const hint = phone ? t("Drag to turn · pinch to zoom · tap a cat to open") : t("Drag to turn · scroll to zoom · double-click a room · click a cat to open");

  return (
    <div ref={pageBox} className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-bg">
      {show3d ? (
        <>
          <div
            role="region"
            aria-roledescription={t("3D office")}
            aria-label={c ? t("Office: @rooms rooms, @live sessions live, @work working, @need need you. The List view reads the same as text.", { "@rooms": office!.rooms.length, "@live": c.live, "@work": c.work, "@need": c.need }) : t("Office")}
            className="absolute inset-0"
          >
            {office && plan && (
              <OfficeScene
                office={office}
                plan={plan.plan}
                filter={filter}
                palette={palette}
                phone={phone}
                reduced={reduced}
                orbit={orbit}
                insets={insets}
                api={scene}
                onHover={onHover}
                onOpen={onOpen}
                onFocus={setFocus}
                onOrbit={setOrbit}
                onLost={() => setLost(true)}
              />
            )}
          </div>
          {/* a team workspace with nobody live in it, while this computer has live agents: say so, one click to see them */}
          {office && ws && !demo && office.rooms.length > 0 && c && c.live === 0 && herdr.length > 0 && (
            <div className="pointer-events-none absolute inset-0 grid place-items-center p-6">
              <div className="pointer-events-auto max-w-[380px] rounded-[18px] border border-line bg-card/95 p-5 text-center shadow-lg backdrop-blur-md">
                <p className="text-[16px] leading-6 font-semibold text-ink">{t("Nobody from @ws is live", { "@ws": ws.name })}</p>
                <p className="mt-1 text-[14px] leading-5 text-soft">{t("This office shows this workspace's bots only. @n agents are live on this computer.", { "@n": herdr.length })}</p>
                <button
                  type="button"
                  onClick={() => switchTo("local", { stay: true })}
                  className="mt-3 inline-flex rounded-full bg-ginger-fill px-4 py-2 text-[13.5px] leading-4 font-semibold text-ginger-ink hover:bg-ginger-hover"
                >
                  {t("Show this computer")}
                </button>
              </div>
            </div>
          )}
          {office && office.rooms.length === 0 && (
            <div className="pointer-events-none absolute inset-0 grid place-items-center p-6">
              <div className="pointer-events-auto max-w-[340px] rounded-[18px] border border-line bg-card/95 p-5 text-center shadow-lg backdrop-blur-md">
                <p className="text-[16px] leading-6 font-semibold text-ink">{t("Nobody is in the office yet")}</p>
                <p className="mt-1 text-[14px] leading-5 text-soft">{t("Start a session and its cat takes a desk here.")}</p>
                <a href="#/new" className="mt-3 inline-flex rounded-full bg-ginger-fill px-4 py-2 text-[13.5px] leading-4 font-semibold text-ginger-ink hover:bg-ginger-hover">
                  {t("New chat")}
                </a>
              </div>
            </div>
          )}
          {/* the HUD: what is going on and the filters on top, the key and the camera at the bottom */}
          <div ref={topHud} className={`pointer-events-none absolute inset-x-0 top-0 z-10 bg-linear-to-b from-bg from-50% to-transparent px-4 pb-4 sm:px-6 pt-3 sm:pt-4`}>{header}</div>
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex items-end justify-between gap-3 bg-linear-to-t from-bg/80 to-transparent px-4 pt-8 pb-3 sm:px-6 sm:pb-5">
            <div className="pointer-events-auto flex min-w-0 flex-col items-start gap-2">
              {(legend || size === "desktop") && <div className="rounded-[14px] border border-line bg-card/90 px-3 py-2.5 shadow-[0_10px_30px_-18px_rgb(0_0_0/0.5)] backdrop-blur-md">{legendItems}</div>}
              {size !== "desktop" && (
                <button type="button" aria-expanded={legend} onClick={() => setLegend(!legend)} className="flex items-center gap-1.5 rounded-full border border-line bg-card/85 px-3 py-1.5 text-[12.5px] leading-4 font-semibold text-soft backdrop-blur-md hover:text-ink">
                  <Info size={13} /> {legend ? t("Hide key") : t("Key")}
                </button>
              )}
              {!phone && <p className="text-[11.5px] leading-4 text-faint">{reduced ? t("Reduced motion: the camera stays still. @hint", { "@hint": hint }) : hint}</p>}
            </div>
            <div ref={bottomHud} className="pointer-events-auto flex shrink-0 items-center gap-2">
              {focus && (
                <button type="button" onClick={() => scene.current?.overview()} className="flex h-9 items-center gap-1.5 rounded-full border border-line bg-card/85 px-3 text-[12.5px] font-semibold text-ink backdrop-blur-md hover:border-ginger/50">
                  <X size={13} /> {t("Whole office")}
                </button>
              )}
              <button
                type="button"
                aria-pressed={orbit && !reduced}
                disabled={reduced}
                onClick={() => setOrbit(!orbit)}
                title={reduced ? t("Reduced motion is on: the camera stays still") : orbit ? t("Stop turning") : t("Turn slowly around the office")}
                aria-label={orbit ? t("Stop turning") : t("Turn slowly around the office")}
                className={iconBtn}
              >
                {orbit && !reduced ? <Pause size={15} /> : <Orbit size={16} />}
              </button>
              <button type="button" onClick={() => scene.current?.overview()} title={t("See the whole office")} aria-label={t("See the whole office")} className={iconBtn}>
                <Maximize2 size={15} />
              </button>
            </div>
          </div>
          {/* a cat under the mouse: who it is and what it does */}
          <div ref={tip} aria-hidden="true" className={`pointer-events-none absolute top-0 left-0 z-20 w-[250px] rounded-[14px] border border-line bg-card/95 p-2.5 shadow-[0_14px_34px_-16px_rgb(0_0_0/0.55)] backdrop-blur-md transition-opacity duration-100 ${hover ? "opacity-100" : "opacity-0"}`}>
            {hover && (
              <div className="flex gap-2.5">
                <CatFace desk={hover} size={40} palette={palette} />
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="line-clamp-2 text-[13.5px] leading-[18px] font-semibold text-ink">{hover.title}</span>
                  <span className="truncate text-[12px] leading-4 text-faint">
                    {office?.rooms.find((r) => r.key === hover.room)?.name} · {ago(hover.at)}
                  </span>
                  <span className="flex items-center gap-1.5">
                    <StatePill desk={hover} palette={palette} />
                    <span className="text-[11.5px] text-faint">{t("click to open")}</span>
                  </span>
                </div>
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className={`mx-auto flex max-w-[1180px] flex-col gap-4 px-4 pb-8 sm:px-6 pt-3 sm:pt-4`}>
            {header}
            {(lost || !webgl) && (
              <p className="rounded-[12px] border border-line bg-raise/60 px-3 py-2 text-[13px] leading-5 text-soft">
                {lost ? t("The 3D view stopped (the graphics card reset it, or it could not start). The List shows the same; 3D can start again from the switch above.") : t("3D needs WebGL, which this browser has turned off: here is the same office as a list.")}
              </p>
            )}
            {office ? <OfficeList office={office} filter={filter} palette={palette} hrefOf={hrefOf} onOpen={onOpen} /> : <p className="py-6 text-[14px] text-soft">{t("Opening the office…")}</p>}
          </div>
        </div>
      )}
      {note && (
        <div role="status" className="pointer-events-none absolute inset-x-0 bottom-20 z-30 flex justify-center px-4">
          <span className="max-w-full truncate rounded-full border border-line bg-card px-4 py-2 text-[13px] text-soft shadow-lg">{note}</span>
        </div>
      )}
      <p className="sr-only">
        {office ? office.rooms.map((r) => `${r.name}: ${r.desks.filter((d) => passes(d.state, filter)).map((d) => `${d.title}, ${STATE_WORD[d.state]}`).join("; ") || t("no sessions")}`).join(". ") : ""}
      </p>
    </div>
  );
}

// The three.js scene, loaded on demand; its handle goes to `api` for the HUD's buttons. Remade when the screen class or
// the motion setting changes (the camera and its controls are built for them).
function OfficeScene(p: {
  office: Office;
  plan: ReturnType<typeof planOffice>;
  filter: Filter;
  palette: OfficePalette;
  phone: boolean;
  reduced: boolean;
  orbit: boolean;
  insets: { top: number; bottom: number };
  api: React.MutableRefObject<OfficeHandle | null>;
  onHover: (d: Desk | null, x: number, y: number) => void;
  onOpen: (d: Desk) => void;
  onFocus: (room: string | null) => void;
  onOrbit: (on: boolean) => void;
  onLost: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const latest = useRef(p);
  latest.current = p;
  useEffect(() => {
    let gone = false;
    let handle: OfficeHandle | null = null;
    import("./runOffice")
      .then(({ createOffice }) => {
        if (gone || !host.current) return;
        const cur = latest.current;
        handle = createOffice(host.current, {
          phone: cur.phone,
          reduced: cur.reduced,
          palette: cur.palette,
          orbit: cur.orbit,
          onHover: (d, x, y) => latest.current.onHover(d, x, y),
          onOpen: (d) => latest.current.onOpen(d),
          onFocus: (r) => latest.current.onFocus(r),
          onOrbit: (on) => latest.current.onOrbit(on),
          onLost: () => latest.current.onLost(),
        });
        p.api.current = handle;
        setReady(true);
      })
      .catch((e) => {
        console.error("office 3D could not start", e);
        if (!gone) latest.current.onLost();
      });
    return () => {
      gone = true;
      handle?.dispose();
      p.api.current = null;
      setReady(false);
    };
  }, [p.phone, p.reduced]);
  // the HUD's insets first, so the first framing already knows them
  useEffect(() => {
    if (ready) p.api.current?.setInsets(p.insets.top, p.insets.bottom);
  }, [ready, p.insets]);
  useEffect(() => {
    if (ready) p.api.current?.update(p.office, p.plan, latest.current.filter);
  }, [ready, p.office, p.plan]);
  useEffect(() => {
    if (ready) p.api.current?.setFilter(p.filter);
  }, [ready, p.filter]);
  useEffect(() => {
    if (ready) p.api.current?.paint(p.palette);
  }, [ready, p.palette]);
  useEffect(() => {
    if (ready) p.api.current?.setOrbit(p.orbit);
  }, [ready, p.orbit]);
  return <div ref={host} className="absolute inset-0 overflow-hidden select-none" />;
}
