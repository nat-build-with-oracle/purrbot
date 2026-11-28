import {
  Bug,
  ChevronRight,
  Copy,
  Folder,
  GitBranch,
  MessagesSquare,
  Moon,
  PanelLeft,
  Plus,
  RefreshCw,
  Search,
  SquarePen,
  Star,
  Sun,
  TerminalSquare,
} from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  type AuthOptions,
  getAuth,
  getHerdr,
  getModels,
  getPrefs,
  getWriter,
  type ModelOption,
  sendToLive,
  type Writer,
  type HerdrAgent,
  listSessions,
  loadSession,
  type Prefs,
  putPrefs,
  runTurn,
  type SessionInfo,
  type TurnEvent,
} from "./api";
import { Cat } from "./cat";
import { Composer, Transcript } from "./Chat";
import { DebugPanel } from "./DebugPanel";
import { addBlocks, fromHistory, type Item, lastModel } from "./transcript";
import { ago, baseName, copyText, resumeCommand, shortPath } from "./util";
import { botKeyOf, byWorktree, type Group, groupByBot, prettyOracle, worktreeOf } from "./bots";

// ghostty-web (WASM) loads only when someone opens the Terminal view
const TerminalView = lazy(() => import("./TerminalView").then((m) => ({ default: m.TerminalView })));

type Route = { page: "home" } | { page: "session"; id: string } | { page: "new"; cwd: string } | { page: "bot"; key: string };
type View = "chat" | "terminal";
type Info = { gateway: string | null; terminals: { key: string; running: boolean }[] };

