// The sidebar of the newer looks (Purple, Claude look, Build with Oracle), drawn from their Paper designs (Nat 2026-12-06):
// the brand row, the main rows, History (recent sessions) and a footer with the machine and Settings.
// Classic (ginger, and the page purrbot serves itself) keeps Sidebar.tsx unchanged.
// Media, Artifacts and Scheduled are in the designs as planned features; their rows come with the features.
import { useEffect, useMemo, useRef, useState } from "react";
import { Bug, Check, ChevronsUpDown, Download, type LucideIcon, PanelLeft, Plus, Search, Settings, Smartphone, Settings2 } from "lucide-react";
import { NAV, type NavId, SIDEBAR_MAIN, SIDEBAR_REST, isOn, segmentOfHash } from "./nav";
import { type HerdrAgent, type Prefs, type SessionInfo } from "./api";
import { useActions, useMenu } from "./ContextMenu";
import { botKeyOf } from "./bots";
import { DOT, go, titleOf } from "./lib";
import { useWorkspace } from "./workspace";
import { BotAvatar } from "./identity";
import { type Note, NotificationBell } from "./Notifications";
import { backend, backendLabel, changeMachine, hosted } from "./host";
import { BRAND, LOOK } from "./look";

type Row = { Icon: LucideIcon; label: string; hint?: string; active?: boolean; onClick: () => void; add?: { label: string; active: boolean; onClick: () => void } };

// Sizes and colours from the Paper designs (Nat 2026-12-06, "perfect pixel"): the Purple sidebar (272 px, a top group of
// big rows, then Bots / Team / Rooms / Tasks / Workspaces smaller, History with avatars, the server line) and the Claude
// look's (260 px, one list of rows, the bell and Debug in a small pill beside the wordmark). Build with Oracle uses the
// Claude look's frame.
const P = LOOK === "purple";

