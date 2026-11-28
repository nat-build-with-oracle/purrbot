import {
  ChevronRight,
  Copy,
  Folder,
  MessagesSquare,
  Moon,
  PanelLeft,
  Plus,
  RefreshCw,
  Search,
  SquarePen,
  Sun,
  TerminalSquare,
} from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { listSessions, loadSession, runTurn, type SessionInfo, type TurnEvent } from "./api";
import { Cat } from "./cat";
import { Composer, Transcript } from "./Chat";
import { addBlocks, fromHistory, type Item, lastModel } from "./transcript";
import { ago, baseName, copyText, resumeCommand, shortPath } from "./util";

// ghostty-web (WASM) loads only when someone opens the Terminal view
const TerminalView = lazy(() => import("./TerminalView").then((m) => ({ default: m.TerminalView })));

type Route = { page: "home" } | { page: "session"; id: string } | { page: "new"; cwd: string };
type View = "chat" | "terminal";
type Info = { gateway: string | null; terminals: { key: string; running: boolean }[] };

function readRoute(): Route {
  const h = location.hash.slice(1);
  const m = h.match(/^\/s\/([0-9a-f-]{36})/);
  if (m) return { page: "session", id: m[1] };
  if (h.startsWith("/new")) return { page: "new", cwd: new URLSearchParams(h.split("?")[1] ?? "").get("cwd") ?? "" };
  return { page: "home" };
}
const go = (hash: string) => {
  location.hash = hash;
};

const titleOf = (s?: SessionInfo) => s?.customTitle || s?.summary || s?.firstPrompt || "Untitled session";