function readRoute(): Route {
  const h = location.hash.slice(1);
  const m = h.match(/^\/s\/([0-9a-f-]{36})/);
  if (m) return { page: "session", id: m[1] };
  if (h.startsWith("/bot/")) return { page: "bot", key: decodeURIComponent(h.slice(5)) };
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
  const [prefs, setPrefs] = useState<Prefs>({ pinnedSessions: [], pinnedFolders: [], auth: {}, model: {}, args: {} });
  const [herdr, setHerdr] = useState<HerdrAgent[]>([]);
  const [authOpts, setAuthOpts] = useState<AuthOptions | null>(null);
  const [models, setModels] = useState<ModelOption[] | null>(null);
  const [writer, setWriter] = useState<Writer>(null);
  const [debugOpen, setDebugOpen] = useState(() => location.search.includes("debug") || localStorage.getItem("purrbot-debug") === "1");
  const [claudeDebug, setClaudeDebug] = useState(() => localStorage.getItem("purrbot-claude-debug") === "1");
  useEffect(() => localStorage.setItem("purrbot-debug", debugOpen ? "1" : "0"), [debugOpen]);
  useEffect(() => localStorage.setItem("purrbot-claude-debug", claudeDebug ? "1" : "0"), [claudeDebug]);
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
    getPrefs()
      .then((p) => setPrefs({ ...p, model: p.model ?? {}, args: p.args ?? {}, pinnedFolders: [...new Set(p.pinnedFolders)] }))
      .catch(() => {});
  }, [refreshList, refreshInfo]);

  // which sessions are live in herdr panes (Heeler's Console idea): refresh every 5 s
  useEffect(() => {
    const tick = () => getHerdr().then(setHerdr).catch(() => {});
    tick();
    const t = setInterval(tick, 5000);
    return () => clearInterval(t);
  }, []);

  const savePrefs = useCallback((next: Prefs) => {
    setPrefs(next);
    putPrefs(next).catch(() => {});
  }, []);
  const togglePin = useCallback(
    (kind: "pinnedSessions" | "pinnedFolders", value: string) => {
      const list = prefs[kind];
      savePrefs({ ...prefs, [kind]: list.includes(value) ? list.filter((x) => x !== value) : [value, ...list] });
    },
    [prefs, savePrefs],
  );

  const current = route.page === "session" ? sessions?.find((s) => s.sessionId === route.id) : undefined;
  const sessionId = route.page === "session" ? route.id : null;
  const cwd = route.page === "session" ? (current?.cwd ?? "") : route.page === "new" ? newCwd : "";
  const termLive = Boolean(sessionId && info?.terminals.some((t) => t.key === sessionId && t.running));

  // One writer per session (server-enforced). While a terminal or a herdr pane runs this session,
  // the Chat view mirrors its JSONL every 2.5 s and the composer types into that process.
  useEffect(() => {
    if (!sessionId) return setWriter(null);
    let stop = false;
    const tick = async () => {
      try {
        const w = await getWriter(sessionId);
        if (stop) return;
        setWriter(w);
        if (w && w.by !== "chat" && view === "chat" && !busy) {
          const msgs = await loadSession(sessionId);
          if (!stop) {
            setItems(fromHistory(msgs));
            setModel(lastModel(msgs));
          }
        }
      } catch {
        /* next tick */
      }
    };
    tick();
    const t = setInterval(tick, 2500);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [sessionId, view, busy]);
  const liveWriter = writer && writer.by !== "chat" ? writer : null;
  const live = sessionId ? herdr.find((a) => a.sessionId === sessionId) : undefined;

  // credentials: remembered per folder; default = the folder's .envrc when it carries Claude auth, else the server env
  useEffect(() => {
    if (!cwd) return setAuthOpts(null);
    let stop = false;
    getAuth(cwd)
      .then((o) => !stop && setAuthOpts(o))
      .catch(() => !stop && setAuthOpts(null));
    return () => {
      stop = true;
    };
  }, [cwd]);
  const auth =
    prefs.auth[cwd] ??
    (authOpts?.folder.status === "allowed" && authOpts.folder.hasClaudeAuth ? "folder" : "server");
  const setAuth = (a: string) => savePrefs({ ...prefs, auth: { ...prefs.auth, [cwd]: a } });

  // model and Claude Code arguments, remembered per bot (Heeler: kind + Arguments field)
  const botKey = cwd ? botKeyOf(cwd).key : "";
  const modelChoice = prefs.model[botKey] ?? "";
  const args = prefs.args[botKey] ?? "";
  const setModelChoice = (m: string) => savePrefs({ ...prefs, model: { ...prefs.model, [botKey]: m } });
  const setArgs = (a: string) => savePrefs({ ...prefs, args: { ...prefs.args, [botKey]: a } });
  useEffect(() => {
    if (!cwd) return setModels(null);
    let stop = false;
    getModels(cwd, auth)
      .then((m) => !stop && setModels(m))
      .catch(() => !stop && setModels(null));
    return () => {
      stop = true;
    };
  }, [cwd, auth]);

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
    if (route.page === "home" || route.page === "bot") setView("chat");
  }, [route, loadHistory]);

  // coming back from the terminal: the TUI may have added turns
  useEffect(() => {
    refreshInfo();
    if (view === "chat" && sessionId) loadHistory(sessionId);
  }, [view]); // eslint-disable-line react-hooks/exhaustive-deps

  const send = useCallback(
    async (prompt: string, attachments: { path: string; mediaType: string }[] = []) => {
      if (view === "terminal") return setInject(prompt);
      if (sessionId && liveWriter) {
        setItems((it) => [...it, { kind: "user", id: `u${Date.now()}`, text: prompt }]);
        try {
          const r = await sendToLive(sessionId, prompt);
          setItems((it) => [...it, { kind: "meta", id: `m${Date.now()}`, text: `Typed into ${r.to}. This view follows its transcript.` }]);
        } catch (err) {
          setItems((it) => [...it, { kind: "meta", id: `e${Date.now()}`, text: (err as Error).message, tone: "error" }]);
        }
        return;
      }
      const ctrl = new AbortController();
      abort.current = ctrl;
      setBusy(true);
      setItems((it) => [
        ...it,
        ...attachments
          .filter((a) => a.mediaType.startsWith("image/"))
          .map((a, i) => ({ kind: "meta" as const, id: `a${Date.now()}${i}`, text: `Attached image ${a.path.split("/").pop()}` })),
        { kind: "user", id: `u${Date.now()}`, text: prompt },
      ]);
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
        await runTurn({ prompt, cwd, sessionId, auth, model: modelChoice || undefined, args, debug: claudeDebug, attachments }, onEvent, ctrl.signal);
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
    [view, route, cwd, sessionId, auth, modelChoice, args, refreshList, liveWriter, claudeDebug],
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
          prefs={prefs}
          herdr={herdr}
          onPin={togglePin}
        />
      )}
      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-[60px] shrink-0 items-center gap-3 border-b border-line px-4">
          <IconButton label={sideOpen ? "Hide sidebar" : "Show sidebar"} onClick={() => setSideOpen(!sideOpen)}>
            <PanelLeft size={18} />
          </IconButton>
          {route.page === "home" ? (
            <h1 className="text-[15px] font-semibold">Bots</h1>
          ) : route.page === "bot" ? (
            <div className="flex min-w-0 items-center gap-3">
              <Crumb href="#/" label="Bots" />
              <Cat folder={route.key} size={30} />
              <div className="min-w-0">
                <h1 className="truncate text-[15px] leading-tight font-semibold">{botName(route.key)}</h1>
                <p className="truncate text-[12px] text-faint">{route.key.startsWith("oracle:") ? "Oracle" : shortPath(route.key)}</p>
              </div>
            </div>
          ) : (
            <>
            <Crumb
              href={current?.cwd ? `#/bot/${encodeURIComponent(botKeyOf(current.cwd).key)}` : "#/"}
              label={current?.cwd ? botKeyOf(current.cwd).name : "Bots"}
            />
            <SessionHeading
              route={route}
              session={current}
              cwd={cwd}
              live={live}
              pinned={Boolean(sessionId && prefs.pinnedSessions.includes(sessionId))}
              onPin={() => sessionId && togglePin("pinnedSessions", sessionId)}
            />
            </>
          )}
          <div className="ml-auto flex items-center gap-2">
            {route.page !== "home" && route.page !== "bot" && <ViewSwitch view={view} onChange={setView} canTerminal={Boolean(sessionId || cwd) && !busy && writer?.by !== "chat"} />}
            <button
              type="button"
              aria-pressed={debugOpen}
              title="Debug: what happens behind the page"
              onClick={() => setDebugOpen(!debugOpen)}
              className={`grid size-9 place-items-center rounded-lg hover:bg-side ${debugOpen ? "bg-ginger-wash text-ginger" : "text-soft hover:text-ink"}`}
            >
              <Bug size={17} />
            </button>
            <IconButton label={dark ? "Light theme" : "Dark theme"} onClick={() => setDark(!dark)}>
              {dark ? <Sun size={17} /> : <Moon size={17} />}
            </IconButton>
          </div>
        </header>

        {route.page === "home" ? (
          <Home sessions={sessions} error={listError} prefs={prefs} herdr={herdr} onPin={togglePin} />
        ) : route.page === "bot" ? (
          <BotPage botKey={route.key} sessions={sessions} prefs={prefs} herdr={herdr} onPin={togglePin} />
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
              pane={live?.pane ?? null}
              auth={auth}
              model={modelChoice}
              args={args}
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
                attach="path"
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
              disabledReason={writer?.by === "chat" && !busy ? "A chat turn from another tab is running on this session." : undefined}
              placeholder={
                liveWriter
                  ? `Runs in ${liveWriter.by === "herdr" ? `herdr pane ${liveWriter.pane}` : "the Terminal view"}: your message is typed there`
                  : route.page === "new"
                    ? "Start a new session"
                    : "Reply to this session"
              }
              auth={auth}
              authOptions={authOpts}
              onAuth={setAuth}
              models={models}
              modelChoice={modelChoice}
              onModel={setModelChoice}
              args={args}
              onArgs={setArgs}
              onSend={send}
              onStop={() => abort.current?.abort()}
            />
          </>
        )}
      </main>
      {debugOpen && (
        <DebugPanel sessionId={sessionId} claudeDebug={claudeDebug} onClaudeDebug={setClaudeDebug} onClose={() => setDebugOpen(false)} />
      )}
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

