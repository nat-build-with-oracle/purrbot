import { Suspense, lazy, useCallback, useEffect, useRef, useState } from "react";
import { Bug, Info as InfoIcon, Moon, PanelLeft, Sun } from "lucide-react";
import { type AuthOptions, type HerdrAgent, type ModelOption, type Prefs, type SessionInfo, type TurnEvent, type Writer, getAuth, getHerdr, getModels, getOmpModels, getPrefs, getWriter, listSessions, loadSession, putPrefs, runTurn, sendToLive, stopTurn, moveFromHerdr, fileSession, getWaiting, getWaitingInfo, getWorking, forkSessionApi, openInHerdr, summonToHerdr, setMainSession, answerApproval, getApprovals, type Permission } from "./api";
import { Cat } from "./cat";
import { BRAND, DARK_BY_DEFAULT, LOOK, NEW_FRAME } from "./look";
import { shortPath } from "./util";
import { botKeyOf } from "./bots";
import { type Info, type Route, type View, botName, setHashParam } from "./lib";
import { ConfirmButton, Crumb, IconButton } from "./ui";
import { SessionHeading, ViewSwitch } from "./Header";
import { Sidebar } from "./Sidebar";
import { SiteSidebar } from "./SiteSidebar";
import { Home } from "./Home";
import { BotPage } from "./BotPage";
import { DebugPanel } from "./DebugPanel";
import { Composer, Transcript, SessionStatus } from "./Chat";
import { addBlocks, fromHistory, type Item, lastModel } from "./transcript";
import { report } from "./telemetry";
import { BotAvatar, IdentityProvider, useIdentities, useIdentity } from "./identity";
import { SettingsPage } from "./SettingsPage";
import { ProofPage } from "./ProofPage";
import { NewBotPage } from "./NewBot";
import { Lightbox } from "./Lightbox";
import { ActionsProvider, type MenuItem, useMenu } from "./ContextMenu";
import { Archive as ArchiveIcon, Copy as CopyIcon, Crown, EyeOff, GitFork, Lock, Pencil, Play, Settings as Gear, Sparkles, SquareTerminal, Star as StarIcon, FolderOpen } from "lucide-react";
import { getConfig, type Config, type WsBot } from "./api";
import { copyText, resumeCommand } from "./util";
import { titleOf } from "./lib";
import { SendBar } from "./SendBar";
import { CommandPalette } from "./CommandPalette";
import { TeamPage } from "./TeamPage";
import { HerdrPage } from "./HerdrPage";
import { RoomsPage } from "./RoomsPage";
import { TasksPage } from "./TasksPage";
import { DataPage } from "./DataPage";
import { HerdrPicker } from "./HerdrPicker";
import { chime } from "./chime";
import { NotificationBell, Toasts, loadNotes, saveNotes, type Note } from "./Notifications";
import { botOfSession, sessionsOf, useWorkspace, WorkspaceHome, WorkspacesPage, WsBotPage } from "./workspace";

// ghostty-web (WASM) loads only when someone opens the Terminal view
// If this tab's build is gone (rebuilt and pruned), load the current build once rather than show a blank view.
import type { AwakenLine } from "./Awaken";
import { type AwakenBot, useAwakening } from "./awakening";
const AwakenScene = lazy(() =>
  import("./Awaken").then((m) => {
    if (location.hash.includes("rec=1")) (window as unknown as { __awakenWav: typeof m.scoreWav }).__awakenWav = m.scoreWav;
    return { default: m.AwakenScene };
  }),
);
const TerminalView = lazy(() =>
  import("./TerminalView")
    .then((m) => ({ default: m.TerminalView }))
    .catch((err) => {
      if (sessionStorage.getItem("purrbot-reloaded") === location.href) throw err;
      sessionStorage.setItem("purrbot-reloaded", location.href);
      location.reload();
      return new Promise<never>(() => {});
    }),
);