export function App() {
  const [route, setRoute] = useState<Route>(readRoute);
  const [view, setView] = useState<View>("chat");
  const [sessions, setSessions] = useState<SessionInfo[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [model, setModel] = useState<string | undefined>();
  const [newCwd, setNewCwd] = useState("");
  const [info, setInfo] = useState<Info | null>(null);
  const [dark, setDark] = useState(() => localStorage.getItem("purrbot-theme") === "dark");
  const [sideOpen, setSideOpen] = useState(true);
  const [inject, setInject] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const clearInject = useCallbackStable(() => setInject(null));

  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    localStorage.setItem("purrbot-theme", dark ? "dark" : "light");
  }, [dark]);

  useEffect(() => {
    const on = () => setRoute(readRoute());
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);

  const refreshList = useCallback(async () => {
    try {
      setSessions(await listSessions());
      setListError(null);
    } catch (e) {
      setListError((e as Error).message);
    }
  }, []);
  const refreshInfo = useCallback(async () => {
    try {
      setInfo(await (await fetch("/api/info")).json());
    } catch {
      /* footer only */
    }
  }, []);
  useEffect(() => {
    refreshList();
    refreshInfo();
  }, [refreshList, refreshInfo]);

  const current = route.page === "session" ? sessions?.find((s) => s.sessionId === route.id) : undefined;
  const sessionId = route.page === "session" ? route.id : null;
  const cwd = route.page === "session" ? (current?.cwd ?? "") : route.page === "new" ? newCwd : "";
  const termLive = Boolean(sessionId && info?.terminals.some((t) => t.key === sessionId && t.running));

  const loadHistory = useCallback(async (id: string) => {
    setLoading(true);
    try {
      const msgs = await loadSession(id);
      setItems(fromHistory(msgs));
      setModel(lastModel(msgs));
    } catch (e) {
      setItems([{ kind: "meta", id: "err", text: `Could not load this session: ${(e as Error).message}`, tone: "error" }]);
    } finally {
      setLoading(false);
    }
  }, []);

  // route changes: load the session, or reset for a new one
  useEffect(() => {
    abort.current?.abort();
    setBusy(false);
    if (route.page === "session") loadHistory(route.id);
    else {
      setItems([]);
      setModel(undefined);
    }
    if (route.page === "new") setNewCwd(route.cwd || "");
    if (route.page === "home") setView("chat");
  }, [route, loadHistory]);

  // coming back from the terminal: the TUI may have added turns
  useEffect(() => {
    refreshInfo();
    if (view === "chat" && sessionId) loadHistory(sessionId);
  }, [view]); // eslint-disable-line react-hooks/exhaustive-deps

  const send = useCallback(
    async (prompt: string) => {
      if (view === "terminal") return setInject(prompt);
      const ctrl = new AbortController();
      abort.current = ctrl;
      setBusy(true);
      setItems((it) => [...it, { kind: "user", id: `u${Date.now()}`, text: prompt }]);
      let live = "";
      const onEvent = (e: TurnEvent) => {
        if (e.type === "init") {
          setModel(e.model);
          if (route.page === "new") history.replaceState(null, "", `#/s/${e.sessionId}`);
        } else if (e.type === "delta") {
          live += e.text;
          setItems((it) => {
            const last = it[it.length - 1];
            if (last?.kind === "assistant" && last.live) return [...it.slice(0, -1), { ...last, text: live }];
            return [...it, { kind: "assistant", id: `live${Date.now()}`, text: live, live: true }];
          });
        } else if (e.type === "assistant" || e.type === "user") {
          live = "";
          setItems((it) => addBlocks(it.filter((x) => !(x.kind === "assistant" && x.live)), e.type, e.blocks));
        } else if (e.type === "result") {
          const denied = e.denied?.length ? ` · denied: ${[...new Set(e.denied)].join(", ")}` : "";
          setItems((it) => [
            ...it,
            { kind: "meta", id: `r${Date.now()}`, text: `${(e.ms / 1000).toFixed(1)} s · ${e.turns} turn${e.turns === 1 ? "" : "s"}${denied}` },
          ]);
          if (route.page === "new") setRoute({ page: "session", id: e.sessionId });
        } else if (e.type === "error") {
          setItems((it) => [...it, { kind: "meta", id: `e${Date.now()}`, text: e.message, tone: "error" }]);
        }
      };
      try {
        await runTurn({ prompt, cwd, sessionId }, onEvent, ctrl.signal);
      } catch (err) {
        if ((err as Error).name !== "AbortError")
          setItems((it) => [...it, { kind: "meta", id: `e${Date.now()}`, text: (err as Error).message, tone: "error" }]);
        else setItems((it) => [...it, { kind: "meta", id: `s${Date.now()}`, text: "Stopped" }]);
      } finally {
        setBusy(false);
        abort.current = null;
        refreshList();
      }
    },
    [view, route, cwd, sessionId, refreshList],
  );

  return (
    <div className="flex h-full">
      {sideOpen && (
        <Sidebar
          sessions={sessions}
          error={listError}
          activeId={sessionId}
          onRefresh={refreshList}
          gateway={info?.gateway ?? null}
        />
      )}
      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-[60px] shrink-0 items-center gap-3 border-b border-line px-4">
          <IconButton label={sideOpen ? "Hide sidebar" : "Show sidebar"} onClick={() => setSideOpen(!sideOpen)}>
            <PanelLeft size={18} />
          </IconButton>
          {route.page === "home" ? (
            <h1 className="text-[15px] font-semibold">All sessions</h1>
          ) : (
            <SessionHeading route={route} session={current} cwd={cwd} />
          )}
          <div className="ml-auto flex items-center gap-2">
            {route.page !== "home" && <ViewSwitch view={view} onChange={setView} canTerminal={Boolean(sessionId || cwd)} />}
            <IconButton label={dark ? "Light theme" : "Dark theme"} onClick={() => setDark(!dark)}>
              {dark ? <Sun size={17} /> : <Moon size={17} />}
            </IconButton>
          </div>
        </header>

        {route.page === "home" ? (
          <Home sessions={sessions} error={listError} />
        ) : view === "terminal" ? (
          <>
            <Suspense fallback={<div className="flex-1 bg-term" />}>
            <TerminalView
              key={sessionId ?? `new:${cwd}`}
              sessionId={sessionId}
              cwd={cwd}
              dark={dark}
              inject={inject}
              onInjected={clearInject}
            />
            </Suspense>
            <div className="bg-bg pt-4">
              <Composer
                folder={cwd}
                folderEditable={false}
                onFolder={setNewCwd}
                model={model}
                busy={false}
                placeholder="Draft here, then send it into the terminal"
                onSend={send}
                onStop={() => {}}
              />
            </div>
          </>
        ) : (
          <>
            {loading ? (
              <Skeleton />
            ) : items.length ? (
              <Transcript items={items} busy={busy} />
            ) : (
              <Empty route={route} />
            )}
            <Composer
              folder={cwd}
              folderEditable={route.page === "new"}
              onFolder={setNewCwd}
              model={model}
              busy={busy}
              disabledReason={termLive ? "This session is open in the Terminal view. End it there to chat here." : undefined}
              placeholder={route.page === "new" ? "Start a new session" : "Reply to this session"}
              onSend={send}
              onStop={() => abort.current?.abort()}
            />
          </>
        )}
      </main>
    </div>
  );
}