export function SiteSidebar({
  sessions,
  error,
  activeId,
  prefs,
  herdr,
  working = [],
  waiting = [],
  machine,
  notes,
  onNotes,
  debugOpen,
  onSearch,
  onDebug,
  onHide,
}: {
  sessions: SessionInfo[] | null;
  error: string | null;
  activeId: string | null;
  prefs: Prefs;
  herdr: HerdrAgent[];
  working?: string[];
  waiting?: string[];
  machine: string | null; // the server's machine name (/api/info), when it sends one
  notes: Note[];
  onNotes: (n: Note[]) => void;
  debugOpen: boolean;
  onSearch: () => void;
  onDebug: () => void;
  onHide: () => void;
}) {
  const menu = useMenu();
  const actions = useActions();
  const [page, setPage] = useState(() => segmentOfHash(location.hash));
  useEffect(() => {
    const f = () => setPage(segmentOfHash(location.hash));
    addEventListener("hashchange", f);
    return () => removeEventListener("hashchange", f);
  }, []);

  // rows from the one menu (nav.ts); Search opens the palette, so it is this sidebar's own row
  const navRow = (id: NavId): Row => {
    const plus = NAV[id].add;
    return {
      Icon: NAV[id].Icon,
      label: NAV[id].label,
      hint: NAV[id].hint,
      active: isOn(id, page) || Boolean(plus && isOn(plus, page)),
      onClick: () => go(NAV[id].route),
      // Bots: New bot as the row's "+" (nav.ts)
      add: plus ? { label: NAV[plus].label, active: isOn(plus, page), onClick: () => go(NAV[plus].route) } : undefined,
    };
  };
  const [newChat, ...watch] = SIDEBAR_MAIN.map(navRow);
  const top: Row[] = [newChat, { Icon: Search, label: "Search", hint: "⌘K", onClick: onSearch }];
  // Team, Rooms and Tasks are always listed, as in the designs; outside a workspace their page says how to get one
  const rest: Row[] = SIDEBAR_REST.map(navRow);

  // History: pinned first, then the newest; archived ones stay out (the Bots page still lists them)
  const history = useMemo(() => {
    const archived = new Set(prefs.archivedSessions ?? []);
    const list = (sessions ?? []).filter((s) => !archived.has(s.sessionId));
    const pinned = prefs.pinnedSessions.map((id) => list.find((s) => s.sessionId === id)).filter((s): s is SessionInfo => Boolean(s));
    const rest = list.filter((s) => !prefs.pinnedSessions.includes(s.sessionId)).sort((a, b) => b.lastModified - a.lastModified);
    return [...pinned, ...rest].slice(0, 80);
  }, [sessions, prefs.pinnedSessions, prefs.archivedSessions]);
  const inHerdr = new Set(herdr.map((a) => a.sessionId));

  const local = !hosted || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(new URL(backend() || location.origin).hostname);
  const name = machine ?? backendLabel();
  const where = local ? "this computer" : "on the tailnet";
  const machineTitle = hosted ? `Connected to ${backendLabel()}. Click to change machine.` : "purrbot on this computer";

  const row = (r: Row, small = false) => {
    const main = (
      <button
        key={r.label}
        type="button"
        onClick={r.onClick}
        aria-current={r.active ? "page" : undefined}
        className={
          (P
            ? `flex w-full shrink-0 items-center gap-3 rounded-[10px] text-left ${small ? "h-[34px] px-4 text-[14px]" : "px-3.5 py-[9px] text-[15px]"} leading-[18px] ${r.active ? "site-active bg-select font-semibold text-ginger" : "font-medium text-soft hover:bg-select/60"}`
            : `flex w-full items-center gap-3 rounded-[9px] px-2.5 py-[7px] text-left text-[15px] leading-[18px] ${r.active ? "site-active bg-select text-ink" : "text-ink hover:bg-raise"}`) + (r.add ? " pr-10" : "")
        }
      >
        <r.Icon size={P && small ? 16 : 18} strokeWidth={P && !small ? 1.9 : 2} className={`shrink-0 ${P ? "" : "text-ink/95"}`} />
        <span className="min-w-0 flex-1 truncate">{r.label}</span>
        {r.hint && <span className={`shrink-0 ${P ? "text-[12px] leading-4 tracking-[0.04em]" : "text-[12.5px] leading-4"} font-normal text-hint`}>{r.hint}</span>}
      </button>
    );
    if (!r.add) return main;
    return (
      <div key={r.label} className="relative shrink-0">
        {main}
        <button
          type="button"
          onClick={r.add.onClick}
          aria-label={r.add.label}
          title={r.add.label}
          aria-current={r.add.active ? "page" : undefined}
          className={`absolute top-1/2 right-1.5 grid size-7 -translate-y-1/2 place-items-center rounded-md ${r.add.active ? "bg-select text-ginger" : "text-faint hover:bg-bg hover:text-ink"}`}
        >
          <Plus size={15} />
        </button>
      </div>
    );
  };

  const historyRows = (
    <>
      {error && <p className="px-2 py-1 text-[12.5px] text-danger">Could not list sessions: {error}</p>}
      {!sessions && !error && <p className="px-2 py-1 text-[12.5px] text-faint">Loading…</p>}
      {sessions && !history.length && <p className="px-2 py-1 text-[12.5px] text-faint">No sessions yet.</p>}
      {history.map((s) => {
        const id = s.sessionId;
        const state = waiting.includes(id) ? "waiting" : working.includes(id) ? "working" : inHerdr.has(id) ? "live" : null;
        const folder = s.cwd ? botKeyOf(s.cwd).name : "";
        const common = {
          href: `#/s/${id}`,
          onContextMenu: (e: React.MouseEvent) => menu.open(e, actions.forSession(s)),
          title: s.cwd ? `${titleOf(s)}\n${s.cwd}` : titleOf(s),
        };
        if (P)
          return (
            <a key={id} {...common} className={`flex h-8 shrink-0 items-center gap-2.5 rounded-[9px] px-2 ${id === activeId ? "site-active bg-select" : "hover:bg-select/60"}`}>
              <BotAvatar of={s.cwd ?? ""} size={18} />
              <span className="min-w-0 flex-1 truncate text-[14px] leading-[18px]">{titleOf(s)}</span>
              {state === "live" && <span title="live in herdr" className={`size-[7px] shrink-0 rounded-full ${DOT.idle}`} />}
              {state === "working" && <span className="shrink-0 text-[12px] leading-4 font-semibold text-ginger">working</span>}
              {state === "waiting" && <span className="shrink-0 text-[12px] leading-4 font-semibold text-[#965010] dark:text-[#f0b35a]">needs you</span>}
            </a>
          );
        return (
          <a key={id} {...common} className={`flex shrink-0 items-center gap-2 rounded-[9px] px-2.5 py-2 text-[14.5px] leading-[18px] ${id === activeId ? "site-active bg-select text-ink" : "text-ink/95 hover:bg-raise"}`}>
            <span className="min-w-0 flex-1 truncate">
              {titleOf(s)}
              {folder && ` · ${folder}`}
            </span>
            {state && (
              <span
                title={state === "waiting" ? "needs you" : state === "working" ? "working" : "live in herdr"}
                className={`size-1.5 shrink-0 rounded-full ${state === "waiting" ? DOT.need : state === "working" ? DOT.work : DOT.idle}`}
              />
            )}
          </a>
        );
      })}
    </>
  );

  if (P)
    return (
      <aside className="site-sidebar flex w-[272px] shrink-0 flex-col border-r border-line bg-side">
        <div className="flex h-16 shrink-0 items-center px-5">
          <WorkspaceBrand />
        </div>
        <nav className="flex shrink-0 flex-col gap-0.5 px-3.5">
          {[...top, ...watch].map((r) => row(r))}
        </nav>
        <nav className="flex shrink-0 flex-col gap-0.5 px-3.5 pt-2">
          <div className="h-px shrink-0 bg-line" />
          <div className="h-1.5 shrink-0" />
          {rest.map((r) => row(r, true))}
        </nav>
        <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-3.5 pt-4 pb-2">
          <div className="flex shrink-0 items-center justify-between px-1.5 pb-1.5">
            <p className="text-[14px] leading-[18px] font-semibold">History</p>
            <a href="#/chats" className="text-[12.5px] leading-4 font-semibold text-[#5132bb] hover:underline dark:text-ginger">
              All chats
            </a>
          </div>
          {historyRows}
        </div>
        <footer className="flex shrink-0 flex-col gap-1.5 border-t border-select px-5 pt-3.5 pb-[18px]">
          <div className="flex items-center justify-between gap-2">
            <button type="button" disabled={!hosted} onClick={changeMachine} title={machineTitle} className="-m-1 flex min-w-0 items-center gap-[9px] rounded-md p-1 text-left enabled:hover:bg-select/60">
              <span className="size-2 shrink-0 rounded-full bg-[#198154]" />
              <span className="truncate text-[14px] leading-[18px] font-medium">
                <span className="font-semibold">{name}</span>
                <span className="text-soft"> · {where}</span>
              </span>
            </button>
            <a href="#/pair" aria-label="Pair a phone" title="Pair a phone: scan a QR code" className={`-m-1.5 grid size-[30px] shrink-0 place-items-center rounded-full hover:bg-select/60 ${page === "pair" ? "bg-select text-ginger" : "text-soft"}`}>
              <Smartphone size={17} strokeWidth={1.8} />
            </a>
            <a href="#/settings" aria-label="Settings" title="Settings" className={`-m-1.5 grid size-[30px] shrink-0 place-items-center rounded-full hover:bg-select/60 ${["settings", "data", "proof", "plugins"].includes(page) ? "bg-select text-ginger" : "text-soft"}`}>
              <Settings size={18} strokeWidth={1.8} />
            </a>
          </div>
          <p className="truncate text-[12px] leading-4 text-soft">
            Server <span className="font-mono text-[11px] leading-[14px] text-ink">{hosted ? backendLabel() : "same origin"}</span>
          </p>
        </footer>
      </aside>
    );

  return (
    <aside className="site-sidebar flex w-[260px] shrink-0 flex-col border-r border-line bg-side px-2.5 pt-3.5 pb-3">
      <div className="flex shrink-0 items-center gap-[9px] pt-0.5 pr-1.5 pb-4 pl-2">
        <button type="button" onClick={onHide} aria-label="Hide sidebar" title="Hide sidebar" className="-m-[5px] grid size-7 shrink-0 place-items-center rounded-md text-soft hover:bg-raise hover:text-ink">
          <PanelLeft size={18} />
        </button>
        <WorkspaceBrand />
        <div className="flex shrink-0 gap-0.5 rounded-[9px] bg-raise p-[3px]">
          <NotificationBell compact notes={notes} waiting={waiting} onChange={onNotes} />
          <button
            type="button"
            onClick={onDebug}
            aria-pressed={debugOpen}
            aria-label="Debug: what happens behind the page"
            title="Debug: what happens behind the page"
            className={`grid h-[26px] w-[30px] place-items-center rounded-[7px] hover:bg-select ${debugOpen ? "bg-select text-ink" : "text-soft hover:text-ink"}`}
          >
            <Bug size={16} />
          </button>
        </div>
      </div>

      <nav className="flex shrink-0 flex-col gap-0.5">
        {top.map((r) => row(r))}
        <div className="px-2.5 py-[5px]">
          <div className="h-px bg-line" />
        </div>
        {[...watch, ...rest].map((r) => row(r))}
      </nav>

      <div className="flex min-h-0 flex-1 flex-col gap-px overflow-y-auto pt-[18px]">
        <p className="shrink-0 px-2.5 pb-2 text-[13px] leading-4 text-mute">History</p>
        {historyRows}
      </div>

      <footer className="flex shrink-0 items-center gap-2.5 border-t border-line pt-3 pr-1 pb-0.5 pl-2.5">
        <button type="button" disabled={!hosted} onClick={changeMachine} title={machineTitle} className="-my-1 -ml-1.5 flex min-w-0 flex-1 items-center gap-2.5 rounded-lg py-1 pl-1.5 text-left enabled:hover:bg-raise">
          <span className="size-[9px] shrink-0 rounded-full bg-[#5fc48a]" />
          <span className="shrink-0 text-[14.5px] leading-[18px] font-medium">{name}</span>
          <span className="min-w-0 flex-1 truncate text-[13px] leading-4 text-mute">{where}</span>
          {hosted && <ChevronsUpDown size={14} className="shrink-0 text-mute" />}
        </button>
        <span className="h-[18px] w-px shrink-0 bg-line" />
        <a href="#/pair" aria-label="Pair a phone" title="Pair a phone: scan a QR code" className={`grid size-7 shrink-0 place-items-center rounded-lg hover:bg-raise hover:text-ink ${page === "pair" ? "bg-select text-ink" : "text-soft"}`}>
          <Smartphone size={16} strokeWidth={1.9} />
        </a>
        <a href="#/settings" aria-label="Settings" title="Settings" className={`grid size-7 shrink-0 place-items-center rounded-lg hover:bg-raise hover:text-ink ${["settings", "data", "proof", "plugins"].includes(page) ? "bg-select text-ink" : "text-soft"}`}>
          <Settings size={17} strokeWidth={1.9} />
        </a>
      </footer>
    </aside>
  );
}