function SessionHeading({
  route,
  session,
  cwd,
  live,
  pinned,
  onPin,
}: {
  route: Route;
  session?: SessionInfo;
  cwd: string;
  live?: HerdrAgent;
  pinned: boolean;
  onPin: () => void;
}) {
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
        <div className="flex min-w-0 items-center gap-2">
          <h1 className="truncate text-[15px] leading-tight font-semibold">{titleOf(session)}</h1>
          <button type="button" onClick={onPin} aria-label={pinned ? "Unpin session" : "Pin session"} title={pinned ? "Unpin" : "Pin"}>
            <Star size={14} className={pinned ? "fill-ginger-fill text-ginger-fill" : "text-faint hover:text-ink"} />
          </button>
          {live && <HerdrBadge agent={live} />}
        </div>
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

// Folders mode: the plain list, one group per folder exactly as Claude Code recorded it.
function plainFolders(list: SessionInfo[]): Group[] {
  const map = new Map<string, Group>();
  for (const s of list) {
    const f = s.cwd ?? "";
    const g = map.get(f) ?? { key: f, name: baseName(f), kind: "folder" as const, folder: f, sessions: [], last: 0, worktrees: 0 };
    g.sessions.push(s);
    g.last = Math.max(g.last, s.lastModified);
    map.set(f, g);
  }
  return [...map.values()].sort((a, b) => b.last - a.last);
}

const botName = (key: string) => (key.startsWith("oracle:") ? prettyOracle(key.slice(7)) : baseName(key));

function Sidebar({
  sessions,
  error,
  activeId,
  onRefresh,
  gateway,
  prefs,
  herdr,
  onPin,
}: {
  sessions: SessionInfo[] | null;
  error: string | null;
  activeId: string | null;
  onRefresh: () => void;
  gateway: string | null;
  prefs: Prefs;
  herdr: HerdrAgent[];
  onPin: (kind: "pinnedSessions" | "pinnedFolders", value: string) => void;
}) {
  const [filter, setFilter] = useState("");
  const [open, setOpen] = useState<Record<string, boolean>>({});
  // Bots: oracles and repos with their worktrees. Folders: one row per folder, newest first, nothing merged.
  const [mode, setMode] = useState<"bots" | "folders" | "sessions">(() => {
    const m = localStorage.getItem("purrbot-sidebar");
    return m === "folders" || m === "sessions" ? m : "bots";
  });
  const [order, setOrder] = useState<"updated" | "created">(() =>
    localStorage.getItem("purrbot-session-order") === "created" ? "created" : "updated",
  );
  useEffect(() => localStorage.setItem("purrbot-session-order", order), [order]);
  useEffect(() => localStorage.setItem("purrbot-sidebar", mode), [mode]);
  const groups = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const list = (sessions ?? []).filter(
      (s) => !q || titleOf(s).toLowerCase().includes(q) || (s.cwd ?? "").toLowerCase().includes(q),
    );
    const pinned = new Set(prefs.pinnedFolders);
    const first = (gs: Group[]) => [...gs.filter((g) => pinned.has(g.key)), ...gs.filter((g) => !pinned.has(g.key))];
    if (mode === "folders") return first(plainFolders(list));
    const groups = groupByBot(list);
    return [
      ...first(groups.filter((g) => g.kind === "oracle")),
      ...first(groups.filter((g) => g.kind === "folder")),
    ];
  }, [sessions, filter, prefs.pinnedFolders, mode]);
  const liveIds = new Set(herdr.map((a) => a.sessionId));
  const pinnedSessions = prefs.pinnedSessions
    .map((id) => sessions?.find((s) => s.sessionId === id))
    .filter((s): s is SessionInfo => Boolean(s));
  const activeCwd = sessions?.find((s) => s.sessionId === activeId)?.cwd;
  const activeBot = mode === "folders" ? (activeCwd ?? "") : botKeyOf(activeCwd).key;

  return (
    <aside className="flex w-[280px] shrink-0 flex-col border-r border-line bg-side">
      <a href="#/" className="flex h-[60px] shrink-0 items-center gap-2.5 px-5" title="Bots home">
        <Cat folder="purrbot" size={26} />
        <span className="text-[17px] font-semibold tracking-[-0.01em]">purrbot</span>
      </a>
      <nav className="space-y-0.5 px-3">
        <NavItem icon={<SquarePen size={17} />} label="New session" onClick={() => go("/new")} />
        <NavItem icon={<MessagesSquare size={17} />} label="Bots" onClick={() => go("/")} />
      </nav>
      <div className="mt-5 flex items-center justify-between px-5 text-[12.5px] font-medium text-faint">
        <div role="tablist" aria-label="Group sessions by" className="flex rounded-lg bg-raise p-0.5">
          {(["bots", "folders", "sessions"] as const).map((m) => (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={mode === m}
              onClick={() => setMode(m)}
              className={`rounded-md px-2.5 py-0.5 text-[12px] font-medium ${mode === m ? "bg-bg text-ink shadow-[0_1px_2px_rgb(0_0_0/0.1)]" : "text-faint hover:text-ink"}`}
            >
              {m === "bots" ? "Bots" : m === "folders" ? "Folders" : "Sessions"}
            </button>
          ))}
        </div>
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
        {pinnedSessions.length > 0 && !filter && (
          <div className="mb-2 border-b border-line pb-2">
            <p className="px-2 pt-1 pb-1 text-[12px] font-medium text-faint">Pinned</p>
            {pinnedSessions.map((s) => (
              <a
                key={s.sessionId}
                href={`#/s/${s.sessionId}`}
                className={`group flex items-center gap-2 rounded-lg px-2 py-1.5 text-[13px] ${
                  s.sessionId === activeId ? "bg-raise font-medium text-ink" : "text-soft hover:bg-raise hover:text-ink"
                }`}
              >
                <Cat folder={s.cwd ?? ""} size={18} live={liveIds.has(s.sessionId)} />
                <span className="min-w-0 flex-1 truncate">{titleOf(s)}</span>
                <PinButton on label="session" onClick={() => onPin("pinnedSessions", s.sessionId)} />
              </a>
            ))}
          </div>
        )}
        {error && <p className="px-3 py-2 text-[13px] text-danger">Could not list sessions: {error}</p>}
        {!sessions && !error && <p className="px-3 py-2 text-[13px] text-faint">Loading sessions…</p>}
        {sessions && !groups.length && <p className="px-3 py-2 text-[13px] text-faint">No session matches “{filter}”.</p>}
        {mode === "sessions" ? (
          <SessionFlat
            sessions={(sessions ?? []).filter(
              (s) => !filter.trim() || titleOf(s).toLowerCase().includes(filter.trim().toLowerCase()) || (s.cwd ?? "").toLowerCase().includes(filter.trim().toLowerCase()),
            )}
            order={order}
            setOrder={setOrder}
            activeId={activeId}
            liveIds={liveIds}
            prefs={prefs}
            onPin={onPin}
          />
        ) : mode === "bots" ? (
          <BotTree
            activeCwd={activeCwd ?? ""}
            groups={groups}
            herdr={herdr}
            activeId={activeId}
            activeBot={activeBot}
            open={open}
            setOpen={setOpen}
            filter={filter}
            prefs={prefs}
            onPin={onPin}
          />
        ) : (
          groups.map((g, i) => {

          const isOpen = open[g.key] ?? (g.key === activeBot || Boolean(filter));
          const header = false;
          return (
            <div key={g.key} className="mt-0.5">
              {header && (
                <p className="px-2 pt-3 pb-1 text-[12px] font-medium text-faint">
                  {g.kind === "oracle" ? "Oracles" : "Folders"}
                </p>
              )}
              <button
                type="button"
                onClick={() => setOpen({ ...open, [g.key]: !isOpen })}
                aria-expanded={isOpen}
                className="group flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13.5px] hover:bg-raise"
                title={g.folder}
              >
                <ChevronRight size={13} className={`shrink-0 text-faint transition-transform duration-150 ${isOpen ? "rotate-90" : ""}`} />
                {g.kind === "oracle" ? <Cat folder={g.key} size={16} /> : <Folder size={15} className="shrink-0 text-soft" />}
                <span className="min-w-0 flex-1 truncate font-medium">{g.name}</span>
                <PinButton on={prefs.pinnedFolders.includes(g.key)} label="bot" onClick={() => onPin("pinnedFolders", g.key)} />
                <span className="w-5 text-right text-[12px] text-faint tabular">{g.sessions.length}</span>
              </button>
              {isOpen && (
                <div className="pb-1 pl-6">
                  {(mode === "folders" ? [{ worktree: null, sessions: g.sessions.slice(0, 16) }] : byWorktree(g.sessions.slice(0, 16))).map((w) => (
                    <div key={w.worktree ?? "(root)"}>
                      {false && (
                        <p className="flex items-center gap-1.5 truncate px-2 pt-1.5 pb-0.5 text-[11.5px] text-faint" title={w.worktree ?? "repo"}>
                          <GitBranch size={11} className="shrink-0" />
                          <span className="truncate">{w.worktree ?? "main checkout"}</span>
                        </p>
                      )}
                  {w.sessions.map((s) => (
                    <a
                      key={s.sessionId}
                      href={`#/s/${s.sessionId}`}
                      className={`group flex items-center gap-2 rounded-lg px-2 py-1.5 text-[13px] ${
                        s.sessionId === activeId ? "bg-raise font-medium text-ink" : "text-soft hover:bg-raise hover:text-ink"
                      }`}
                    >
                      {liveIds.has(s.sessionId) && (
                        <span className="size-1.5 shrink-0 rounded-full bg-[#4cae6a]" title="Live in a herdr pane" />
                      )}
                      <span className="min-w-0 flex-1 truncate">{titleOf(s)}</span>
                      <PinButton
                        on={prefs.pinnedSessions.includes(s.sessionId)}
                        label="session"
                        onClick={() => onPin("pinnedSessions", s.sessionId)}
                      />
                      <span className="shrink-0 text-[11.5px] text-faint tabular">{ago(s.lastModified)}</span>
                    </a>
                  ))}
                    </div>
                  ))}
                  {g.sessions.length > 16 && (
                    <p className="px-2 py-1 text-[12px] text-faint">+ {g.sessions.length - 16} more on the bot page</p>
                  )}
                  <a
                    href={`#/bot/${encodeURIComponent(mode === "folders" ? botKeyOf(g.folder).key : g.key)}`}
                    className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[12.5px] text-faint hover:bg-raise hover:text-ink"
                  >
                    <ChevronRight size={13} /> Open bot page
                  </a>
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
        })
        )}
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

type Bot = Group & { live: HerdrAgent[] };

function botsFrom(sessions: SessionInfo[], herdr: HerdrAgent[]): Map<string, Bot> {
  const map = new Map<string, Bot>();
  for (const g of groupByBot(sessions)) map.set(g.key, { ...g, live: [] });
  for (const a of herdr) {
    const s = sessions.find((x) => x.sessionId === a.sessionId);
    const k = s?.cwd ? botKeyOf(s.cwd).key : null;
    if (k && map.has(k)) map.get(k)!.live.push(a);
  }
  return map;
}

const needsYou = (a: HerdrAgent) => a.status === "blocked";

function botState(b: Bot): { label: string; tone: "need" | "work" | "idle" | "rest" } {
  if (b.live.some(needsYou)) return { label: "needs you", tone: "need" };
  if (b.live.some((a) => a.status === "working")) return { label: "working", tone: "work" };
  if (b.live.length) return { label: "idle in herdr", tone: "idle" };
  return { label: `last ${ago(b.last)}`, tone: "rest" };
}

const TONE = {
  need: "text-ginger",
  work: "text-[#2f8a4c] dark:text-[#8fd3a0]",
  idle: "text-soft",
  rest: "text-faint",
};
const DOT = { need: "bg-ginger-fill", work: "bg-[#4cae6a]", idle: "bg-soft", rest: "bg-line" };

function BotCard({ bot, pinned, onPin }: { bot: Bot; pinned: boolean; onPin: () => void }) {
  const st = botState(bot);
  return (
    <a
      href={`#/bot/${encodeURIComponent(bot.key)}`}
      className="group flex flex-col gap-3 rounded-2xl border border-line bg-bg p-4 transition-shadow duration-150 hover:shadow-[0_8px_28px_-16px_rgb(0_0_0/0.35)]"
    >
      <div className="flex items-start gap-3">
        <Cat folder={bot.key} size={40} live={bot.live.length > 0} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15.5px] font-semibold">{bot.name}</p>
          <p className={`flex items-center gap-1.5 text-[12.5px] font-medium ${TONE[st.tone]}`}>
            <span className={`size-1.5 rounded-full ${DOT[st.tone]}`} />
            {st.label}
          </p>
        </div>
        <PinButton on={pinned} label="bot" onClick={onPin} />
      </div>
      <p className="truncate font-mono text-[11.5px] text-faint">
        {bot.worktrees ? `${shortPath(bot.folder)} · ${bot.worktrees} worktree${bot.worktrees === 1 ? "" : "s"}` : shortPath(bot.folder)}
      </p>
      <p className="text-[12.5px] text-soft tabular">
        {bot.sessions.length} session{bot.sessions.length === 1 ? "" : "s"} · {bot.live.length} live
      </p>
    </a>
  );
}

function Home({
  sessions,
  error,
  prefs,
  herdr,
  onPin,
}: {
  sessions: SessionInfo[] | null;
  error: string | null;
  prefs: Prefs;
  herdr: HerdrAgent[];
  onPin: (kind: "pinnedSessions" | "pinnedFolders", value: string) => void;
}) {
  const [q, setQ] = useState("");
  const bots = useMemo(() => botsFrom(sessions ?? [], herdr), [sessions, herdr]);
  const pinned = new Set(prefs.pinnedFolders);
  const all = [...bots.values()];
  const oracles = [...all.filter((b) => b.kind === "oracle" && pinned.has(b.key)), ...all.filter((b) => b.kind === "oracle" && !pinned.has(b.key))];
  const pinnedBots = all.filter((b) => b.kind === "folder" && pinned.has(b.key));
  const liveBots = all.filter((b) => b.kind === "folder" && b.live.length && !pinned.has(b.key));
  const need = herdr.filter(needsYou).length;
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (sessions ?? []).filter((s) => !t || titleOf(s).toLowerCase().includes(t) || (s.cwd ?? "").toLowerCase().includes(t));
  }, [sessions, q]);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-[1080px] px-8 pt-12 pb-16">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div>
            <h2 className="text-[44px] leading-[1.05] font-bold tracking-[-0.03em] text-balance">
              {need ? (
                <>
                  <span className="text-ginger tabular">{need}</span> need{need === 1 ? "s" : ""} you
                </>
              ) : (
                <>
                  Pick up <span className="text-ginger">a thread.</span>
                </>
              )}
            </h2>
            <p className="mt-3 text-[15px] text-soft tabular">
              {sessions
                ? `${herdr.length} live in herdr · ${oracles.length} oracles · ${bots.size - oracles.length} folders · ${sessions.length} sessions`
                : "Reading the sessions on this computer…"}
            </p>
          </div>
          <a
            href="#/new"
            className="flex items-center gap-2 rounded-full bg-ginger-fill px-5 py-2.5 text-[14.5px] font-semibold text-ginger-ink hover:bg-[#f09a45]"
          >
            <Plus size={17} strokeWidth={2.4} /> New session
          </a>
        </div>

        {oracles.length > 0 && (
          <Section title="Oracles" note="folders with a -oracle repo in their path, worktrees included">
            {oracles.map((b) => (
              <BotCard key={b.key} bot={b} pinned={pinned.has(b.key)} onPin={() => onPin("pinnedFolders", b.key)} />
            ))}
          </Section>
        )}

        <Section title="Pinned folders" note={pinnedBots.length ? undefined : "Pin a folder with the star to keep it here."}>
          {pinnedBots.map((b) => (
            <BotCard key={b.key} bot={b} pinned onPin={() => onPin("pinnedFolders", b.key)} />
          ))}
        </Section>

        {liveBots.length > 0 && (
          <Section title="Live in herdr">
            {liveBots.map((b) => (
              <BotCard key={b.key} bot={b} pinned={false} onPin={() => onPin("pinnedFolders", b.key)} />
            ))}
          </Section>
        )}

        <h3 className="mt-12 text-[13px] font-semibold text-soft">All sessions</h3>
        <label className="mt-3 flex items-center gap-3 rounded-xl border border-line bg-bg px-4 py-3">
          <Search size={17} className="text-faint" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Find a session by title or folder"
            className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-faint"
          />
        </label>
        {error && <p className="mt-6 text-danger">Could not list sessions: {error}</p>}
        <SessionList sessions={list.slice(0, 120)} prefs={prefs} herdr={herdr} onPin={onPin} />
        {sessions && !list.length && (
          <p className="mt-10 text-center text-soft">
            {sessions.length ? `No session matches “${q}”.` : "No Claude Code sessions yet. Start one with New session."}
          </p>
        )}
      </div>
    </div>
  );
}

