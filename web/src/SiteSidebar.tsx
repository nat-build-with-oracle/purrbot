// The sidebar of the hosted looks, b (Purple) and c (Claude look), drawn from their Paper designs (Nat 2026-12-06):
// the brand row, the main rows, History (recent sessions) and a footer with the machine and Settings.
// Classic (site a, and the page purrbot serves itself) keeps Sidebar.tsx unchanged.
// Media, Artifacts and Scheduled are in the designs as planned features; their rows come with the features.
import { useEffect, useMemo, useRef, useState } from "react";
import { Activity, Bot, Bug, Check, ChevronsUpDown, Download, Layers, ListTodo, MessagesSquare, PanelLeft, Search, Settings, Settings2, SquarePen, Users } from "lucide-react";
import { type HerdrAgent, type Prefs, type SessionInfo } from "./api";
import { useActions, useMenu } from "./ContextMenu";
import { botKeyOf } from "./bots";
import { go, titleOf } from "./lib";
import { useWorkspace } from "./workspace";
import { type Note, NotificationBell } from "./Notifications";
import { backend, backendLabel, hosted, setBackend } from "./host";
import { BRAND } from "./look";

type Row = { icon: React.ReactNode; label: string; hint?: string; active?: boolean; onClick: () => void };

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
  const { ws } = useWorkspace();
  const [page, setPage] = useState(() => location.hash.replace(/^#\/?/, "").split(/[/?]/)[0]);
  useEffect(() => {
    const f = () => setPage(location.hash.replace(/^#\/?/, "").split(/[/?]/)[0]);
    addEventListener("hashchange", f);
    return () => removeEventListener("hashchange", f);
  }, []);

  const rows: (Row | "sep")[] = [
    { icon: <SquarePen size={17} />, label: "New chat", hint: "⇧⌘O", active: page === "new", onClick: () => go("/new") },
    { icon: <Search size={17} />, label: "Search", hint: "⌘K", onClick: onSearch },
    "sep",
    { icon: <Activity size={17} />, label: "Live board", active: page === "herdr", onClick: () => go("/herdr") },
    { icon: <Bot size={17} />, label: "Bots", active: page === "" || page === "bot" || page === "wbot" || page === "newbot", onClick: () => go("/") },
    ...(ws
      ? [
          { icon: <Users size={17} />, label: "Team", active: page === "team", onClick: () => go("/team") },
          { icon: <MessagesSquare size={17} />, label: "Rooms", active: page === "rooms", onClick: () => go("/rooms") },
          { icon: <ListTodo size={17} />, label: "Tasks", active: page === "tasks", onClick: () => go("/tasks") },
        ]
      : []),
    { icon: <Layers size={17} />, label: "Workspaces", active: page === "workspaces", onClick: () => go("/workspaces") },
  ];

  // History: pinned first, then the newest; archived ones stay out (the Bots page still lists them)
  const history = useMemo(() => {
    const archived = new Set(prefs.archivedSessions ?? []);
    const list = (sessions ?? []).filter((s) => !archived.has(s.sessionId));
    const pinned = prefs.pinnedSessions.map((id) => list.find((s) => s.sessionId === id)).filter((s): s is SessionInfo => Boolean(s));
    const rest = list.filter((s) => !prefs.pinnedSessions.includes(s.sessionId)).sort((a, b) => b.lastModified - a.lastModified);
    return [...pinned, ...rest].slice(0, 80);
  }, [sessions, prefs.pinnedSessions, prefs.archivedSessions]);
  const live = new Set(herdr.map((a) => a.sessionId));

  const local = !hosted || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(new URL(backend() || location.origin).hostname);
  const name = machine ?? backendLabel();

  return (
    <aside className="site-sidebar flex w-[260px] shrink-0 flex-col border-r border-line bg-side">
      <div className="flex h-[52px] shrink-0 items-center gap-1 px-2.5">
        <button type="button" onClick={onHide} aria-label="Hide sidebar" title="Hide sidebar" className="grid size-8 shrink-0 place-items-center rounded-lg text-soft hover:bg-raise hover:text-ink">
          <PanelLeft size={17} />
        </button>
        <WorkspaceBrand />
        <div className="flex shrink-0 items-center rounded-lg bg-raise/70 p-0.5">
          <NotificationBell compact notes={notes} waiting={waiting} onChange={onNotes} />
          <button
            type="button"
            onClick={onDebug}
            aria-pressed={debugOpen}
            aria-label="Debug: what happens behind the page"
            title="Debug: what happens behind the page"
            className={`grid h-[26px] w-[30px] place-items-center rounded-md hover:bg-bg ${debugOpen ? "bg-bg text-ink" : "text-soft hover:text-ink"}`}
          >
            <Bug size={14} />
          </button>
        </div>
      </div>

      <nav className="shrink-0 space-y-px px-2.5 pt-1">
        {rows.map((r, i) =>
          r === "sep" ? (
            <div key={i} className="mx-2 my-[5px] border-t border-line" />
          ) : (
            <button
              key={r.label}
              type="button"
              onClick={r.onClick}
              aria-current={r.active ? "page" : undefined}
              className={`flex h-8 w-full items-center gap-2.5 rounded-lg px-2 text-left text-[13.5px] ${r.active ? "site-active bg-raise font-medium text-ink" : "text-ink/90 hover:bg-raise"}`}
            >
              <span className={`shrink-0 ${r.active ? "text-ink" : "text-soft"}`}>{r.icon}</span>
              <span className="min-w-0 flex-1 truncate">{r.label}</span>
              {r.hint && <span className="shrink-0 text-[11.5px] tracking-wide text-faint">{r.hint}</span>}
            </button>
          ),
        )}
      </nav>

      <div className="mt-3 min-h-0 flex-1 overflow-y-auto px-2.5 pb-2">
        <p className="px-2 pb-1 text-[12px] text-faint">History</p>
        {error && <p className="px-2 py-1 text-[12.5px] text-danger">Could not list sessions: {error}</p>}
        {!sessions && !error && <p className="px-2 py-1 text-[12.5px] text-faint">Loading…</p>}
        {sessions && !history.length && <p className="px-2 py-1 text-[12.5px] text-faint">No sessions yet.</p>}
        {history.map((s) => {
          const id = s.sessionId;
          const state = waiting.includes(id) ? "waiting" : working.includes(id) ? "working" : live.has(id) ? "live" : null;
          const folder = s.cwd ? botKeyOf(s.cwd).name : "";
          return (
            <a
              key={id}
              href={`#/s/${id}`}
              onContextMenu={(e) => menu.open(e, actions.forSession(s))}
              title={s.cwd ? `${titleOf(s)}\n${s.cwd}` : titleOf(s)}
              className={`flex h-[34px] items-center gap-2 rounded-lg px-2 text-[13.5px] ${id === activeId ? "site-active bg-raise text-ink" : "text-ink/90 hover:bg-raise"}`}
            >
              <span className="min-w-0 flex-1 truncate">
                {titleOf(s)}
                {folder && <span className="text-faint"> · {folder}</span>}
              </span>
              {state && (
                <span
                  title={state === "waiting" ? "needs you" : state === "working" ? "working" : "live in herdr"}
                  className={`size-1.5 shrink-0 rounded-full ${state === "waiting" ? "bg-ginger" : state === "working" ? "bg-[#d9a400]" : "bg-[#4cae6a]"}`}
                />
              )}
            </a>
          );
        })}
      </div>

      <footer className="flex shrink-0 items-center gap-1.5 border-t border-line px-2.5 py-2">
        <button
          type="button"
          disabled={!hosted}
          onClick={() => (setBackend(null), location.reload())}
          title={hosted ? `Connected to ${backendLabel()}. Click to change machine.` : "purrbot on this computer"}
          className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-1.5 text-left enabled:hover:bg-raise"
        >
          <span className="size-[9px] shrink-0 rounded-full bg-[#4cae6a]" />
          <span className="truncate text-[13.5px] font-medium">{name}</span>
          <span className="truncate text-[12px] text-faint">{local ? "this computer" : "on the tailnet"}</span>
          {hosted && <ChevronsUpDown size={14} className="ml-auto shrink-0 text-faint" />}
        </button>
        <span className="h-[18px] w-px shrink-0 bg-line" />
        <a href="#/settings" aria-label="Settings" title="Settings" className={`grid size-8 shrink-0 place-items-center rounded-lg hover:bg-raise hover:text-ink ${page === "settings" ? "bg-raise text-ink" : "text-soft"}`}>
          <Settings size={17} />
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
        className="flex h-9 w-full min-w-0 items-center gap-2 rounded-lg px-1.5 text-left hover:bg-raise"
      >
        <img src={BRAND} alt="" width={22} height={22} className="shrink-0 rounded-[28%]" />
        <span className="min-w-0">
          <span className="brand-name block truncate text-[16px] leading-tight font-semibold"><span className="brand-purr">purr</span><span className="brand-bot">bot</span></span>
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