// The cat and the wordmark; a click opens the workspace switcher (the same choices as Classic's switcher)
function WorkspaceBrand() {
  const { id, list, switchTo } = useWorkspace();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    addEventListener("mousedown", close);
    return () => removeEventListener("mousedown", close);
  }, []);
  const current = list.find((w) => w.id === id);
  return (
    <div ref={box} className="relative min-w-0 flex-1">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        title={`Workspace: ${current?.name ?? "This computer"}`}
        className={`-mx-1.5 flex w-[calc(100%+12px)] min-w-0 items-center rounded-lg px-1.5 text-left hover:bg-raise ${P ? "gap-2.5" : "gap-[9px]"}`}
      >
        <img src={BRAND} alt="" width={22} height={22} className="shrink-0 rounded-md" />
        <span className="min-w-0">
          <span className={`brand-name block truncate ${P ? "text-[21px] leading-[26px] font-semibold tracking-[-0.02em]" : "text-[25px] leading-[30px] font-medium tracking-[-0.01em]"}`}><span className="brand-purr">purr</span><span className="brand-bot">bot</span></span>
          {current && current.kind !== "local" && <span className="block truncate text-[11px] leading-tight text-faint">{current.name}</span>}
        </span>
      </button>
      {open && (
        <div className="absolute top-full left-0 z-30 mt-1 w-[236px] rounded-xl border border-line bg-bg p-1.5 text-[13.5px] shadow-[0_12px_32px_-12px_rgb(0_0_0/0.3)]">
          <p className="px-2 pt-1 pb-1.5 text-[12px] text-faint">Switch workspace</p>
          {list.map((w) => (
            <button
              key={w.id}
              type="button"
              onClick={() => (setOpen(false), switchTo(w.id))}
              className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-raise"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{w.name}</span>
                <span className="block truncate text-[11.5px] text-faint">{w.kind === "local" ? "every Claude Code session here" : `${w.bots} bots`}</span>
              </span>
              {w.id === id && <Check size={15} className="shrink-0 text-ginger" />}
            </button>
          ))}
          <div className="my-1 border-t border-line" />
          <a href="#/workspaces" onClick={() => setOpen(false)} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-raise">
            <Download size={14} className="text-soft" /> Import a team…
          </a>
          <a href="#/workspaces" onClick={() => setOpen(false)} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-raise">
            <Settings2 size={14} className="text-soft" /> Manage workspaces
          </a>
        </div>
      )}
    </div>
  );
}