// a title as plain text: no markdown marks, one line (the bell and its cards are not a markdown view)
const plain = (t: string) => t.replace(/```[\s\S]*?```/g, " ").replace(/`([^`]*)`/g, "$1").replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/^[#>\-*\s]+/gm, "").replace(/[*_~]{1,3}([^*_~]+)[*_~]{1,3}/g, "$1").replace(/\s+/g, " ").trim();

// One bot's real awakening inside "Awaken all": runs as soon as it mounts and reports up; draws nothing itself.
type RunState = { log: AwakenLine[]; progress: number; awake: boolean; ask: ReturnType<typeof useAwakening>["ask"] };
function AwakenRunner({ bot, lang, onState }: { bot: AwakenBot; lang: string | null; onState: (s: RunState) => void }) {
  const aw = useAwakening();
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void aw.run(bot, "again", "/", { lang, auto: true });
  }, []);
  useEffect(() => onState({ log: aw.log, progress: aw.progress, awake: aw.awake, ask: aw.ask }), [aw.log, aw.progress, aw.awake, aw.ask]);
  return null;
}

// "Awaken all" (Nat 2026-11-29: "it should all at once, not queue for n bots"): every bot of the workspace wakes
// at the same moment. The language is asked once; each bot decides its own answers (no N question panels); the
// one scene shows all of them: their lines interleaved by name, progress = the average, the burst when all are done.
function AwakenAll({ bots, ws }: { bots: WsBot[]; ws?: string }) {
  const LANGS = ["ไทย", "English", "日本語", "中文"];
  const last = localStorage.getItem("purrbot-awaken-lang");
  const [lang, setLang] = useState<string | null | undefined>(undefined);
  const [st, setSt] = useState<Record<string, RunState>>({});
  const { ids } = useIdentities();
  const list: AwakenBot[] = bots.map((b) => ({ name: b.name, title: b.title, soul: b.soul, folder: b.cwd, workspace: ws, botId: b.id, model: b.model, token: b.token }));
  const runs = Object.values(st);
  const log: AwakenLine[] = list.flatMap((b) => (st[b.folder]?.log ?? []).slice(-12).map((l) => ({ ...l, text: `${b.name.replace(/ Oracle$/i, "")} · ${l.text}` })));
  const progress = list.length ? list.reduce((a, b) => a + (st[b.folder]?.progress ?? 0), 0) / list.length : 0;
  const allAwake = list.length > 0 && runs.length === list.length && runs.every((r) => r.awake);
  const pending = list.find((b) => st[b.folder]?.ask);   // an approval card from one bot; answered one at a time
  const ask =
    lang === undefined
      ? { text: `${list.length} bots are waking up together. Which language?`, choices: last && LANGS.includes(last) ? [last, ...LANGS.filter((l) => l !== last)] : LANGS, onAnswer: (a: string | null) => (a && localStorage.setItem("purrbot-awaken-lang", a), setLang(a)) }
      : pending ? { ...st[pending.folder].ask!, text: `${pending.name}: ${st[pending.folder].ask!.text}` } : undefined;
  return (
    <>
      {lang !== undefined && list.map((b) => <AwakenRunner key={b.folder} bot={b} lang={lang} onState={(s) => setSt((x) => ({ ...x, [b.folder]: s }))} />)}
      <AwakenScene
        name={`${list.length} bots`}
        title={list.map((b) => b.name.replace(/ Oracle$/i, "")).join(" · ")}
        folder={ws ?? "workspace"}
        canFinish={allAwake}
        log={log}
        awake={allAwake}
        progress={undefined /* many bots: the scene is an animation on its own clock (Nat), the runs go on behind it */}
        ask={ask}
        onFinish={() => history.back()}
        onSkip={() => history.back()}
        bodies={list.map((b) => ({ folder: b.folder, icon: ids[botKeyOf(b.folder).key]?.iconUrl }))}
      />
    </>
  );
}

// Replay a bot's awakening (its own face and name). all=1 is AwakenAll: every bot at once, for real.
function AwakenPreview({ route, bots }: { route: Extract<Route, { page: "awaken" }>; bots: WsBot[] }) {
  const list = route.all && bots.length ? bots.map((b) => ({ name: b.name, title: b.title, folder: b.cwd })) : [{ name: route.name, title: route.folder ? undefined : "Preview of the awakening scene", folder: route.folder ?? `${route.name}-oracle` }];
  const [i, setI] = useState(0);
  const cur = list[Math.min(i, list.length - 1)];
  const id = useIdentity(cur.folder);
  const next = () => (i + 1 < list.length ? setI(i + 1) : history.back());
  // a recorder can play a real run back into the preview: window.__awakenFeed = { lines, progress, done, ask }
  type Feed = { lines?: AwakenLine[]; progress?: number; done?: boolean; ask?: string };
  const [feed, setFeed] = useState<Feed | null>(null);
  useEffect(() => {
    const t = setInterval(() => {
      const w = (window as unknown as { __awakenFeed?: Feed }).__awakenFeed;
      if (w) setFeed({ ...w, lines: w.lines ? [...w.lines] : undefined });
    }, 30);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (!route.all || route.at !== undefined) return;
    const t = setTimeout(next, 10000); // roll call: each bot gets its moment, then the next one comes through
    return () => clearTimeout(t);
  }, [i, route.all]);
  return (
    <AwakenScene
      key={`${i}:${cur.folder}`}
      name={/\boracle$/i.test(cur.name) ? cur.name : `${cur.name} Oracle`}
      title={route.all ? `${cur.title ?? ""}${cur.title ? " · " : ""}${i + 1} / ${list.length}` : cur.title}
      folder={cur.folder}
      icon={id?.iconUrl}
      canFinish
      at={route.at}
      log={feed?.lines}
      awake={feed ? Boolean(feed.done) : true}
      progress={feed?.progress}
      ask={feed?.ask ? { text: feed.ask, onAnswer: () => {} } : undefined}
      onFinish={next}
      onSkip={() => history.back()}
    />
  );
}

// the view (Chat / Terminal / herdr) lives in the hash too (?view=), so back and refresh keep it
function viewOf(): View {
  const v = new URLSearchParams(location.hash.split("?")[1] ?? "").get("view");
  return v === "terminal" ? v : "chat";
}
function readRoute(): Route {
  const h = location.hash.slice(1);
  const m = h.match(/^\/s\/([0-9a-f-]{36})/);
  if (m) return { page: "session", id: m[1] };
  if (h.startsWith("/bot/")) return { page: "bot", key: decodeURIComponent(h.slice(5)) };
  if (h.startsWith("/wbot/")) return { page: "wbot", bot: decodeURIComponent(h.slice(6).split("?")[0]) };
  if (h.startsWith("/workspaces")) return { page: "workspaces" };
  if (h.startsWith("/team")) return { page: "team" };
  if (h.startsWith("/herdr")) return { page: "herdr" };
  if (h.startsWith("/rooms")) return { page: "rooms", room: h.split("?")[0].split("/")[2] || undefined };
  if (h.startsWith("/tasks")) return { page: "tasks" };
  if (h.startsWith("/data")) return { page: "data" };
  if (h.startsWith("/settings")) return { page: "settings" };
  if (h.startsWith("/proof")) return { page: "proof" };
  if (h.startsWith("/newbot")) return { page: "newbot" };
  if (h.startsWith("/awaken")) {
    const q = new URLSearchParams(h.split("?")[1] ?? "");
    return { page: "awaken", name: q.get("name") ?? "Purrbot", folder: q.get("f") ?? undefined, all: q.get("all") === "1", at: q.get("t") ? Number(q.get("t")) : undefined };
  }
  if (h.startsWith("/new")) {
    const q = new URLSearchParams(h.split("?")[1] ?? "");
    return { page: "new", cwd: q.get("cwd") ?? "", auth: q.get("auth") ?? undefined, bot: q.get("bot") ?? undefined };
  }
  return { page: "home" };
}

export function App() {
  const [route, setRoute] = useState<Route>(readRoute);
  const { id: wsId, ws, reload: reloadWs } = useWorkspace();
  // ⌘J (Ctrl+J): send one line to a bot's main / all / one worktree (SendBar)
  const [sendBar, setSendBar] = useState(false);
  // ⌘K (Ctrl+K): the command palette (CommandPalette)
  const [palette, setPalette] = useState(false);
  const [paletteNote, setPaletteNote] = useState<string | null>(null);
  const [herdrPick, setHerdrPick] = useState<{ id: string; title: string } | null>(null);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "j") {
        e.preventDefault();
        setSendBar((v) => !v);
      }
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette((v) => !v);
      }
      // ⇧⌘O (Ctrl+Shift+O): New chat, as on claude.ai
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && !e.altKey && e.key.toLowerCase() === "o") {
        e.preventDefault();
        location.hash = "#/new";
      }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);
  const menu = useMenu();
  const [config, setConfig] = useState<Config>({});
  useEffect(() => {
    getConfig().then(setConfig).catch(() => {});
  }, [route]);
  const [view, setView] = useState<View>(viewOf);
  const [sessions, setSessions] = useState<SessionInfo[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  // messages typed while a turn runs wait here and go out, in order, when it ends
  const [queue, setQueue] = useState<{ prompt: string; attachments: { path: string; mediaType: string }[] }[]>([]);
  const [model, setModel] = useState<string | undefined>();
  const [newCwd, setNewCwd] = useState("");
  const [info, setInfo] = useState<Info | null>(null);
  const [dark, setDark] = useState(() => (localStorage.getItem("purrbot-theme") ?? (DARK_BY_DEFAULT ? "dark" : "light")) === "dark");
  // phone (< 768 px): the sidebar is a drawer, closed by default, and closes after a pick (mobile app, Nat 2026-11-29)
  const narrowQ = typeof window !== "undefined" ? window.matchMedia("(max-width: 767px)") : null;
  const [narrow, setNarrow] = useState(() => Boolean(narrowQ?.matches));
  useEffect(() => {
    if (!narrowQ) return;
    const on = () => setNarrow(narrowQ.matches);
    narrowQ.addEventListener("change", on);
    return () => narrowQ.removeEventListener("change", on);
  }, []);
  const [sideOpen, setSideOpen] = useState(() => !narrowQ?.matches);
  useEffect(() => {
    if (!narrow) return;
    const close = () => setSideOpen(false);
    window.addEventListener("hashchange", close);
    return () => window.removeEventListener("hashchange", close);
  }, [narrow]);
  const [inject, setInject] = useState<string | null>(null);
  const [prefs, setPrefs] = useState<Prefs>({ pinnedSessions: [], pinnedFolders: [], auth: {}, model: {}, args: {} });
  const [herdr, setHerdr] = useState<HerdrAgent[]>([]);
  const [authOpts, setAuthOpts] = useState<AuthOptions | null>(null);
  const [models, setModels] = useState<ModelOption[] | null>(null);
  const [writer, setWriter] = useState<Writer>(null);
  const [phase, setPhase] = useState<{ label: string; since: number } | null>(null);
  const [debugOpen, setDebugOpen] = useState(() => location.search.includes("debug") || localStorage.getItem("purrbot-debug") === "1");
  const [claudeDebug, setClaudeDebug] = useState(() => localStorage.getItem("purrbot-claude-debug") === "1");
  useEffect(() => localStorage.setItem("purrbot-debug", debugOpen ? "1" : "0"), [debugOpen]);
  useEffect(() => localStorage.setItem("purrbot-claude-debug", claudeDebug ? "1" : "0"), [claudeDebug]);
  const abort = useRef<AbortController | null>(null);
  const turn = useRef<{ id: string; sessionId: string | null } | null>(null); // the turn this page started, for Stop
  const busyRef = useRef(false);
  const sendRef = useRef<((p: string, a: { path: string; mediaType: string }[]) => void) | null>(null);
  const hadWriter = useRef(false);
  const clearInject = useCallbackStable(() => setInject(null));

  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    localStorage.setItem("purrbot-theme", dark ? "dark" : "light");
  }, [dark]);

  useEffect(() => {
    // a hash change that only moves the view (or another query flag) keeps the same route object: no reload
    const on = () => {
      const r = readRoute();
      setRoute((old) => (JSON.stringify(old) === JSON.stringify(r) ? old : r));
      setView(viewOf());
    };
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

  // which sessions are live in herdr panes (Heeler's Console idea) and which a purrbot turn is writing: every 5 s
  const [working, setWorking] = useState<string[]>([]);
  // sessions waiting for the human (an approval card): their dot becomes "!" and a short chime plays once
  const [waiting, setWaiting] = useState<string[]>([]);
  const heard = useRef(new Set<string>());
  // the bell: every chime and every finished turn leaves a note (Notifications.tsx)
  const [notes, setNotesState] = useState<Note[]>(loadNotes);
  const setNotes = useCallback((n: Note[]) => (setNotesState(n), saveNotes(n)), []);
  const sessionsRef = useRef<SessionInfo[] | null>(null);
  sessionsRef.current = sessions;
  const wasWorking = useRef<Set<string> | null>(null);
  const addNotes = useCallback((ids: string[], kind: Note["kind"]) => {
    if (!ids.length) return;
    const at = Date.now();
    const made = ids.map((sid): Note => {
      const s = sessionsRef.current?.find((x) => x.sessionId === sid);
      const w = waitInfo.current.find((x) => x.session === sid);
      const cwd = s?.cwd ?? w?.cwd ?? "";
      // a session too new for the list: its bot's name (and the tool it asks for), never a bare id
      const title = s ? titleOf(s) : cwd ? `${botName(botKeyOf(cwd).key)}${w?.tool ? ` · ${w.tool}` : ""}` : sid.slice(0, 8);
      return { id: `${kind}:${sid}:${at}`, kind, sessionId: sid, title, cwd, at, read: false };
    });
    // a session too new for the page's list: ask the server for its folder and title, then rename the note
    for (const n of made)
      if (!sessionsRef.current?.some((x) => x.sessionId === n.sessionId))
        fetch(`/api/sessions/${n.sessionId}/meta`)
          .then((r) => (r.ok ? (r.json() as Promise<{ cwd: string; title: string }>) : null))
          .then((m) => {
            if (!m) return;
            const fix = (x: Note) => (x.id === n.id ? { ...x, cwd: x.cwd || m.cwd, title: m.title ? `${botName(botKeyOf(m.cwd).key)} · ${plain(m.title).slice(0, 70)}` : x.title } : x);
            setNotesState((prev) => {
              const next = prev.map(fix);
              saveNotes(next);
              return next;
            });
            setToasts((t) => t.map(fix));
          })
          .catch(() => {});
    setNotesState((prev) => {
      const next = [...made, ...prev].slice(0, 50);
      saveNotes(next);
      return next;
    });
    setToasts((t) => [...made, ...t].slice(0, 3));
    for (const n of made) setTimeout(() => setToasts((t) => t.filter((x) => x.id !== n.id)), 8000);
  }, []);
  const [toasts, setToasts] = useState<Note[]>([]);
  const waitInfo = useRef<{ session: string | null; cwd?: string; tool: string }[]>([]);
  useEffect(() => {
    const tick = () => (
      getHerdr().then(setHerdr).catch(() => {}),
      getWorking()
        .then((w) => {
          // a session that was being written and is not any more: its turn ended
          if (wasWorking.current) addNotes([...wasWorking.current].filter((x) => !w.includes(x)), "done");
          wasWorking.current = new Set(w);
          setWorking(w);
        })
        .catch(() => {}),
      getWaitingInfo()
        .then((info) => ((waitInfo.current = info), [...new Set(info.map((x) => x.session).filter((x): x is string => Boolean(x)))]))
        .then((w) => {
          const fresh = w.filter((x) => !heard.current.has(x));
          heard.current = new Set(w);
          if (fresh.length) (chime(), addNotes(fresh, "waiting"));
          setWaiting(w);
        })
        .catch(() => {})
    );
    tick();
    const t = setInterval(tick, 5000);
    return () => clearInterval(t);
  }, []);

  const savePrefs = useCallback((next: Prefs) => {
    setPrefs(next);
    putPrefs(next).catch(() => {});
  }, []);
  // one-click archive from a sidebar row (ui.tsx ArchiveButton)
  useEffect(() => {
    const on = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      if (!id || !prefs) return;
      const arch = new Set(prefs.archivedSessions ?? []);
      if (!arch.has(id)) savePrefs({ ...prefs, archivedSessions: [...arch, id] });
    };
    window.addEventListener("purrbot:archive", on);
    return () => window.removeEventListener("purrbot:archive", on);
  }, [prefs, savePrefs]);
  const togglePin = useCallback(
    (kind: "pinnedSessions" | "pinnedFolders", value: string) => {
      const list = prefs[kind];
      savePrefs({ ...prefs, [kind]: list.includes(value) ? list.filter((x) => x !== value) : [value, ...list] });
    },
    [prefs, savePrefs],
  );

  const current = route.page === "session" ? sessions?.find((s) => s.sessionId === route.id) : undefined;
  // the workspace this page belongs to: on a team workspace only its tagged sessions exist, and a turn carries its bot
  const hidden = new Set(prefs.hiddenSessions ?? []);
  const visible = sessions ? sessions.filter((s) => !hidden.has(s.sessionId)) : null;
  const wsSessions = sessionsOf(visible, wsId);
  const wsBot = ws
    ? route.page === "new" && route.bot
      ? ws.bots.find((b) => b.id === route.bot)
      : route.page === "wbot"
        ? ws.bots.find((b) => b.id === route.bot)
        : botOfSession(current, ws)
    : undefined;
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
        const ended = !w && hadWriter.current; // the other writer just finished: one last load shows its final answer
        hadWriter.current = Boolean(w);
        if ((w || ended) && view === "chat" && !busy) {
          const msgs = await loadSession(sessionId);
          // a chat turn running here but started elsewhere may be waiting for an approval: show its cards too
          const pend = w?.by === "chat" ? await getApprovals(sessionId).catch(() => []) : [];
          if (!stop) {
            setItems([...fromHistory(msgs), ...pend.map((p) => ({ kind: "approval" as const, id: p.id, tool: p.tool, input: p.input, state: "waiting" as const }))]);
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
  const forkHere = (id: string) =>
    forkSessionApi(id)
      .then((r) => (refreshList(), (location.hash = `#/s/${r.sessionId}`)))
      .catch((e) => alert((e as Error).message));
  useEffect(() => {
    if (busy || !queue.length) return;
    const [next, ...rest] = queue;
    setQueue(rest);
    sendRef.current?.(next.prompt, next.attachments);
  }, [busy, queue]);
  // a chat turn still running on this session that this page is not streaming (started before a page change,
  // or in another tab): its JSONL is mirrored every 2.5 s and the status says it is still answering
  const remoteTurn = Boolean(sessionId && writer?.by === "chat" && !busy);
  const remoteSince = useRef(Date.now());
  useEffect(() => {
    if (remoteTurn) remoteSince.current = Date.now();
  }, [remoteTurn]);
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
    (route.page === "new" ? route.auth : undefined) ?? // Team charter: the member's own token
    // an existing session of a charter member keeps the member's token (claude_token): after "Close pane · chat here"
    // the claude -p turns go on the same key the pane used (Viral team on t2, 2026-11-29)
    (wsBot?.token ? `token:${wsBot.token}` : undefined) ??
    config.defaultAuth ??
    (authOpts?.folder.status === "allowed" && authOpts.folder.hasClaudeAuth ? "folder" : "server");
  const setAuth = (a: string) => savePrefs({ ...prefs, auth: { ...prefs.auth, [cwd]: a } });

  // model and Claude Code arguments, remembered per bot (Heeler: kind + Arguments field)
  const botKey = cwd ? botKeyOf(cwd).key : "";
  // omp turns pick omp models (provider/id), kept apart from the Claude choice under "omp:<bot>"
  const ompEngine = current?.engine === "omp" || (cwd ? (prefs.engine?.[cwd] ?? config.engine) === "omp" : false);
  const modelKey = ompEngine ? `omp:${botKey}` : botKey;
  const modelChoice = prefs.model[modelKey] ?? (ompEngine ? "" : (wsBot?.model ?? config.defaultModel ?? "")); // chosen here > the bot's own > Settings default
  const args = prefs.args[botKey] ?? config.defaultArgs ?? "";
  // permissions, remembered per folder on the server (prefs.perm), so turns started by ⌘J, sync or another bot
  // use the same choice; an older choice kept only in this browser still counts until it is saved there
  const [permTick, setPermTick] = useState(0);
  const permission = ((cwd && (prefs.perm?.[cwd] || localStorage.getItem(`purrbot-perm:${cwd}`))) || config.defaultPermission || "default") as Permission;
  // a choice made before it was kept on the server: copy it up once, so hub turns see it too
  useEffect(() => {
    const local = cwd ? localStorage.getItem(`purrbot-perm:${cwd}`) : null;
    if (cwd && local && !prefs.perm?.[cwd] && prefs.pinnedSessions) savePrefs({ ...prefs, perm: { ...(prefs.perm ?? {}), [cwd]: local } });
  }, [cwd, prefs.perm?.[cwd ?? ""]]);
  // engine per folder (prefs.engine): "" = Settings' engine. An omp session is fixed to omp.
  const engineChoice = cwd ? (prefs.engine?.[cwd] ?? "") : "";
  const setEngine = (e: string) => {
    if (!cwd) return;
    const next = { ...(prefs.engine ?? {}) };
    if (e) next[cwd] = e;
    else delete next[cwd];
    savePrefs({ ...prefs, engine: next });
  };
  const setPermission = (p: Permission) => {
    if (!cwd) return;
    localStorage.setItem(`purrbot-perm:${cwd}`, p);
    savePrefs({ ...prefs, perm: { ...(prefs.perm ?? {}), [cwd]: p } });
    setPermTick(permTick + 1);
  };

  const setModelChoice = (m: string) => savePrefs({ ...prefs, model: { ...prefs.model, [modelKey]: m } });
  const setArgs = (a: string) => savePrefs({ ...prefs, args: { ...prefs.args, [botKey]: a } });
  useEffect(() => {
    if (!cwd) return setModels(null);
    let stop = false;
    (ompEngine ? getOmpModels() : getModels(cwd, auth))
      .then((m) => !stop && setModels(m))
      .catch(() => !stop && setModels(null));
    return () => {
      stop = true;
    };
  }, [cwd, auth, ompEngine]);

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
    setView(route.page === "session" || route.page === "new" ? viewOf() : "chat");
  }, [route, loadHistory]);

  // coming back from the terminal: the TUI may have added turns
  useEffect(() => {
    refreshInfo();
    if (view === "chat" && sessionId) loadHistory(sessionId);
  }, [view]); // eslint-disable-line react-hooks/exhaustive-deps

  const send = useCallback(
    async (prompt: string, attachments: { path: string; mediaType: string }[] = []) => {
      if (view === "terminal") return setInject(prompt);
      if (busyRef.current) return setQueue((q) => [...q, { prompt, attachments }]);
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
      turn.current = { id: crypto.randomUUID(), sessionId };
      setBusy(true);
      busyRef.current = true;
      setItems((it) => [
        ...it,
        ...attachments
          .filter((a) => a.mediaType.startsWith("image/"))
          .map((a, i) => ({ kind: "meta" as const, id: `a${Date.now()}${i}`, text: `Attached image ${a.path.split("/").pop()}` })),
        { kind: "user", id: `u${Date.now()}`, text: prompt },
      ]);
      let live = "";
      let thinking = "";
      setPhase({ label: "Starting Claude Code", since: Date.now() });
      const onEvent = (e: TurnEvent) => {
        if (e.type === "init") {
          setModel(e.model);
          if (turn.current) turn.current.sessionId = e.sessionId;
          if (route.page === "new") history.replaceState(null, "", `#/s/${e.sessionId}`);
        } else if (e.type === "approval") {
          setPhase({ label: `Waiting for you: ${e.tool}`, since: Date.now() });
          setItems((it) => [...it, { kind: "approval", id: e.id, tool: e.tool, input: e.input, state: "waiting" }]);
        } else if (e.type === "approval_done") {
          setItems((it) => it.map((x) => (x.kind === "approval" && x.id === e.id ? { ...x, state: e.allow ? "allowed" : "denied" } : x)));
        } else if (e.type === "recall") {
          setItems((it) => [...it, { kind: "recall", id: `recall${Date.now()}`, ms: e.ms, hits: e.hits }]);
        } else if (e.type === "phase") {
          setPhase({ label: e.phase === "thinking" ? "Thinking" : e.phase === "writing" ? "Writing" : `Running ${e.tool ?? "a tool"}`, since: Date.now() });
        } else if (e.type === "thinking_delta") {
          thinking += e.text;
          setItems((it) => {
            const last = it[it.length - 1];
            if (last?.kind === "thinking" && last.live) return [...it.slice(0, -1), { ...last, text: thinking }];
            return [...it, { kind: "thinking", id: `think${Date.now()}`, text: thinking, live: true }];
          });
        } else if (e.type === "delta") {
          live += e.text;
          setItems((it) => {
            const last = it[it.length - 1];
            if (last?.kind === "assistant" && last.live) return [...it.slice(0, -1), { ...last, text: live }];
            return [...it, { kind: "assistant", id: `live${Date.now()}`, text: live, live: true }];
          });
        } else if (e.type === "assistant" || e.type === "user") {
          live = "";
          if (e.type === "assistant" && e.blocks.some((b) => b.type === "thinking")) thinking = "";
          // the finished message replaces the live previews of the same text and thinking
          setItems((it) =>
            addBlocks(
              it.filter((x) => !(x.kind === "assistant" && x.live) && !(x.kind === "thinking" && x.live && e.blocks.some((b) => b.type === "thinking"))),
              e.type,
              e.blocks,
            ),
          );
          if (e.type === "user") setPhase({ label: "Reading the result", since: Date.now() });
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
        await runTurn(
          { prompt, cwd, sessionId, auth, model: modelChoice || undefined, args, debug: claudeDebug, attachments, workspace: wsBot ? wsId : undefined, bot: wsBot?.id, turnId: turn.current.id, permissionMode: permission },
          onEvent,
          ctrl.signal,
        );
      } catch (err) {
        if ((err as Error).name !== "AbortError")
          setItems((it) => [...it, { kind: "meta", id: `e${Date.now()}`, text: (err as Error).message, tone: "error" }]);
        else setItems((it) => [...it, { kind: "meta", id: `s${Date.now()}`, text: "Stopped" }]);
      } finally {
        setPhase(null);
        setBusy(false);
        busyRef.current = false;
        abort.current = null;
        refreshList();
      }
    },
    [view, route, cwd, sessionId, auth, modelChoice, args, refreshList, liveWriter, claudeDebug],
  );
  sendRef.current = send;


  // what a right-click offers on a session or a workspace bot
  const actions = {
    forSession: (s: SessionInfo): MenuItem[] => {
      const pinned = prefs.pinnedSessions.includes(s.sessionId);
      const inHerdr = herdr.find((a) => a.sessionId === s.sessionId);
      return [
        ...(inHerdr
          ? [
              {
                label: inHerdr.status === "working" ? "In herdr, still working" : "Move here from herdr",
                icon: <SquareTerminal size={14} />,
                hint: `${inHerdr.hsession ?? ""} ${inHerdr.pane}`.trim(),
                onSelect: () =>
                  inHerdr.status !== "working" &&
                  moveFromHerdr([s.sessionId]).then((r) => {
                    getHerdr().then(setHerdr).catch(() => {});
                    if (r.moved.length) {
                      refreshList();
                      location.hash = `#/s/${s.sessionId}`;
                    }
                    else alert(r.skipped.map((x) => x.reason).join("\n"));
                  }),
              } as MenuItem,
              "sep" as const,
            ]
          : []),
        { label: "Open", icon: <Play size={14} />, onSelect: () => (location.hash = `#/s/${s.sessionId}`) },
        { label: "Open in Terminal", icon: <SquareTerminal size={14} />, onSelect: () => (location.hash = `#/s/${s.sessionId}?view=terminal`) },
        ...(inHerdr
          ? [
              {
                label: "Open in herdr",
                icon: <SquareTerminal size={14} />,
                hint: `WezTerm · ${inHerdr.hsession ?? ""} ${inHerdr.pane}`.trim(),
                onSelect: () => openInHerdr(s.sessionId).catch((e) => alert((e as Error).message)),
              } as MenuItem,
            ]
          : []),
        ...(!inHerdr
          ? [
              {
                label: "Summon into herdr",
                icon: <Sparkles size={14} />,
                hint: "same session · stays open · WezTerm",
                onSelect: () => summonToHerdr(s.sessionId).catch((e) => alert((e as Error).message)),
              } as MenuItem,
            ]
          : []),
        {
          label: "Fork → run in herdr",
          icon: <GitFork size={14} />,
          hint: "new id · long run · WezTerm",
          onSelect: () => setHerdrPick({ id: s.sessionId, title: titleOf(s) }),
        } as MenuItem,
        {
          label: "Fork session",
          icon: <GitFork size={14} />,
          hint: "copy, new id",
          onSelect: () =>
            confirm(`Fork "${titleOf(s)}" into a new session? This one stays as it is.`) &&
            forkSessionApi(s.sessionId)
              .then((r) => (refreshList(), (location.hash = `#/s/${r.sessionId}`)))
              .catch((e) => alert((e as Error).message)),
        },
        "sep",
        { label: "Copy resume command", icon: <CopyIcon size={14} />, onSelect: () => copyText(resumeCommand(s.cwd, s.sessionId)) },
        { label: "Copy session ID", icon: <CopyIcon size={14} />, hint: s.sessionId.slice(0, 8), onSelect: () => copyText(s.sessionId) },
        "sep",
        ...(!s.tag && /-oracle(\/|$)/.test(s.cwd ?? "")
          ? [
              {
                label: "Add to team",
                icon: <StarIcon size={14} />,
                onSelect: () =>
                  fileSession(s.sessionId)
                    .then((r) => (alert(`Filed under ${r.name} in ${r.workspace}. Same session: it continues there.`), refreshList()))
                    .catch((e) => alert((e as Error).message)),
              } as MenuItem,
            ]
          : []),
        ...(() => {
          const b = ws ? botOfSession(s, ws) : undefined;
          if (!b || !ws) return [];
          const isMain = b.mainSession === s.sessionId;
          return [
            {
              label: isMain ? `Main of ${b.name} (unset)` : `Make main of ${b.name}`,
              icon: <Crown size={14} />,
              hint: isMain ? "back to automatic" : "⌘J and sync talk to it",
              onSelect: () => setMainSession(ws.id, b.id, isMain ? null : s.sessionId).then(() => reloadWs()).catch((e) => alert((e as Error).message)),
            } as MenuItem,
          ];
        })(),
        { label: pinned ? "Unpin" : "Pin", icon: <StarIcon size={14} />, onSelect: () => togglePin("pinnedSessions", s.sessionId) },
        ...(() => {
          const arch = new Set(prefs.archivedSessions ?? []);
          const isArch = arch.has(s.sessionId);
          // the other sessions of the same checkout and bot: one worktree, one session, unless it really needs more
          const others = (sessions ?? []).filter((x) => x.sessionId !== s.sessionId && x.cwd === s.cwd && x.tag === s.tag && !arch.has(x.sessionId));
          return [
            {
              label: isArch ? "Unarchive" : "Archive",
              icon: <ArchiveIcon size={14} />,
              hint: isArch ? undefined : "hidden until the eye shows it",
              onSelect: () =>
                savePrefs({ ...prefs, archivedSessions: isArch ? [...arch].filter((x) => x !== s.sessionId) : [...arch, s.sessionId] }),
            } as MenuItem,
            ...(others.length
              ? [
                  {
                    label: `Archive the other ${others.length} here`,
                    icon: <ArchiveIcon size={14} />,
                    hint: "keep only this one in the checkout",
                    onSelect: () => savePrefs({ ...prefs, archivedSessions: [...arch, ...others.map((x) => x.sessionId)] }),
                  } as MenuItem,
                ]
              : []),
          ];
        })(),
        {
          label: "Rename…",
          icon: <Pencil size={14} />,
          onSelect: async () => {
            const t = await menu.ask("Rename session", titleOf(s));
            if (!t) return;
            const r = await fetch(`/api/sessions/${s.sessionId}/rename`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title: t }) });
            if (!r.ok) alert((await r.json()).error ?? "rename failed");
            refreshList();
          },
        },
        {
          label: "Hide from purrbot",
          icon: <EyeOff size={14} />,
          danger: true,
          onSelect: () => savePrefs({ ...prefs, hiddenSessions: [...(prefs.hiddenSessions ?? []), s.sessionId] }),
        },
      ];
    },
    forBot: (b: WsBot): MenuItem[] => [
      { label: "Open", icon: <Play size={14} />, onSelect: () => (location.hash = `#/wbot/${b.id}`) },
      {
        label: "New session",
        icon: <SquareTerminal size={14} />,
        onSelect: () => (location.hash = `#/new?cwd=${encodeURIComponent(b.cwd)}&bot=${b.id}${b.token ? `&auth=${encodeURIComponent(`token:${b.token}`)}` : ""}`),
      },
      { label: "Bot settings", icon: <Gear size={14} />, onSelect: () => (location.hash = `#/wbot/${b.id}?settings=1`) },
      { label: "Watch its awakening", icon: <Sparkles size={14} />, onSelect: () => (location.hash = `#/awaken?name=${encodeURIComponent(b.name)}&f=${encodeURIComponent(b.cwd)}`) },
      "sep",
      { label: "Copy folder path", icon: <FolderOpen size={14} />, onSelect: () => copyText(b.cwd) },
    ],
  };

  // the newer looks share SiteSidebar; the Claude look also drops the top bar on content pages (Paper designs, Nat 2026-12-06)
  const siteLook = NEW_FRAME;
  const bare = LOOK === "claude" && route.page !== "session" && route.page !== "new" && route.page !== "awaken";
  // c: pages whose own content has no big heading get one (the rest carry page-title themselves)
  const pageTitle = bare ? ({ rooms: "Rooms", tasks: "Tasks" } as Record<string, string>)[route.page] : undefined;
  const barTitle = LOOK === "purple" ? "text-[19px] leading-6 font-semibold" : "text-[15px] font-semibold";

  return (
    <ActionsProvider value={actions}>
    <IdentityProvider sessions={sessions} extra={(ws?.bots ?? []).map((b) => ({ key: botKeyOf(b.cwd).key, folder: b.cwd }))}>
    {/* the whole app has a max width, centred: on a wide screen it does not stretch edge to edge (Nat 2026-11-29) */}
    <div className="mx-auto flex h-full max-w-[1360px] bg-bg min-[1361px]:border-x min-[1361px]:border-line">
      {sideOpen && narrow && <button type="button" aria-label="Close menu" onClick={() => setSideOpen(false)} className="fixed inset-0 z-40 bg-black/40" />}
      {sideOpen && (
        <div className={narrow ? "fixed inset-y-0 left-0 z-50 flex w-[86vw] max-w-[320px] shadow-2xl [&>aside]:w-full" : "contents"}>
        {siteLook ? (
          <SiteSidebar
            sessions={wsSessions}
            error={listError}
            activeId={sessionId}
            prefs={prefs}
            herdr={herdr}
            working={working}
            waiting={waiting}
            machine={info?.machine ?? null}
            notes={notes}
            onNotes={setNotes}
            debugOpen={debugOpen}
            onSearch={() => setPalette(true)}
            onDebug={() => setDebugOpen(!debugOpen)}
            onHide={() => setSideOpen(false)}
          />
        ) : (
          <Sidebar
            sessions={wsSessions}
            wsActiveBot={wsBot?.id ?? null}
            error={listError}
            activeId={sessionId}
            onRefresh={refreshList}
            gateway={info?.gateway ?? null}
            prefs={prefs}
            herdr={herdr}
            working={working}
            waiting={waiting}
            onPin={togglePin}
          />
        )}
        </div>
      )}
      <main className={`flex min-w-0 flex-1 flex-col ${bare ? "relative" : ""}`}>
        {/* c, Claude look: content pages have no top bar (their heading is in the page), so the sidebar button floats */}
        {bare && !sideOpen && (
          <div className="absolute top-2.5 left-3 z-20">
            <IconButton label="Show sidebar" onClick={() => setSideOpen(true)}>
              <PanelLeft size={18} />
            </IconButton>
          </div>
        )}
        {bare && pageTitle && (
          <div className="shrink-0 px-8 pt-10">
            <h1 className="page-title mx-auto max-w-[1100px] text-[30px] leading-[1.15]">{pageTitle}</h1>
          </div>
        )}
        {!bare && (
        <header className={`@container flex shrink-0 items-center ${LOOK === "purple" ? "h-[72px] pr-[22px] pl-[26px]" : LOOK === "claude" ? "h-[52px] px-4" : "h-[60px] border-b border-line px-4"}`}>
          {/* the content is capped and centred: on a wide screen the title and the tabs stay near the chat column.
              Purple (its Paper design): no rule under the bar, the sidebar button always here, then the title */}
          {LOOK === "purple" ? (
            <button type="button" onClick={() => setSideOpen(!sideOpen)} aria-label={sideOpen ? "Hide sidebar" : "Show sidebar"} title={sideOpen ? "Hide sidebar" : "Show sidebar"} className="-m-1.5 grid size-8 shrink-0 place-items-center rounded-lg text-soft hover:bg-select hover:text-ink">
              <PanelLeft size={20} strokeWidth={1.8} />
            </button>
          ) : !(siteLook && sideOpen) && (
            <IconButton label={sideOpen ? "Hide sidebar" : "Show sidebar"} onClick={() => setSideOpen(!sideOpen)}>
              <PanelLeft size={18} />
            </IconButton>
          )}
          <div className={`flex w-full min-w-0 items-center gap-3 ${LOOK === "purple" ? "pl-[22px]" : "mx-auto max-w-[1100px] pl-3"}`}>
          {route.page === "newbot" ? (
            <h1 className={barTitle}>New bot</h1>
          ) : route.page === "settings" ? (
            <h1 className={barTitle}>Settings</h1>
          ) : route.page === "proof" ? (
            <h1 className={barTitle}>Proof</h1>
          ) : route.page === "workspaces" ? (
            <h1 className={barTitle}>Workspaces</h1>
          ) : route.page === "team" ? (
            <h1 className={barTitle}>Team</h1>
          ) : route.page === "herdr" ? (
            <h1 className={barTitle}>herdr</h1>
          ) : route.page === "rooms" ? (
            <h1 className={barTitle}>Rooms</h1>
          ) : route.page === "tasks" ? (
            <h1 className={barTitle}>Tasks</h1>
          ) : route.page === "data" ? (
            <h1 className={barTitle}>Your data</h1>
          ) : route.page === "wbot" && wsBot ? (
            <div className="flex min-w-0 items-center gap-3">
              <BotAvatar of={wsBot.cwd} size={30} />
              <div className="min-w-0">
                <h1 className="truncate text-[15px] leading-tight font-semibold">{wsBot.name}</h1>
                <p className="truncate text-[12px] text-faint">{ws?.name}</p>
              </div>
            </div>
          ) : route.page === "home" ? (
            <h1 className={barTitle}>{ws ? ws.name : "Bots"}</h1>
          ) : route.page === "bot" ? (
            <div className="flex min-w-0 items-center gap-3">
              <Crumb href="#/" label="Bots" />
              <BotAvatar of={route.key} size={30} />
              <div className="min-w-0">
                <h1 className="truncate text-[15px] leading-tight font-semibold">{botName(route.key)}</h1>
                <p className="truncate text-[12px] text-faint">{route.key.startsWith("oracle:") ? "Oracle" : shortPath(route.key)}</p>
              </div>
            </div>
          ) : LOOK === "claude" && route.page === "new" ? null : (
            <>
            {LOOK !== "claude" && (
            <Crumb
              href={current?.cwd ? `#/bot/${encodeURIComponent(botKeyOf(current.cwd).key)}` : "#/"}
              label={current?.cwd ? botKeyOf(current.cwd).name : "Bots"}
            />
            )}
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
            {(route.page === "session" || route.page === "new") && <ViewSwitch view={view} onChange={(v) => setHashParam("view", v === "chat" ? null : v)} canTerminal={Boolean(sessionId || cwd) && !busy && writer?.by !== "chat"} />}
            {(!siteLook || LOOK === "purple") && <NotificationBell notes={notes} waiting={waiting} onChange={setNotes} />}
            {LOOK === "purple" && (
              <>
                <button type="button" onClick={() => setDark(!dark)} title={dark ? "Light theme" : "Dark theme"} className="flex shrink-0 items-center gap-2 rounded-full bg-[#e7e1fa] px-[15px] py-[9px] text-[14px] leading-[18px] font-semibold hover:bg-[#ddd5f8] dark:bg-select dark:hover:bg-raise">
                  <span className="size-[11px] shrink-0 rounded-full bg-ginger" /> Theme
                </button>
                <button
                  type="button"
                  aria-pressed={debugOpen}
                  aria-label="Debug: what happens behind the page"
                  title="Debug: what happens behind the page"
                  onClick={() => setDebugOpen(!debugOpen)}
                  className={`-mr-1.5 grid size-8 shrink-0 place-items-center rounded-lg hover:bg-select ${debugOpen ? "bg-select text-ginger" : "text-soft hover:text-ink"}`}
                >
                  <InfoIcon size={20} strokeWidth={1.8} />
                </button>
              </>
            )}
            {!siteLook && (
            <button
              type="button"
              aria-pressed={debugOpen}
              title="Debug: what happens behind the page"
              onClick={() => setDebugOpen(!debugOpen)}
              className={`grid size-9 place-items-center rounded-lg hover:bg-side ${debugOpen ? "bg-ginger-wash text-ginger" : "text-soft hover:text-ink"}`}
            >
              <Bug size={17} />
            </button>
            )}
            {LOOK !== "claude" && LOOK !== "purple" && (
            <IconButton label={dark ? "Light theme" : "Dark theme"} onClick={() => setDark(!dark)}>
              {dark ? <Sun size={17} /> : <Moon size={17} />}
            </IconButton>
            )}
          </div>
          </div>
        </header>
        )}
        <Toasts
          toasts={toasts}
          onClose={(id) => setToasts((t) => t.filter((x) => x.id !== id))}
          onOpen={(n) => (setToasts((t) => t.filter((x) => x.id !== n.id)), setNotes(notes.map((x) => (x.id === n.id ? { ...x, read: true } : x))), (location.hash = `#/s/${n.sessionId}`))}
        />

        {route.page === "awaken" ? (
          <Suspense fallback={<div className="fixed inset-0 z-[100] bg-[#05040a]" />}>
            {route.all && (ws?.bots ?? []).length ? <AwakenAll bots={ws!.bots} ws={wsId && wsId !== "local" ? wsId : undefined} /> : <AwakenPreview route={route} bots={ws?.bots ?? []} />}
          </Suspense>
        ) : route.page === "newbot" ? (
          <NewBotPage />
        ) : route.page === "settings" ? (
          <SettingsPage dark={dark} setDark={setDark} />
        ) : route.page === "proof" ? (
          <ProofPage />
        ) : route.page === "workspaces" ? (
          <WorkspacesPage />
        ) : route.page === "team" ? (
          <TeamPage />
        ) : route.page === "herdr" ? (
          <HerdrPage />
        ) : route.page === "rooms" ? (
          <RoomsPage roomId={route.room} />
        ) : route.page === "tasks" ? (
          <TasksPage />
        ) : route.page === "data" ? (
          <DataPage />
        ) : route.page === "wbot" ? (
          wsBot ? (
            <WsBotPage bot={wsBot} sessions={wsSessions} prefs={prefs} herdr={herdr} onPin={togglePin} />
          ) : (
            <div className="grid flex-1 place-items-center text-soft">This bot is not in the current workspace.</div>
          )
        ) : route.page === "home" ? (
          ws ? (
            <WorkspaceHome sessions={wsSessions} />
          ) : (
            <Home sessions={visible} error={listError} prefs={prefs} herdr={herdr} onPin={togglePin} />
          )
        ) : route.page === "bot" ? (
          <BotPage botKey={route.key} sessions={visible} prefs={prefs} herdr={herdr} onPin={togglePin} />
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
              workspace={wsBot ? wsId : undefined}
              bot={wsBot?.id}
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
              <Transcript items={items} busy={busy || remoteTurn} phase={remoteTurn ? { label: "Still answering (it kept going while you were away)", since: remoteSince.current } : phase} />
            ) : (
              <Empty route={route} />
            )}
            {sessionId && (remoteTurn || liveWriter) && (
              // a small floating pill, centred over the composer: why it is locked, and the way out
              <div className="mb-2.5 flex justify-center px-6">
                <div className="flex items-center gap-2 rounded-full border border-line bg-bg py-1 pr-1 pl-3.5 text-[12.5px] text-soft shadow-[0_6px_20px_-10px_rgb(0_0_0/0.25)]">
                  <Lock size={12} className="shrink-0 text-faint" />
                  <span className="truncate">
                    {remoteTurn ? "A turn is still writing this session" : `${liveWriter?.by === "herdr" ? `herdr pane ${liveWriter.pane}` : "The Terminal view"} is writing this session`}
                  </span>
                  {liveWriter?.by === "herdr" && (
                    <button
                      type="button"
                      onClick={() => openInHerdr(sessionId).catch((e) => alert((e as Error).message))}
                      title="Focus that herdr pane and bring its WezTerm window to the front"
                      className="flex shrink-0 items-center gap-1.5 rounded-full border border-line px-3 py-1 text-[12.5px] text-soft hover:text-ink"
                    >
                      <SquareTerminal size={13} /> Focus
                    </button>
                  )}
                  {liveWriter?.by === "herdr" && (
                    <ConfirmButton
                      onConfirm={() =>
                        fetch(`/api/sessions/${sessionId}/release`, { method: "POST" })
                          .then((r) => r.json())
                          .then((d: { error?: string }) => (d.error ? alert(d.error) : setTimeout(() => location.reload(), 800)))
                      }
                      confirm="Close the pane? click again"
                      title="Close the herdr pane (the transcript stays); from then on each message here is one claude -p turn that resumes this session"
                      className="flex shrink-0 items-center gap-1.5 rounded-full border border-line px-3 py-1 text-[12.5px] text-soft hover:text-ink"
                      armedClassName="flex shrink-0 items-center gap-1.5 rounded-full bg-ink px-3 py-1 text-[12.5px] font-semibold text-bg"
                    >
                      Close pane · chat here
                    </ConfirmButton>
                  )}
                  <ConfirmButton
                    onConfirm={() => forkHere(sessionId)}
                    confirm="Fork → new session? click again"
                    title="Copy this conversation into a new session that continues here"
                    className="flex shrink-0 items-center gap-1.5 rounded-full bg-ginger-fill px-3 py-1 text-[12.5px] font-semibold text-ginger-ink hover:bg-ginger-hover"
                    armedClassName="flex shrink-0 items-center gap-1.5 rounded-full bg-ink px-3 py-1 text-[12.5px] font-semibold text-bg"
                  >
                    <GitFork size={13} /> Fork
                  </ConfirmButton>
                </div>
              </div>
            )}
            <Composer
              status={sessionId ? <SessionStatus id={sessionId} /> : undefined}
              folder={cwd}
              folderEditable={route.page === "new"}
              onFolder={setNewCwd}
              model={model}
              busy={busy}
              footer={
                sessionId ? (
                  <>
                  <ConfirmButton
                    onConfirm={() => forkHere(sessionId)}
                    confirm="Fork → new session? click again"
                    title="Fork: copy this conversation into a new session that continues here (works even when this one is locked elsewhere)"
                    className="flex shrink-0 items-center gap-1 rounded-md border border-line px-1.5 py-0.5 text-[11.5px] text-soft hover:border-ink/30 hover:text-ink"
                    armedClassName="flex shrink-0 items-center gap-1 rounded-md bg-ginger-fill px-1.5 py-0.5 text-[11.5px] font-semibold text-ginger-ink"
                  >
                    <GitFork size={12} /> Fork
                  </ConfirmButton>
                  {!live && (
                    <ConfirmButton
                      onConfirm={() => void summonToHerdr(sessionId).catch((e) => alert((e as Error).message))}
                      title="Summon: this same session moves into a herdr pane and stays open (long runs, Discord, a main). Chat here keeps working: it types into that pane."
                      confirm="Summon?"
                      className="flex shrink-0 items-center gap-1 rounded-md border border-line px-1.5 py-0.5 text-[11.5px] text-soft hover:border-ink/30 hover:text-ink"
                      armedClassName="flex shrink-0 items-center gap-1 rounded-md bg-ginger-fill px-1.5 py-0.5 text-[11.5px] font-semibold text-ginger-ink"
                    >
                      <Sparkles size={12} /> Summon
                    </ConfirmButton>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      live
                        ? openInHerdr(sessionId).catch((e) => alert((e as Error).message))
                        : setHerdrPick({ id: sessionId, title: current ? titleOf(current) : sessionId.slice(0, 8) })
                    }
                    title={live ? `Focus this session's herdr pane (${live.hsession} › ${live.pane}) and bring its WezTerm window to the front` : "Fork this session into a new herdr workspace (long run, stays open); this one stays here"}
                    className="flex shrink-0 items-center gap-1 rounded-md border border-line px-1.5 py-0.5 text-[11.5px] text-soft hover:border-ink/30 hover:text-ink"
                  >
                    <SquareTerminal size={12} /> {live ? "Focus in herdr" : "Run in herdr"}
                  </button>
                  </>
                ) : undefined
              }
              disabledReason={remoteTurn ? "Still answering: new messages appear here as they land. Send again when it is done." : undefined}
              placeholder={
                liveWriter
                  ? `Runs in ${liveWriter.by === "herdr" ? `herdr pane ${liveWriter.pane}` : "the Terminal view"}: your message is typed there`
                  : route.page === "new"
                    ? "Start a new session"
                    : "Reply to this session"
              }
              auth={auth}
              // a pane or the Terminal view holds the session: the message is typed there, so credentials / engine / model
              // pickers would not apply; the status line under the composer shows what really runs it
              authOptions={liveWriter ? undefined : authOpts}
              onAuth={liveWriter ? undefined : setAuth}
              models={models}
              modelChoice={modelChoice}
              onModel={liveWriter ? undefined : setModelChoice}
              args={args}
              onArgs={setArgs}
              onSend={send}
              queued={queue.map((q) => q.prompt)}
              onUnqueue={(i) => setQueue((q) => q.filter((_, j) => j !== i))}
              permission={permission}
              onPermission={setPermission}
              engine={current?.engine === "omp" ? "omp" : engineChoice}
              onEngine={current?.engine === "omp" || liveWriter ? undefined : setEngine}
              onStop={() => {
                const t = turn.current;
                if (t) stopTurn({ turnId: t.id, sessionId: t.sessionId }).catch(() => {});
                abort.current?.abort();
              }}
            />
            {/* c: New chat keeps the greeting and the box in the middle of the page, as on claude.ai */}
            {LOOK === "claude" && route.page === "new" && !loading && !items.length && <div className="min-h-6 flex-1" />}
          </>
        )}
      </main>
      {debugOpen && (
        <DebugPanel sessionId={sessionId} claudeDebug={claudeDebug} onClaudeDebug={setClaudeDebug} onClose={() => setDebugOpen(false)} />
      )}
    </div>
      <Lightbox />
      {herdrPick && (
        <HerdrPicker
          sessionId={herdrPick.id}
          title={herdrPick.title}
          onClose={() => setHerdrPick(null)}
          onDone={() => (refreshList(), getHerdr().then(setHerdr).catch(() => {}))}
        />
      )}
      {palette && <CommandPalette sessions={sessions} onClose={() => setPalette(false)} onSendBar={() => setSendBar(true)} onNote={(n) => (setPaletteNote(n), setTimeout(() => setPaletteNote((x) => (x === n ? null : x)), 8000))} />}
      {paletteNote && <div className="fixed bottom-5 left-1/2 z-50 max-w-[80vw] -translate-x-1/2 truncate rounded-full border border-line bg-bg px-4 py-2 text-[13px] text-soft shadow-lg">{paletteNote}</div>}
      {sendBar && ws && ws.bots.length > 0 && <SendBar ws={ws.id} bots={ws.bots} start={wsBot?.id} onClose={() => setSendBar(false)} />}
    </IdentityProvider>
    </ActionsProvider>
  );
}

// a stable no-dependency callback (keeps TerminalView's inject effect from re-firing)
function useCallbackStable(fn: () => void) {
  const ref = useRef(fn);
  ref.current = fn;
  return useCallback(() => ref.current(), []);
}

function Empty({ route }: { route: Route }) {
  if (LOOK === "claude" && route.page === "new") {
    const h = new Date().getHours();
    return (
      <div className="flex min-h-0 flex-1 flex-col justify-end px-6 pb-7">
        <h2 className="page-title mx-auto flex items-center gap-3.5 text-center text-[34px] leading-tight text-balance">
          <img src={BRAND} alt="" width={36} height={36} className="shrink-0 rounded-[28%]" />
          Good {h < 12 ? "morning" : h < 18 ? "afternoon" : "evening"}. Which oracle today?
        </h2>
      </div>
    );
  }
  return (
    <div className="grid min-h-0 flex-1 place-items-center px-6">
      <div className="max-w-[420px] text-center">
        <img src={BRAND} alt="" width={56} height={56} className="shrink-0 rounded-[24%]" />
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