function Section({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="mt-10">
      <div className="flex items-baseline gap-3">
        <h3 className="text-[13px] font-semibold text-soft">{title}</h3>
        {note && <span className="text-[12.5px] text-faint">{note}</span>}
      </div>
      <div className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(230px,1fr))] gap-3">{children}</div>
    </section>
  );
}

function SessionList({
  sessions,
  prefs,
  herdr,
  onPin,
}: {
  sessions: SessionInfo[];
  prefs: Prefs;
  herdr: HerdrAgent[];
  onPin: (kind: "pinnedSessions" | "pinnedFolders", value: string) => void;
}) {
  return (
    <ul className="mt-4 divide-y divide-line">
      {sessions.map((s) => {
        const a = herdr.find((x) => x.sessionId === s.sessionId);
        return (
          <li key={s.sessionId}>
            <a href={`#/s/${s.sessionId}`} className="group flex items-center gap-4 rounded-xl px-2 py-3 hover:bg-side">
              <Cat folder={s.cwd ?? ""} size={34} live={Boolean(a)} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-medium">{titleOf(s)}</span>
                <span className="block truncate text-[12.5px] text-faint">
                  {botKeyOf(s.cwd).kind === "oracle" ? `${botKeyOf(s.cwd).name}${worktreeOf(s.cwd) ? ` · ${worktreeOf(s.cwd)}` : ""}` : shortPath(s.cwd)}
                  {s.gitBranch ? ` · ${s.gitBranch}` : ""}
                </span>
              </span>
              {a && <HerdrBadge agent={a} />}
              <PinButton
                on={prefs.pinnedSessions.includes(s.sessionId)}
                label="session"
                onClick={() => onPin("pinnedSessions", s.sessionId)}
              />
              <span className="w-10 shrink-0 text-right text-[12.5px] text-faint tabular">{ago(s.lastModified)}</span>
              <ChevronRight size={16} className="shrink-0 text-faint group-hover:text-ink" />
            </a>
          </li>
        );
      })}
    </ul>
  );
}