// a stable no-dependency callback (keeps TerminalView's inject effect from re-firing)
function useCallbackStable(fn: () => void) {
  const ref = useRef(fn);
  ref.current = fn;
  return useCallback(() => ref.current(), []);
}

function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="grid size-9 place-items-center rounded-lg text-soft hover:bg-side hover:text-ink"
    >
      {children}
    </button>
  );
}

function ViewSwitch({ view, onChange, canTerminal }: { view: View; onChange: (v: View) => void; canTerminal: boolean }) {
  const opt = (v: View, label: string, icon: React.ReactNode, disabled = false) => (
    <button
      type="button"
      role="tab"
      aria-selected={view === v}
      disabled={disabled}
      onClick={() => onChange(v)}
      className={`flex h-8 items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium transition-colors duration-150 ${
        view === v ? "bg-bg text-ink shadow-[0_1px_3px_rgb(0_0_0/0.12)]" : "text-soft hover:text-ink"
      } disabled:opacity-40`}
    >
      {icon}
      {label}
    </button>
  );
  return (
    <div role="tablist" aria-label="View" className="flex rounded-[10px] bg-side p-1">
      {opt("chat", "Chat", <MessagesSquare size={14} />)}
      {opt("terminal", "Terminal", <TerminalSquare size={14} />, !canTerminal)}
    </div>
  );
}

function SessionHeading({ route, session, cwd }: { route: Route; session?: SessionInfo; cwd: string }) {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = async (what: string, text: string) => {
    if (await copyText(text)) {
      setCopied(what);
      setTimeout(() => setCopied(null), 1400);
    }
  };
  if (route.page === "new")
    return (
      <div className="min-w-0">
        <h1 className="truncate text-[15px] font-semibold">New session</h1>
        <p className="truncate text-[12px] text-faint">{cwd ? shortPath(cwd) : "Pick a folder below"}</p>
      </div>
    );
  const id = route.page === "session" ? route.id : "";
  return (
    <div className="flex min-w-0 items-center gap-3">
      <Cat folder={cwd} size={30} />
      <div className="min-w-0">
        <h1 className="truncate text-[15px] leading-tight font-semibold">{titleOf(session)}</h1>
        <div className="flex min-w-0 items-center gap-3 text-[12px] text-faint">
          <button type="button" onClick={() => copy("id", id)} className="flex items-center gap-1 font-mono hover:text-ink">
            {copied === "id" ? "copied" : id.slice(0, 8)} <Copy size={11} />
          </button>
          <button
            type="button"
            onClick={() => copy("cmd", resumeCommand(cwd, id))}
            className="flex min-w-0 items-center gap-1 truncate font-mono hover:text-ink"
            title={resumeCommand(cwd, id)}
          >
            <span className="truncate">{copied === "cmd" ? "copied" : `claude --resume ${id.slice(0, 8)}…`}</span>
            <Copy size={11} className="shrink-0" />
          </button>
          <span className="truncate">{shortPath(cwd)}</span>
        </div>
      </div>
    </div>
  );
}

type Group = { folder: string; sessions: SessionInfo[]; last: number };
function groupByFolder(list: SessionInfo[]): Group[] {
  const map = new Map<string, Group>();
  for (const s of list) {
    const f = s.cwd ?? "";
    const g = map.get(f) ?? { folder: f, sessions: [], last: 0 };
    g.sessions.push(s);
    g.last = Math.max(g.last, s.lastModified);
    map.set(f, g);
  }
  return [...map.values()].sort((a, b) => b.last - a.last);
}

function Sidebar({
  sessions,
  error,
  activeId,
  onRefresh,
  gateway,
}: {
  sessions: SessionInfo[] | null;
  error: string | null;
  activeId: string | null;
  onRefresh: () => void;
  gateway: string | null;
}) {
  const [filter, setFilter] = useState("");
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const groups = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const list = (sessions ?? []).filter(
      (s) => !q || titleOf(s).toLowerCase().includes(q) || (s.cwd ?? "").toLowerCase().includes(q),
    );
    return groupByFolder(list);
  }, [sessions, filter]);
  const activeFolder = sessions?.find((s) => s.sessionId === activeId)?.cwd;

  return (
    <aside className="flex w-[280px] shrink-0 flex-col border-r border-line bg-side">
      <div className="flex h-[60px] shrink-0 items-center gap-2.5 px-5">
        <Cat folder="purrbot" size={26} />
        <span className="text-[17px] font-semibold tracking-[-0.01em]">purrbot</span>
      </div>
      <nav className="space-y-0.5 px-3">
        <NavItem icon={<SquarePen size={17} />} label="New session" onClick={() => go("/new")} />
        <NavItem icon={<MessagesSquare size={17} />} label="All sessions" onClick={() => go("/")} />
      </nav>
      <div className="mt-5 flex items-center justify-between px-5 text-[12.5px] font-medium text-faint">
        <span>Projects</span>
        <button type="button" onClick={onRefresh} aria-label="Refresh sessions" className="rounded p-1 hover:bg-raise hover:text-ink">
          <RefreshCw size={13} />
        </button>
      </div>
      <div className="px-3 pt-2">
        <label className="flex items-center gap-2 rounded-lg border border-line bg-bg px-2.5 py-1.5 text-[13px]">
          <Search size={14} className="text-faint" />
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter sessions and folders"
            className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-faint"
          />
        </label>
      </div>
      <div className="mt-2 min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {error && <p className="px-3 py-2 text-[13px] text-danger">Could not list sessions: {error}</p>}
        {!sessions && !error && <p className="px-3 py-2 text-[13px] text-faint">Loading sessions…</p>}
        {sessions && !groups.length && <p className="px-3 py-2 text-[13px] text-faint">No session matches “{filter}”.</p>}
        {groups.map((g) => {
          const isOpen = open[g.folder] ?? (g.folder === activeFolder || Boolean(filter));
          return (
            <div key={g.folder} className="mt-0.5">
              <button
                type="button"
                onClick={() => setOpen({ ...open, [g.folder]: !isOpen })}
                aria-expanded={isOpen}
                className="group flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13.5px] hover:bg-raise"
                title={g.folder}
              >
                <ChevronRight size={13} className={`shrink-0 text-faint transition-transform duration-150 ${isOpen ? "rotate-90" : ""}`} />
                <Folder size={15} className="shrink-0 text-soft" />
                <span className="min-w-0 flex-1 truncate font-medium">{baseName(g.folder)}</span>
                <span className="text-[12px] text-faint tabular">{g.sessions.length}</span>
              </button>
              {isOpen && (
                <div className="pb-1 pl-6">
                  {g.sessions.slice(0, 12).map((s) => (
                    <a
                      key={s.sessionId}
                      href={`#/s/${s.sessionId}`}
                      className={`flex items-center gap-2 rounded-lg px-2 py-1.5 text-[13px] ${
                        s.sessionId === activeId ? "bg-ginger-wash text-ink" : "text-soft hover:bg-raise hover:text-ink"
                      }`}
                    >
                      <span className="min-w-0 flex-1 truncate">{titleOf(s)}</span>
                      <span className="shrink-0 text-[11.5px] text-faint tabular">{ago(s.lastModified)}</span>
                    </a>
                  ))}
                  {g.sessions.length > 12 && (
                    <p className="px-2 py-1 text-[12px] text-faint">+ {g.sessions.length - 12} more in All sessions</p>
                  )}
                  <a
                    href={`#/new?cwd=${encodeURIComponent(g.folder)}`}
                    className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[12.5px] text-faint hover:bg-raise hover:text-ink"
                  >
                    <Plus size={13} /> New session here
                  </a>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <footer className="shrink-0 border-t border-line px-5 py-3 text-[12px] text-faint">
        <p className="flex items-center gap-2 font-medium text-soft">
          <span className="size-2 rounded-full bg-[#4cae6a]" /> Local on this computer
        </p>
        <p className="mt-1 truncate font-mono">{location.host}</p>
        <p className="mt-0.5 truncate">{gateway ? `Model gateway: ${gateway}` : "Claude Code login on this computer"}</p>
      </footer>
    </aside>
  );
}

function NavItem({ icon, label, onClick }: { icon: React.ReactNode; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-[14.5px] font-medium hover:bg-raise"
    >
      <span className="text-soft">{icon}</span>
      {label}
    </button>
  );
}

function Home({ sessions, error }: { sessions: SessionInfo[] | null; error: string | null }) {
  const [q, setQ] = useState("");
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (sessions ?? []).filter((s) => !t || titleOf(s).toLowerCase().includes(t) || (s.cwd ?? "").toLowerCase().includes(t));
  }, [sessions, q]);
  const folders = new Set((sessions ?? []).map((s) => s.cwd)).size;
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-[880px] px-8 pt-14 pb-16">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div>
            <h2 className="text-[44px] leading-[1.05] font-bold tracking-[-0.03em] text-balance">
              Pick up <span className="text-ginger">a thread.</span>
            </h2>
            <p className="mt-3 text-[15px] text-soft">
              {sessions ? (
                <>
                  <b className="font-semibold text-ink tabular">{sessions.length}</b> Claude Code sessions in{" "}
                  <b className="font-semibold text-ink tabular">{folders}</b> folders on this computer.
                </>
              ) : (
                "Reading the sessions on this computer…"
              )}
            </p>
          </div>
          <a
            href="#/new"
            className="flex items-center gap-2 rounded-full bg-ginger-fill px-5 py-2.5 text-[14.5px] font-semibold text-ginger-ink hover:bg-[#f09a45]"
          >
            <Plus size={17} strokeWidth={2.4} /> New session
          </a>
        </div>
        <label className="mt-8 flex items-center gap-3 rounded-xl border border-line bg-bg px-4 py-3 shadow-[0_4px_18px_-12px_rgb(0_0_0/0.2)]">
          <Search size={17} className="text-faint" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Find a session by title or folder"
            className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-faint"
          />
        </label>
        {error && <p className="mt-6 text-danger">Could not list sessions: {error}</p>}
        <ul className="mt-6 divide-y divide-line">
          {list.slice(0, 120).map((s) => (
            <li key={s.sessionId}>
              <a href={`#/s/${s.sessionId}`} className="group flex items-center gap-4 rounded-xl px-2 py-3 hover:bg-side">
                <Cat folder={s.cwd ?? ""} size={36} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-medium">{titleOf(s)}</span>
                  <span className="block truncate text-[12.5px] text-faint">
                    {shortPath(s.cwd)}
                    {s.gitBranch ? ` · ${s.gitBranch}` : ""}
                  </span>
                </span>
                <span className="shrink-0 text-[12.5px] text-faint tabular">{ago(s.lastModified)}</span>
                <ChevronRight size={16} className="shrink-0 text-faint group-hover:text-ink" />
              </a>
            </li>
          ))}
        </ul>
        {sessions && !list.length && (
          <p className="mt-10 text-center text-soft">
            {sessions.length ? `No session matches “${q}”.` : "No Claude Code sessions yet. Start one with New session."}
          </p>
        )}
      </div>
    </div>
  );
}

function Empty({ route }: { route: Route }) {
  return (
    <div className="grid min-h-0 flex-1 place-items-center px-6">
      <div className="max-w-[420px] text-center">
        <Cat folder="purrbot" size={56} />
        <h2 className="mt-4 text-[22px] font-semibold tracking-[-0.01em]">
          {route.page === "new" ? "Start a new session" : "Nothing in this session yet"}
        </h2>
        <p className="mt-2 text-soft">
          {route.page === "new"
            ? "Choose the project folder in the box below, then say what you want. Switch to Terminal to run the Claude Code TUI there instead."
            : "Send a message to continue it, or open the Terminal view."}
        </p>
      </div>
    </div>
  );
}

function Skeleton() {
  return (
    <div className="mx-auto w-full max-w-[760px] flex-1 space-y-5 px-6 pt-8">
      {[70, 92, 60, 85].map((w, i) => (
        <div key={i} className={`h-4 animate-pulse rounded bg-side ${i % 2 ? "" : "ml-auto"}`} style={{ width: `${w}%` }} />
      ))}
    </div>
  );
}