function BotPage({
  botKey,
  sessions,
  prefs,
  herdr,
  onPin,
}: {
  botKey: string;
  sessions: SessionInfo[] | null;
  prefs: Prefs;
  herdr: HerdrAgent[];
  onPin: (kind: "pinnedSessions" | "pinnedFolders", value: string) => void;
}) {
  const mine = (sessions ?? []).filter((s) => botKeyOf(s.cwd).key === botKey);
  const bot: Bot = botsFrom(mine, herdr).get(botKey) ?? {
    ...botKeyOf(botKey.startsWith("oracle:") ? `/${botKey.slice(7)}` : botKey),
    key: botKey,
    folder: botKey.startsWith("oracle:") ? "" : botKey,
    sessions: [],
    last: 0,
    worktrees: 0,
    live: [],
  };
  const st = botState(bot);
  const pinned = prefs.pinnedFolders.includes(botKey);
  const ordered = (list: SessionInfo[]) =>
    [...list].sort(
      (a, b) =>
        Number(prefs.pinnedSessions.includes(b.sessionId)) - Number(prefs.pinnedSessions.includes(a.sessionId)) ||
        b.lastModified - a.lastModified,
    );
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-[880px] px-8 pt-12 pb-16">
        <div className="flex flex-wrap items-center gap-5">
          <Cat folder={botKey} size={72} live={bot.live.length > 0} />
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-[38px] leading-[1.1] font-bold tracking-[-0.03em]">{bot.name}</h2>
            <p className={`mt-1 flex items-center gap-2 text-[14px] font-medium ${TONE[st.tone]}`}>
              <span className={`size-2 rounded-full ${DOT[st.tone]}`} />
              {st.label}
              <span className="font-normal text-faint tabular">
                · {mine.length} session{mine.length === 1 ? "" : "s"} · {bot.worktrees} worktree{bot.worktrees === 1 ? "" : "s"} ·{" "}
                {bot.live.length} live
              </span>
            </p>
            <p className="mt-1 truncate font-mono text-[12px] text-faint">{shortPath(bot.folder)}</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onPin("pinnedFolders", botKey)}
              className="flex items-center gap-2 rounded-full border border-line px-4 py-2 text-[14px] font-medium hover:bg-side"
            >
              <Star size={15} className={pinned ? "fill-ginger-fill text-ginger-fill" : "text-soft"} />
              {pinned ? "Pinned" : "Pin bot"}
            </button>
            {bot.folder && (
              <a
                href={`#/new?cwd=${encodeURIComponent(bot.folder)}`}
                className="flex items-center gap-2 rounded-full bg-ginger-fill px-4 py-2 text-[14px] font-semibold text-ginger-ink hover:bg-[#f09a45]"
              >
                <Plus size={16} strokeWidth={2.4} /> New session
              </a>
            )}
          </div>
        </div>
        {byWorktree(mine).map((w) => (
          <section key={w.worktree ?? "(root)"} className="mt-9">
            <h3 className="flex items-center gap-2 text-[13px] font-semibold text-soft" title={w.sessions[0].cwd}>
              <GitBranch size={14} className="shrink-0" />
              <span className="min-w-0 truncate">{w.worktree ?? "Main checkout"}</span>
              <span className="shrink-0 font-normal text-faint tabular">{w.sessions.length}</span>
              <a
                href={`#/new?cwd=${encodeURIComponent(w.sessions[0].cwd ?? "")}`}
                className="ml-auto flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-[12px] font-medium text-faint hover:bg-side hover:text-ink"
              >
                <Plus size={13} /> New here
              </a>
            </h3>
            <SessionList sessions={ordered(w.sessions)} prefs={prefs} herdr={herdr} onPin={onPin} />
          </section>
        ))}
        {sessions && !mine.length && <p className="mt-8 text-soft">No sessions for this bot yet. Start one with New session.</p>}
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

function HerdrBadge({ agent }: { agent: HerdrAgent }) {
  const tone =
    agent.status === "working"
      ? "bg-[#e8f3ea] text-[#24683a] dark:bg-[#1f3424] dark:text-[#9ad7a8]"
      : agent.status === "blocked"
        ? "bg-ginger-wash text-ginger"
        : "bg-side text-soft";
  return (
    <span
      className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium tabular ${tone}`}
      title={`Live in herdr pane ${agent.pane}${agent.name ? ` (${agent.name})` : ""}`}
    >
      herdr {agent.pane} · {agent.status}
    </span>
  );
}

function PinButton({ on, onClick, label }: { on: boolean; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      aria-label={on ? `Unpin ${label}` : `Pin ${label}`}
      title={on ? "Unpin" : "Pin"}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onClick();
      }}
      className={`grid size-6 shrink-0 place-items-center rounded-md hover:bg-raise ${on ? "" : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100"}`}
    >
      <Star size={13} className={on ? "fill-ginger-fill text-ginger-fill" : "text-faint"} />
    </button>
  );
}

function Crumb({ href, label }: { href: string; label: string }) {
  return (
    <a
      href={href}
      className="flex shrink-0 items-center gap-1 rounded-lg px-2 py-1.5 text-[13px] font-medium text-soft hover:bg-side hover:text-ink"
      title={`Back to ${label}`}
    >
      <ChevronRight size={14} className="rotate-180" />
      <span className="max-w-[140px] truncate">{label}</span>
    </a>
  );
}

// Bots mode, drawn like the herdr sidebar: a status ring and the repo, its branch underneath,
// worktrees hanging off it on tree lines. A row opens its sessions; the name of a repo opens the bot page.
function statusOf(sessions: SessionInfo[], herdr: HerdrAgent[]) {
  const live = herdr.filter((a) => sessions.some((s) => s.sessionId === a.sessionId));
  if (live.some((a) => a.status === "blocked")) return { glyph: "●", cls: "text-ginger-fill", label: "needs you" };
  if (live.some((a) => a.status === "working")) return { glyph: "◐", cls: "text-[#d9a400]", label: "working" };
  if (live.length) return { glyph: "○", cls: "text-[#4cae6a]", label: "idle in herdr" };
  return { glyph: "○", cls: "text-faint", label: "not running" };
}

function BotTree({
  activeCwd,
  groups,
  herdr,
  activeId,
  activeBot,
  open,
  setOpen,
  filter,
  prefs,
  onPin,
}: {
  activeCwd: string;
  groups: Group[];
  herdr: HerdrAgent[];
  activeId: string | null;
  activeBot: string;
  open: Record<string, boolean>;
  setOpen: (o: Record<string, boolean>) => void;
  filter: string;
  prefs: Prefs;
  onPin: (kind: "pinnedSessions" | "pinnedFolders", value: string) => void;
}) {
  const liveIds = new Set(herdr.map((a) => a.sessionId));
  // the row (repo checkout or worktree) the open session belongs to: marked strongly and scrolled into view
  const activeWt = activeId ? worktreeOf(activeCwd) : undefined;
  const here = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    here.current?.scrollIntoView({ block: "nearest" });
  }, [activeId]);
  // the open session's repo/worktree row: inverted (dark plate, light text), like a selected row in herdr or Finder
  const HERE = "bg-ink font-semibold text-bg [&_a]:text-bg [&_span]:text-bg/85";
  const sessionRows = (list: SessionInfo[], indent: string) =>
    list.slice(0, 10).map((s) => (
      <a
        key={s.sessionId}
        href={`#/s/${s.sessionId}`}
        className={`group flex items-center gap-2 rounded-md py-1 pr-2 font-sans text-[12.5px] ${indent} ${
          s.sessionId === activeId ? "bg-raise font-medium text-ink" : "text-soft hover:bg-raise hover:text-ink"
        }`}
      >
        <span className={`size-1.5 shrink-0 rounded-full ${liveIds.has(s.sessionId) ? "bg-[#4cae6a]" : "bg-line"}`} />
        <span className="min-w-0 flex-1 truncate">{titleOf(s)}</span>
        <PinButton on={prefs.pinnedSessions.includes(s.sessionId)} label="session" onClick={() => onPin("pinnedSessions", s.sessionId)} />
        <span className="shrink-0 text-[11px] text-faint tabular">{ago(s.lastModified)}</span>
      </a>
    ));
  return (
    <div className="font-mono text-[13px]">
      {groups.map((g, gi) => {
        const header = gi === 0 || groups[gi - 1].kind !== g.kind;
        const parts = byWorktree(g.sessions);
        const root = parts.find((p) => p.worktree === null);
        const trees = parts.filter((p) => p.worktree !== null);
        const st = statusOf(g.sessions, herdr);
        const k = `${g.key}::root`;
        const isOpen = open[k] ?? Boolean(filter || (root && root.sessions.some((s) => s.sessionId === activeId)));
        const rootHere = g.key === activeBot && activeId !== null && activeWt === null;
        const branch = root?.sessions[0]?.gitBranch; // the repo checkout's own branch; worktrees carry theirs
        return (
          <div key={g.key}>
            {header && (
              <p className="px-2 pt-3 pb-1 font-sans text-[12px] font-medium text-faint">{g.kind === "oracle" ? "Oracles" : "Folders"}</p>
            )}
            <div
              ref={rootHere ? here : undefined}
              className={`group flex cursor-pointer items-start gap-2 rounded-md px-2 py-1 ${rootHere ? HERE : "hover:bg-raise"}`}
              onClick={() => setOpen({ ...open, [k]: !isOpen })}
              title={`${g.folder} · ${st.label}`}
            >
              <span className={`w-3 shrink-0 text-center leading-5 ${st.cls}`}>{st.glyph}</span>
              <span className="min-w-0 flex-1">
                <a
                  href={`#/bot/${encodeURIComponent(g.key)}`}
                  onClick={(e) => e.stopPropagation()}
                  className={`block truncate leading-5 text-ink hover:underline ${g.key === activeBot ? "font-semibold" : ""}`}
                >
                  {g.kind === "oracle" ? g.name.replace(/ Oracle$/, "").toLowerCase().replace(/ /g, "-") + "-oracle" : g.name}
                </a>
                {branch && <span className="block truncate text-[12px] leading-4 text-faint">{branch}</span>}
              </span>
              <PinButton on={prefs.pinnedFolders.includes(g.key)} label="bot" onClick={() => onPin("pinnedFolders", g.key)} />
            </div>
            {isOpen && root && sessionRows(root.sessions, "pl-7")}
            {trees.map((t, ti) => {
              const tk = `${g.key}::${t.worktree}`;
              const tOpen = open[tk] ?? Boolean(filter || t.sessions.some((s) => s.sessionId === activeId));
              const ts = statusOf(t.sessions, herdr);
              const last = ti === trees.length - 1;
              const wtHere = g.key === activeBot && activeWt === t.worktree;
              return (
                <div key={tk}>
                  <div
                    ref={wtHere ? here : undefined}
                    className={`flex cursor-pointer items-center gap-1.5 rounded-md py-0.5 pr-2 pl-4 ${wtHere ? HERE : "hover:bg-raise"}`}
                    onClick={() => setOpen({ ...open, [tk]: !tOpen })}
                    title={`${t.sessions[0].cwd} · ${ts.label}`}
                  >
                    <span className="shrink-0 text-faint">{last ? "└─" : "├─"}</span>
                    <span className={`w-3 shrink-0 text-center ${ts.cls}`}>{ts.glyph}</span>
                    <span className={`min-w-0 flex-1 truncate ${wtHere ? "text-ink" : "text-soft"}`}>{t.worktree}</span>
                    <span className="text-[11px] text-faint tabular">{t.sessions.length}</span>
                  </div>
                  {tOpen && <div className="font-sans">{sessionRows(t.sessions, "pl-12")}</div>}
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

// Sessions mode: every session, one row each, by last update or by creation; each row says both times.
function SessionFlat({
  sessions,
  order,
  setOrder,
  activeId,
  liveIds,
  prefs,
  onPin,
}: {
  sessions: SessionInfo[];
  order: "updated" | "created";
  setOrder: (o: "updated" | "created") => void;
  activeId: string | null;
  liveIds: Set<string>;
  prefs: Prefs;
  onPin: (kind: "pinnedSessions" | "pinnedFolders", value: string) => void;
}) {
  const created = (s: SessionInfo) => s.createdAt ?? s.lastModified;
  const list = [...sessions].sort((a, b) => (order === "updated" ? b.lastModified - a.lastModified : created(b) - created(a)));
  return (
    <div>
      <div className="flex items-center gap-1 px-2 pt-1 pb-2 text-[12px] text-faint">
        Sort by
        {(["updated", "created"] as const).map((o) => (
          <button
            key={o}
            type="button"
            onClick={() => setOrder(o)}
            className={`rounded-md px-2 py-0.5 font-medium ${order === o ? "bg-raise text-ink" : "hover:text-ink"}`}
          >
            {o === "updated" ? "last update" : "created"}
          </button>
        ))}
      </div>
      {list.slice(0, 300).map((s) => {
        const bot = botKeyOf(s.cwd);
        const wt = worktreeOf(s.cwd);
        const c = created(s);
        const edited = s.lastModified - c > 60_000;
        return (
          <a
            key={s.sessionId}
            href={`#/s/${s.sessionId}`}
            className={`group block rounded-md px-2 py-1.5 ${s.sessionId === activeId ? "bg-ink text-bg" : "hover:bg-raise"}`}
          >
            <span className="flex items-center gap-2">
              {liveIds.has(s.sessionId) && <span className="size-1.5 shrink-0 rounded-full bg-[#4cae6a]" title="Live in a herdr pane" />}
              <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{titleOf(s)}</span>
              <PinButton on={prefs.pinnedSessions.includes(s.sessionId)} label="session" onClick={() => onPin("pinnedSessions", s.sessionId)} />
            </span>
            <span className={`flex items-center gap-1.5 text-[11.5px] tabular ${s.sessionId === activeId ? "text-bg/75" : "text-faint"}`}>
              <span className="min-w-0 truncate">
                {bot.name}
                {wt ? ` · ${wt}` : ""}
              </span>
              <span className="ml-auto shrink-0" title={`created ${new Date(c).toLocaleString()} · updated ${new Date(s.lastModified).toLocaleString()}`}>
                {order === "created" ? `created ${ago(c)}${edited ? ` · upd ${ago(s.lastModified)}` : ""}` : `upd ${ago(s.lastModified)}`}
              </span>
            </span>
          </a>
        );
      })}
    </div>
  );
}
