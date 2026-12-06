import { useActions, useMenu } from "./ContextMenu";
import { BotSettings } from "./BotSettings";
// The signed-in workspace, like an account: "This computer" (every session here) or an imported team.
// Switching reloads the app into that workspace; nothing from the other one shows.
import { Check, ChevronDown, Copy, Crown, Download, ExternalLink, Eye, EyeOff, MessageSquare, Plus, Settings2, SquareTerminal, Trash2, X } from "lucide-react";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import {
  deleteWorkspace,
  upload,
  getWorkspace,
  getWorkspaces,
  importWorkspace,
  showHerdr,
  type HerdrAgent,
  type SessionInfo,
  type Workspace,
  type WorkspaceItem,
  type WsBot,
} from "./api";
import { BotAvatar, useTint } from "./identity";
import { setHashParam, statusOf, titleOf } from "./lib";
import { byWorktree, checkoutLabel } from "./bots";
import { SessionList } from "./SessionList";
import { Cat } from "./cat";
import { Section, WhereLine, useWhere } from "./ui";
import { AwakenAgain } from "./AwakenAgain";
import { CharterFiles } from "./TeamPage";
import { BrainCard } from "./Brain";
import { ago, shortPath } from "./util";
import { GithubLink } from "./github";
import type { Prefs } from "./api";
import { BRAND } from "./look";

const KEY = "purrbot-workspace";
type Ctx = { id: string; ws: Workspace | null; list: WorkspaceItem[]; switchTo: (id: string, opts?: { stay?: boolean }) => void; reload: () => void };
const WorkspaceContext = createContext<Ctx>({ id: "local", ws: null, list: [], switchTo: () => {}, reload: () => {} });
export const useWorkspace = () => useContext(WorkspaceContext);

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const [id, setId] = useState(() => localStorage.getItem(KEY) || "local");
  const [ws, setWs] = useState<Workspace | null>(null);
  const [list, setList] = useState<WorkspaceItem[]>([]);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    getWorkspaces().then(setList).catch(() => {});
  }, [tick]);
  useEffect(() => {
    if (id === "local") return setWs(null);
    getWorkspace(id)
      .then(setWs)
      .catch(() => {
        localStorage.setItem(KEY, "local");
        setId("local");
      });
  }, [id, tick]);
  // stay: switch the workspace (the sidebar reloads with its bots) but keep the page, e.g. on the Workspaces page
  const switchTo = (next: string, opts?: { stay?: boolean }) => {
    localStorage.setItem(KEY, next);
    setId(next);
    if (!opts?.stay) location.hash = "#/";
  };
  return (
    <WorkspaceContext.Provider value={{ id, ws, list, switchTo, reload: () => setTick((t) => t + 1) }}>{children}</WorkspaceContext.Provider>
  );
}

// Sessions that belong to the current workspace: all of them on "This computer", only tagged ones in a team.
export const tagPrefix = (wsId: string) => `purrbot:${wsId}:`;
export function sessionsOf(sessions: SessionInfo[] | null, wsId: string): SessionInfo[] | null {
  if (!sessions || wsId === "local") return sessions;
  return sessions.filter((s) => s.tag?.startsWith(tagPrefix(wsId)));
}
export const botOfSession = (s: SessionInfo | undefined, ws: Workspace | null) =>
  ws && s?.tag?.startsWith(tagPrefix(ws.id)) ? ws.bots.find((b) => b.id === s.tag!.slice(tagPrefix(ws.id).length)) : undefined;

// The account-style switcher in the sidebar's top.
export function WorkspaceSwitcher() {
  const { id, list, switchTo } = useWorkspace();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    addEventListener("mousedown", close);
    return () => removeEventListener("mousedown", close);
  }, []);
  const current = list.find((w) => w.id === id) ?? { id: "local", name: "This computer", kind: "local" as const };
  return (
    <div ref={box} className="relative px-3">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex h-[60px] w-full items-center gap-2.5 rounded-lg px-2 text-left hover:bg-raise"
      >
        <img src={BRAND} alt="" width={26} height={26} className="shrink-0 rounded-[24%]" />
        <span className="min-w-0 flex-1">
          <span className="brand-name block text-[15px] leading-tight font-semibold"><span className="brand-purr">purr</span><span className="brand-bot">bot</span></span>
          <span className="block truncate text-[12px] leading-tight text-faint">{current.name}</span>
        </span>
        <ChevronDown size={15} className="shrink-0 text-faint" />
      </button>
      {open && (
        <div className="absolute right-3 left-3 z-30 mt-1 rounded-xl border border-line bg-bg p-1.5 text-[13.5px] shadow-[0_12px_32px_-12px_rgb(0_0_0/0.3)]">
          <p className="px-2 pt-1 pb-1.5 text-[12px] text-faint">Switch workspace</p>
          {list.map((w) => (
            <button
              key={w.id}
              type="button"
              onClick={() => {
                setOpen(false);
                switchTo(w.id);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-raise"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{w.name}</span>
                <span className="block truncate text-[11.5px] text-faint">
                  {w.kind === "local" ? "every Claude Code session on this computer" : `${w.bots} bots · ${w.source?.type === "charter" ? "team charter" : w.source?.type === "openbot" ? "OpenBot import" : "team file"}`}
                </span>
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

// Sidebar of a team workspace: its teams and bots (chief first).
export function WorkspaceTree({ sessions: allSessions, herdr, filter, activeBot, activeSession = null, archived = [], working = [], waiting = [] }: {
  sessions: SessionInfo[];
  archived?: string[];
  working?: string[];
  waiting?: string[];
  herdr: HerdrAgent[];
  filter: string;
  activeBot: string | null;
  activeSession?: string | null;
}) {
  const menu = useMenu();
  const actions = useActions();
  const { ws } = useWorkspace();
  const [open, setOpen] = useState<Record<string, boolean>>({});
  // archived sessions stay folded away until the eye shows them (the open one always shows)
  const [showArchived, setShowArchived] = useState(() => localStorage.getItem("purrbot-show-archived") === "1");
  const arch = new Set(archived);
  const archCount = allSessions.filter((x) => arch.has(x.sessionId) && x.tag?.startsWith(tagPrefix(ws?.id ?? ""))).length;
  const dim = (id: string) => (arch.has(id) ? " opacity-50" : "");
  const sessions = showArchived ? allSessions : allSessions.filter((x) => !arch.has(x.sessionId) || x.sessionId === activeSession);
  const [allRecent, setAllRecent] = useState(false);
  const whereOf = useWhere((ws?.bots ?? []).map((b) => b.cwd));
  if (!ws) return <p className="px-2 py-2 text-[13px] text-faint">Loading workspace…</p>;
  const q = filter.trim().toLowerCase();
  const teams = [...new Set(ws.bots.map((b) => b.team ?? ws.name))];
  const byId = new Map(ws.bots.map((b) => [b.id, b]));
  const prefix = tagPrefix(ws.id);
  const recent = sessions
    .filter((x) => x.tag?.startsWith(prefix) && byId.has(x.tag.slice(prefix.length)))
    .filter((x) => !q || titleOf(x).toLowerCase().includes(q))
    .sort((a, b) => b.lastModified - a.lastModified);
  const live = new Set(herdr.map((h) => h.sessionId).filter(Boolean));
  // working now: a herdr agent that says "working", or a purrbot chat turn writing it (spins, like herdr)
  const work = new Set([...working, ...herdr.filter((h) => h.status === "working").map((h) => h.sessionId)]);
  const wait = new Set(waiting);
  // open in a herdr pane, idle: the same green dot a one-session checkout shows
  const liveDot = (id: string) => (live.has(id) ? <span title="running in herdr" className="size-2 shrink-0 rounded-full bg-[#3fae5f]" /> : null);
  // waiting for the human (approval): an amber "!" that pulses
  const alert = (on = false) => (
    <span
      title="waiting for you"
      aria-label="waiting for you"
      className={`grid size-3.5 shrink-0 animate-pulse place-items-center rounded-full text-[9px] leading-none font-black ${on ? "bg-bg text-ink" : "bg-[#f5a524] text-[#2a1600]"}`}
    >
      !
    </span>
  );
  // asleep: idle and untouched for 2+ days (stale, stuck or done) - a faint "z", not an empty ring
  const SLEEP_MS = 2 * 86400000;
  const asleep = (t: number) => Date.now() - t > SLEEP_MS;
  const zzz = (on = false) => (
    <span title="asleep: no activity for 2+ days" aria-label="asleep" className={`w-2.5 shrink-0 text-center text-[10px] leading-none font-bold italic ${on ? "text-bg/70" : "text-faint/80"}`}>
      z
    </span>
  );
  const spin = (on = false) => (
    <span
      title="working"
      aria-label="working"
      className={`size-2.5 shrink-0 animate-spin rounded-full border-[1.5px] border-t-transparent ${on ? "border-bg" : "border-ginger"}`}
    />
  );
  return (
    <div>
      <div className="flex items-center px-2 pt-1 pb-1.5">
        <p className="text-[11.5px] font-semibold tracking-[0.04em] text-faint uppercase">Bots</p>
        {archCount > 0 && (
          <button
            type="button"
            onClick={() => {
              localStorage.setItem("purrbot-show-archived", showArchived ? "0" : "1");
              setShowArchived(!showArchived);
            }}
            aria-pressed={showArchived}
            title={showArchived ? "Hide archived sessions" : "Show archived sessions"}
            className={`ml-auto flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] tabular ${showArchived ? "bg-raise text-ink" : "text-faint hover:text-ink"}`}
          >
            {showArchived ? <Eye size={12} /> : <EyeOff size={12} />} {archCount} archived
          </button>
        )}
      </div>
      {teams.map((t) => {
        const bots = ws.bots
          .filter((b) => (b.team ?? ws.name) === t && (!q || [b.name, b.title ?? "", ...(b.aliases ?? [])].some((n) => n.toLowerCase().includes(q))))
          .sort((a, b) => Number(Boolean(b.chief)) - Number(Boolean(a.chief)));
        if (!bots.length) return null;
        const isOpen = open[t] ?? (teams.length === 1 || Boolean(q) || bots.some((b) => b.id === activeBot));
        return (
          <div key={t} className="mt-0.5">
            {teams.length > 1 && (
              <button
                type="button"
                onClick={() => setOpen({ ...open, [t]: !isOpen })}
                aria-expanded={isOpen}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13.5px] font-medium hover:bg-raise"
              >
                <ChevronDown size={13} className={`shrink-0 text-faint transition-transform duration-150 ${isOpen ? "" : "-rotate-90"}`} />
                <span className="min-w-0 flex-1 truncate">{t}</span>
                <span className="text-[12px] font-normal text-faint tabular">{bots.length}</span>
              </button>
            )}
            {isOpen &&
              bots.map((b) => {
                const mine = sessions.filter((s) => s.tag === `${tagPrefix(ws.id)}${b.id}`);
                const st = statusOf(mine, herdr);
                const checkouts = byWorktree(mine);
                const owner = (b.cwd.split("/").pop() ?? "").replace(/-oracle$/, "");
                // every bot with sessions gets its tree: its own checkout (main, crowned) first, then each worktree
                const hasTree = mine.length > 0;
                const treeOpen = open[`${b.id}::tree`] ?? true;
                // the host session (⌘J and sync talk to it): set with "Make main", else the newest in its own checkout
                const mainId =
                  (b.mainSession && mine.some((x) => x.sessionId === b.mainSession) ? b.mainSession : null) ??
                  [...(checkouts.find((c) => c.worktree === null)?.sessions ?? [])].sort((x, y) => y.lastModified - x.lastModified)[0]?.sessionId ??
                  null;
                const crown = (id: string, on: boolean) =>
                  id === mainId ? <Crown size={11} className={`shrink-0 ${on ? "text-bg" : "text-ginger"}`} aria-label="main session" /> : null;
                return (
                  <div key={b.id}>
                  <a
                    key={b.id}
                    href={`#/wbot/${b.id}`}
                    onContextMenu={(e) => menu.open(e, actions.forBot(b))}
                    title={[b.title, b.cwd, b.model, b.token ? `token ${b.token}` : null].filter(Boolean).join("\n")}
                    className={`flex items-center gap-2 rounded-md py-1 pr-2 ${teams.length > 1 ? "pl-6" : "pl-2"} ${b.id === activeBot ? "bg-ink text-bg" : "hover:bg-raise"}`}
                  >
                    {hasTree ? (
                      <button
                        type="button"
                        aria-label={treeOpen ? "Fold checkouts" : "Show checkouts"}
                        aria-expanded={treeOpen}
                        onClick={(e) => (e.preventDefault(), e.stopPropagation(), setOpen({ ...open, [`${b.id}::tree`]: !treeOpen }))}
                        className={`-ml-1 grid size-4 shrink-0 place-items-center rounded ${b.id === activeBot ? "text-bg/75 hover:text-bg" : "text-faint hover:text-ink"}`}
                      >
                        <ChevronDown size={12} className={`transition-transform duration-150 ${treeOpen ? "" : "-rotate-90"}`} />
                      </button>
                    ) : null}
                    <BotAvatar of={b.cwd} size={20} live={st.label !== "not running"} />
                    <span className="min-w-0 flex-1 truncate text-[13px]">{b.name}</span>
                    {b.chief && <Crown size={12} className="shrink-0 text-ginger" aria-label="chief" />}
                    {mine.length > 0 && <span className={`text-[11px] tabular ${b.id === activeBot ? "text-bg/75" : "text-faint"}`}>{mine.length}</span>}
                  </a>
                  {hasTree && treeOpen ? (
                    // checkouts like herdr's tree: main, then each worktree by its branch; click one for its sessions
                    <div className={`${teams.length > 1 ? "ml-[33px]" : "ml-[17px]"} mt-0.5 space-y-0.5 border-l border-line pl-1.5`}>
                      {checkouts.map((c) => {
                        const k = `${b.id}::${c.worktree ?? "(main)"}`;
                        const busy = c.sessions.some((x) => live.has(x.sessionId));
                        const working = c.sessions.some((x) => work.has(x.sessionId));
                        const asking = c.sessions.some((x) => wait.has(x.sessionId));
                        // the main checkout's real branch from git; a folder that is not a git repo says so instead of Claude's "HEAD"
                        const gw = whereOf[b.cwd];
                        const label = c.worktree === null ? (gw?.git === false ? "no git" : gw?.branch || (c.sessions[0]?.gitBranch !== "HEAD" && c.sessions[0]?.gitBranch) || "main") : checkoutLabel(c.worktree, c.sessions, owner);
                        const list = [...c.sessions].sort((x, y) => y.lastModified - x.lastModified);
                        const newest = Math.max(...c.sessions.map((x) => x.lastModified));
                        const dot = asking ? alert(c.sessions.some((x) => x.sessionId === activeSession)) : !working && !busy && asleep(newest) ? zzz(c.sessions.some((x) => x.sessionId === activeSession)) : working ? spin(c.sessions.some((x) => x.sessionId === activeSession && work.has(x.sessionId))) : <span title={busy ? "running" : "idle"} className={busy ? "size-2 shrink-0 rounded-full bg-[#3fae5f]" : "size-2 shrink-0 rounded-full border-[1.5px] border-[color-mix(in_oklab,var(--ink)_38%,transparent)]"} />;
                        // one session: the checkout row IS the session (branch · title), no extra level
                        if (list.length === 1) {
                          const x = list[0];
                          const on = x.sessionId === activeSession;
                          return (
                            <a
                              key={k}
                              href={`#/s/${x.sessionId}`}
                              onContextMenu={(e) => menu.open(e, actions.forSession(x))}
                              title={`${x.gitBranch ?? label}\n${titleOf(x)}\n${x.cwd ?? ""}`}
                              className={`flex items-center gap-2 rounded-md py-1 pr-2 pl-2 text-[12.5px] ${on ? "bg-ink text-bg" : "hover:bg-raise"}${dim(x.sessionId)}`}
                            >
                              {dot}
                              {crown(x.sessionId, on)}
                              <span className={`max-w-[55%] shrink-0 truncate ${c.worktree === null ? "font-mono" : ""} ${on ? "" : "text-soft"}`}>{label}</span>
                              <span className={`min-w-0 flex-1 truncate ${on ? "text-bg/75" : "text-faint"}`}>· {titleOf(x)}</span>
                              <span className={`shrink-0 text-[11px] tabular ${on ? "text-bg/75" : "text-faint"}`}>{ago(x.lastModified)}</span>
                            </a>
                          );
                        }
                        // several: the branch as a heading (click to fold), its sessions listed under it (open by default)
                        const cOpen = open[k] ?? true;
                        // the main checkout: the heading IS the main session (crown, click opens it); the chevron shows the rest
                        const head = c.worktree === null && mainId ? list.find((x) => x.sessionId === mainId) : undefined;
                        if (head) {
                          const on = head.sessionId === activeSession;
                          const rest = list.filter((x) => x.sessionId !== head.sessionId);
                          return (
                            <div key={k}>
                              <div className={`flex items-center rounded-md text-[12.5px] ${on ? "bg-ink text-bg" : "hover:bg-raise"}`}>
                                <a
                                  href={`#/s/${head.sessionId}`}
                                  onContextMenu={(e) => menu.open(e, actions.forSession(head))}
                                  title={`main session\n${titleOf(head)}\n${head.cwd ?? ""}`}
                                  className="flex min-w-0 flex-1 items-center gap-2 py-1 pl-2"
                                >
                                  {wait.has(head.sessionId) ? alert(on) : work.has(head.sessionId) ? spin(on) : liveDot(head.sessionId)}
                                  <Crown size={12} className={`shrink-0 ${on ? "text-bg" : "text-ginger"}`} aria-label="main session" />
                                  <span className={`max-w-[55%] shrink-0 truncate font-mono ${on ? "" : "text-soft"}`}>{label}</span>
                                  <span className={`min-w-0 flex-1 truncate ${on ? "text-bg/75" : "text-faint"}`}>· {titleOf(head)}</span>
                                </a>
                                <button
                                  type="button"
                                  onClick={() => setOpen({ ...open, [k]: !cOpen })}
                                  aria-expanded={cOpen}
                                  aria-label={cOpen ? "Hide other sessions" : `Show ${rest.length} other sessions`}
                                  className={`flex shrink-0 items-center gap-1 py-1 pr-2 pl-1 ${on ? "text-bg/75" : "text-faint hover:text-ink"}`}
                                >
                                  <span className="text-[11px] tabular">{rest.length}</span>
                                  <ChevronDown size={12} className={`transition-transform duration-150 ${cOpen ? "" : "-rotate-90"}`} />
                                </button>
                              </div>
                              {cOpen &&
                                rest.map((x) => (
                                  <a
                                    key={x.sessionId}
                                    href={`#/s/${x.sessionId}`}
                                    onContextMenu={(e) => menu.open(e, actions.forSession(x))}
                                    className={`flex items-center gap-2 rounded-md py-1 pr-2 pl-5 text-[12.5px] ${x.sessionId === activeSession ? "bg-ink text-bg" : "text-soft hover:bg-raise hover:text-ink"}${dim(x.sessionId)}`}
                                  >
                                    {wait.has(x.sessionId) ? alert(x.sessionId === activeSession) : work.has(x.sessionId) ? spin(x.sessionId === activeSession) : liveDot(x.sessionId)}
                                <span className="min-w-0 flex-1 truncate">{titleOf(x)}</span>
                                {x.engine === "omp" && <span className="shrink-0 rounded bg-side px-1 font-mono text-[10px] text-soft">omp</span>}
                                    <span className={`shrink-0 text-[11px] tabular ${x.sessionId === activeSession ? "text-bg/75" : "text-faint"}`}>{ago(x.lastModified)}</span>
                                  </a>
                                ))}
                            </div>
                          );
                        }
                        return (
                          <div key={k}>
                            <button
                              type="button"
                              onClick={() => setOpen({ ...open, [k]: !cOpen })}
                              aria-expanded={cOpen}
                              title={`${c.sessions[0]?.gitBranch ?? ""}\n${c.sessions[0]?.cwd ?? ""}`}
                              className="flex w-full items-center gap-2 rounded-md py-1 pr-2 pl-2 text-left text-[12.5px] hover:bg-raise"
                            >
                              {dot}
                              <span className={`min-w-0 flex-1 truncate ${c.worktree === null ? "font-mono text-faint" : "text-soft"}`}>{label}</span>
                              <span className="text-[11px] text-faint tabular">{list.length}</span>
                              <ChevronDown size={12} className={`shrink-0 text-faint transition-transform duration-150 ${cOpen ? "" : "-rotate-90"}`} />
                            </button>
                            {cOpen && list.map((x) => (
                              <a
                                key={x.sessionId}
                                href={`#/s/${x.sessionId}`}
                                onContextMenu={(e) => menu.open(e, actions.forSession(x))}
                                className={`flex items-center gap-2 rounded-md py-1 pr-2 pl-5 text-[12.5px] ${x.sessionId === activeSession ? "bg-ink text-bg" : "text-soft hover:bg-raise hover:text-ink"}${dim(x.sessionId)}`}
                              >
                                {wait.has(x.sessionId) ? alert(x.sessionId === activeSession) : work.has(x.sessionId) && spin(x.sessionId === activeSession)}
                                <span className="min-w-0 flex-1 truncate">{titleOf(x)}</span>
                                {x.engine === "omp" && <span className="shrink-0 rounded bg-side px-1 font-mono text-[10px] text-soft">omp</span>}
                                <span className={`shrink-0 text-[11px] tabular ${x.sessionId === activeSession ? "text-bg/75" : "text-faint"}`}>{ago(x.lastModified)}</span>
                              </a>
                            ))}
                          </div>
                        );
                      })}
                    </div>
                  ) : null}
                  </div>
                );
              })}
          </div>
        );
      })}
      <div className="mt-5 flex items-center px-2 pb-1.5">
        <p className="text-[11.5px] font-semibold tracking-[0.04em] text-faint uppercase">Recent sessions</p>
        {recent.length > 0 && <span className="ml-2 text-[11.5px] text-faint tabular">{recent.length}</span>}
      </div>
      {!recent.length && <p className="px-2 py-1 text-[12.5px] text-faint">No session yet. Open a bot and start one.</p>}
      {recent.slice(0, allRecent ? 50 : 5).map((x) => {
        const b = byId.get(x.tag!.slice(prefix.length))!;
        const on = x.sessionId === activeSession;
        return (
          <a
            key={x.sessionId}
            href={`#/s/${x.sessionId}`}
            onContextMenu={(e) => menu.open(e, actions.forSession(x))}
            title={`${b.name} · created ${new Date(x.createdAt ?? x.lastModified).toLocaleString()} · updated ${new Date(x.lastModified).toLocaleString()}`}
            className={`flex items-center gap-2 rounded-md py-1.5 pr-2 pl-2 ${on ? "bg-ink text-bg" : "hover:bg-raise"}${dim(x.sessionId)}`}
          >
            <BotAvatar of={b.cwd} size={18} live={live.has(x.sessionId)} />
            <span className="min-w-0 flex-1 truncate text-[13px]">{titleOf(x)}</span>
                                {x.engine === "omp" && <span className="shrink-0 rounded bg-side px-1 font-mono text-[10px] text-soft">omp</span>}
            <span className={`shrink-0 text-[11px] tabular ${on ? "text-bg/75" : "text-faint"}`}>{ago(x.lastModified)}</span>
          </a>
        );
      })}
      {recent.length > 5 && (
        <button type="button" onClick={() => setAllRecent(!allRecent)} className="px-2 py-1 text-[12px] text-faint hover:text-ink">
          {allRecent ? "Show fewer" : `Show all ${recent.length}`}
        </button>
      )}
    </div>
  );
}

// Home of a team workspace: every bot as a card, by team.
export function WorkspaceHome({ sessions }: { sessions: SessionInfo[] | null }) {
  const menu = useMenu();
  const actions = useActions();
  const { ws } = useWorkspace();
  if (!ws) return <div className="flex-1" />;
  const teams = [...new Set(ws.bots.map((b) => b.team ?? ws.name))];
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-[1080px] px-8 pt-12 pb-16">
        <div className="flex items-start gap-4">
          <h2 className="min-w-0 flex-1 page-title text-[44px] leading-[1.05] font-bold tracking-[-0.03em]">{ws.name}</h2>
          {ws.source.type === "charter" && (
            <a href="#/team" className="mt-2 flex shrink-0 items-center gap-2 rounded-full border border-line px-4 py-2 text-[14px] font-semibold text-soft hover:text-ink">
              Team control
            </a>
          )}
          <AwakenAllOrb bots={ws.bots} />
          <a href="#/newbot" className="mt-2 flex shrink-0 items-center gap-2 rounded-full bg-ginger-fill px-4 py-2 text-[14px] font-semibold text-ginger-ink hover:bg-ginger-hover">
            <Plus size={16} strokeWidth={2.4} /> New bot
          </a>
        </div>
        <p className="mt-3 text-[15px] text-soft tabular">
          {ws.bots.length} bots · {teams.length} {teams.length === 1 ? "team" : "teams"} · {(sessions ?? []).length} sessions started here ·
          {ws.source.type === "manual" ? (
            "made in purrbot"
          ) : (
            <>
              imported from {ws.source.type === "charter" ? "the team charter" : ws.source.type === "openbot" ? "an OpenBot import" : "a team file"} <span className="font-mono text-[13px]">{shortPath(ws.source.path)}</span>
              <GithubLink path={ws.source.path} className="ml-2 align-middle font-mono text-[13px]" />
            </>
          )}
        </p>
        {teams.map((t) => (
          <Section key={t} title={teams.length === 1 ? "Bots" : t} note={`${ws.bots.filter((b) => (b.team ?? ws.name) === t).length}`} wide>
            {ws.bots
              .filter((b) => (b.team ?? ws.name) === t)
              .map((b) => (
                <WsBotCard key={b.id} bot={b} count={(sessions ?? []).filter((x) => x.tag === `${tagPrefix(ws.id)}${b.id}`).length} onMenu={(e) => menu.open(e, actions.forBot(b))} />
              ))}
          </Section>
        ))}
      </div>
    </div>
  );
}

// "Awaken all" as the team's orb: every bot of the workspace circles a golden core, as many as there are bots.
function AwakenAllOrb({ bots }: { bots: WsBot[] }) {
  const n = bots.length;
  // faces small enough to sit apart on the ring and inside the pill (Nat: "อะไร UI อะไรเนี่ย": 5 faces of 20 px on a
  // 60 px ring overlapped and stuck out of the button)
  const ring = 56, face = n <= 3 ? 18 : n <= 6 ? 15 : n <= 10 ? 12 : 10, r = ring / 2 - face / 2 - 1;
  return (
    <a
      href="#/awaken?all=1"
      title={`Awaken all ${n} bots`}
      className="orb-btn group mt-0.5 flex shrink-0 items-center gap-3 rounded-full border border-[color-mix(in_oklab,var(--ginger-fill)_45%,var(--line))] bg-[radial-gradient(120%_140%_at_0%_50%,color-mix(in_oklab,var(--ginger-fill)_18%,transparent),transparent_70%)] py-1.5 pr-5 pl-1.5 transition-shadow duration-300 hover:shadow-[0_0_28px_-6px_var(--ginger-fill)]"
    >
      <span className="relative grid shrink-0 place-items-center" style={{ width: ring, height: ring }}>
        <span className="orb-core absolute size-[16px] rounded-full bg-[radial-gradient(circle_at_40%_35%,#fff6dc,#f6b25a_45%,#c4600e_80%)] shadow-[0_0_18px_4px_color-mix(in_oklab,#f6b25a_60%,transparent)]" />
        <span className="orb-ring absolute inset-0">
          {bots.map((b, i) => {
            const a = (360 / Math.max(n, 1)) * i;
            return (
              <span
                key={b.id}
                className="absolute top-1/2 left-1/2"
                style={{ width: face, height: face, margin: -face / 2, transform: `rotate(${a}deg) translateY(${-r}px) rotate(${-a}deg)` }}
              >
                <span className="orb-face block size-full">
                  <BotAvatar of={b.cwd} size={face} className="drop-shadow-[0_2px_4px_rgba(0,0,0,0.5)]" />
                </span>
              </span>
            );
          })}
        </span>
      </span>
      <span className="flex flex-col leading-tight">
        <span className="text-[14.5px] font-semibold">✦ Awaken all</span>
        <span className="text-[12px] text-faint tabular">{n} {n === 1 ? "bot" : "bots"} together</span>
      </span>
    </a>
  );
}

// One bot as a card: a band in the avatar's own color with the avatar big on it, then who it is.
function WsBotCard({ bot, count, onMenu }: { bot: WsBot; count: number; onMenu: (e: React.MouseEvent) => void }) {
  const tint = useTint(bot.cwd) ?? "var(--ginger-fill)";
  return (
    <a
      href={`#/wbot/${bot.id}`}
      onContextMenu={onMenu}
      style={{ "--tint": tint } as React.CSSProperties}
      className="group flex flex-col overflow-hidden rounded-3xl border border-[color-mix(in_oklab,var(--tint)_28%,var(--line))] bg-bg transition-[box-shadow,translate] duration-200 hover:-translate-y-0.5 hover:shadow-[0_18px_40px_-22px_var(--tint)]"
    >
      <span className="relative grid h-[132px] place-items-center bg-[radial-gradient(120%_90%_at_50%_0%,color-mix(in_oklab,var(--tint)_38%,var(--bg)),color-mix(in_oklab,var(--tint)_16%,var(--bg)))]">
        <BotAvatar of={bot.cwd} size={104} className="drop-shadow-[0_10px_14px_color-mix(in_oklab,var(--tint)_45%,transparent)] transition-transform duration-200 group-hover:scale-105" />
        {bot.chief && (
          <span className="absolute top-3 left-3 flex items-center gap-1 rounded-full bg-bg/85 px-2 py-0.5 text-[11.5px] font-semibold text-ginger">
            <Crown size={11} /> Lead
          </span>
        )}
        {count > 0 && (
          <span className="absolute top-3 right-3 rounded-full bg-bg/85 px-2 py-0.5 text-[11.5px] font-medium text-soft tabular">
            {count} {count === 1 ? "session" : "sessions"}
          </span>
        )}
      </span>
      <span className="flex flex-1 flex-col gap-2 p-5">
        <span className="min-w-0">
          <span className="block truncate text-[17px] leading-tight font-semibold">{bot.name}</span>
          <span className="mt-1 block truncate text-[13px] text-faint">{bot.title}</span>
        </span>
        <span className="line-clamp-2 text-[13px] leading-relaxed text-soft">{bot.soul ?? "No soul text."}</span>
        <GithubLink path={bot.cwd} inCard showMissing className="mt-auto pt-1 font-mono text-[11.5px]" />
        <span className="truncate font-mono text-[11.5px] text-faint">
          {bot.model ?? "default model"}
          {bot.token ? ` · token ${bot.token}` : ""}
          {bot.machine ? ` · ${bot.machine}` : ""}
        </span>
      </span>
    </a>
  );
}

// A bot of a team workspace: who it is, where it works, and the sessions started for it here.
export function WsBotPage({ bot, sessions, prefs, herdr, onPin }: {
  bot: WsBot;
  sessions: SessionInfo[] | null;
  prefs: Prefs;
  herdr: HerdrAgent[];
  onPin: (kind: "pinnedSessions" | "pinnedFolders", value: string) => void;
}) {
  const { ws } = useWorkspace();
  const [soulOpen, setSoulOpen] = useState(false);
  const [settings, setSettings] = useState(() => location.hash.includes("settings=1"));
  useEffect(() => {
    const on = () => setSettings(location.hash.includes("settings=1"));
    on();
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, [bot.id]);
  const showSettings = (v: boolean) => setHashParam("settings", v ? "1" : null);
  const mine = (sessions ?? []).filter((s) => ws && s.tag === `${tagPrefix(ws.id)}${bot.id}`).sort((a, b) => b.lastModified - a.lastModified);
  // the session running in herdr right now is the bot's prime one: its own card on top (Nat 2026-11-29: "it should special? and prime?")
  const live = (herdr ?? []).filter((a) => a.sessionId && (a.cwd === bot.cwd || mine.some((s) => s.sessionId === a.sessionId)));
  // two panes on one session (a restore beside a wake) are one card: the pane herdr knows the state of wins
  const seen = new Set<string>();
  live.sort((x, y) => Number(x.status === "unknown") - Number(y.status === "unknown"));
  live.splice(0, live.length, ...live.filter((a) => !seen.has(a.sessionId) && seen.add(a.sessionId)));
  const newHref = `#/new?cwd=${encodeURIComponent(bot.cwd)}&bot=${bot.id}${bot.token ? `&auth=${encodeURIComponent(`token:${bot.token}`)}` : ""}`;
  return (
    <div className="flex min-h-0 flex-1">
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-[880px] px-8 pt-12 pb-16">
        <div className="flex flex-wrap items-center gap-5">
          <BotAvatar of={bot.cwd} size={72} />
          <div className="min-w-[260px] flex-1">
            <h2 className="flex items-center gap-2 truncate page-title text-[38px] leading-[1.1] font-bold tracking-[-0.03em]">
              {bot.name} {bot.chief && <Crown size={22} className="text-ginger" />}
            </h2>
            <p className="mt-1 text-[14px] text-soft">{bot.title}</p>
            <p className="mt-1 truncate font-mono text-[12px] text-faint">
              {shortPath(bot.cwd)} · {bot.model ?? "default model"}
              {bot.token ? ` · token ${bot.token}` : ""}
            </p>
            <GithubLink path={bot.cwd} showMissing className="mt-1.5 font-mono text-[12px]" />
          </div>
          <button
            type="button"
            onClick={() => showSettings(!settings)}
            aria-pressed={settings}
            className={`flex items-center gap-2 rounded-full border px-4 py-2 text-[14px] font-medium ${settings ? "border-ink bg-ink text-bg" : "border-line hover:bg-side"}`}
          >
            <Settings2 size={15} /> Bot settings
          </button>
          <a href={newHref} className="flex items-center gap-2 rounded-full bg-ginger-fill px-4 py-2 text-[14px] font-semibold text-ginger-ink hover:bg-ginger-hover">
            <Plus size={16} strokeWidth={2.4} /> New session
          </a>
        </div>
        {live.length > 0 && <LiveNow agents={live} sessions={mine} />}
        <div className="mt-6 flex items-center gap-4">
          <AwakenAgain
            bot={{ name: bot.name, title: bot.title, soul: bot.soul, folder: bot.cwd, workspace: ws?.id, botId: bot.id, model: bot.model, token: bot.token }}
            folderName={bot.cwd.split("/").pop() ?? bot.id}
            fallback={`/wbot/${bot.id}`}
          />
          <p className="text-[13px] text-faint">Reads its soul, asks what changed, adds a Growth section and rebuilds its brain. Nothing is rewritten.</p>
        </div>
        <BrainCard cwd={bot.cwd} name={bot.name} title={bot.title} model={bot.model} workspace={ws?.id} />
        {bot.soul && (
          <div className="mt-8 rounded-xl border border-line p-4">
            <button type="button" onClick={() => setSoulOpen(!soulOpen)} className="text-[13px] font-semibold text-soft">
              Soul (added to Claude Code's system prompt) {soulOpen ? "▾" : "▸"}
            </button>
            <p className={`mt-2 text-[13.5px] whitespace-pre-wrap text-soft ${soulOpen ? "" : "line-clamp-3"}`}>{bot.soul}</p>
          </div>
        )}
        {ws && ws.source.type !== "manual" && <CharterFiles wsId={ws.id} mark={bot.id} />}
        <h3 className="mt-10 text-[13px] font-semibold text-soft">{live.length ? "Other sessions" : "Sessions in this workspace"}</h3>
        <SessionList className="mt-1" sessions={mine.filter((s) => !live.some((a) => a.sessionId === s.sessionId))} prefs={prefs} herdr={herdr} onPin={onPin} />
        {!mine.length && <p className="mt-6 text-soft">No session yet. New session starts one with this bot's soul.</p>}
      </div>
    </div>
    {settings && <BotSettings bot={bot} onClose={() => showSettings(false)} />}
    </div>
  );
}

// A bot's live herdr pane(s): where it runs (herdr session › workspace › pane), what it's doing, one click to chat or watch,
// and the command to attach from a terminal.
function LiveNow({ agents, sessions }: { agents: HerdrAgent[]; sessions: { sessionId: string; summary?: string; firstPrompt?: string }[] }) {
  const [copied, setCopied] = useState("");
  const [opened, setOpened] = useState<Record<string, string>>({});
  const where = useWhere(agents.map((a) => a.cwd));
  // a.workspace is the herdr workspace's LABEL (Thai names too); the server wants its id, which is the pane id's first part
  const open = (pane: string, hs: string) =>
    showHerdr(hs, pane.split(":")[0], pane)
      .then((r) => r.how)
      .catch(() => "failed")
      .then((how) => {
        setOpened((o) => ({ ...o, [pane]: how }));
        setTimeout(() => setOpened((o) => ({ ...o, [pane]: "" })), 3000);
      });
  return (
    <div className="mt-8 space-y-3">
      {agents.map((a) => {
        const s = sessions.find((x) => x.sessionId === a.sessionId);
        const hs = a.hsession ?? "default";
        const cmd = `herdr --session ${hs}`;
        const working = a.status === "working";
        return (
          <div key={a.pane + a.sessionId} className="rounded-2xl border-2 border-[#2f8a4c]/40 bg-[#e8f3ea]/50 p-5 dark:bg-[#1f3424]/40">
            <div className="flex items-center gap-2 text-[12px] font-semibold tracking-wide text-[#24683a] uppercase dark:text-[#9ad7a8]">
              <span className="relative flex size-2.5">
                {working && <span className="absolute inline-flex size-full animate-ping rounded-full bg-[#2f8a4c] opacity-60" />}
                <span className="relative inline-flex size-2.5 rounded-full bg-[#2f8a4c]" />
              </span>
              Live now · {a.status}
            </div>
            <a href={`#/s/${a.sessionId}`} className="mt-2 block truncate text-[18px] font-semibold hover:underline">
              {s?.summary || s?.firstPrompt || a.title || a.sessionId.slice(0, 8)}
            </a>
            <p className="mt-1 font-mono text-[12.5px] text-soft" title={`herdr session ${hs} · workspace ${a.workspace ?? "?"} · pane ${a.pane}`}>
              herdr:{hs} {a.pane} · session {a.sessionId.slice(0, 8)}
            </p>
            <WhereLine className="mt-2" w={{ ...(where[a.cwd ?? ""] ?? {}), ws: a.workspace }} />
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <a href={`#/s/${a.sessionId}`} className="flex items-center gap-1.5 rounded-full bg-ink px-4 py-1.5 text-[13px] font-medium text-bg">
                <MessageSquare size={14} /> Chat
              </a>
              <a href={`#/s/${a.sessionId}?view=terminal`} className="flex items-center gap-1.5 rounded-full border border-line bg-bg px-4 py-1.5 text-[13px] font-medium hover:bg-side" title={`Watch herdr pane ${a.pane} live here (the same pane, nothing restarts)`}>
                <SquareTerminal size={14} /> Watch
              </a>
              <span className="flex items-center overflow-hidden rounded-full border border-line bg-bg font-mono text-[12px] text-soft">
                <button
                  type="button"
                  onClick={() => void open(a.pane, hs)}
                  className="flex items-center gap-1.5 px-3 py-1.5 hover:text-ink"
                  title="Open this herdr session in a WezTerm window on this computer (raises it if one is already open)"
                >
                  {opened[a.pane] === "failed" ? <X size={13} /> : opened[a.pane] ? <Check size={13} /> : <ExternalLink size={13} />} {cmd}
                  {opened[a.pane] && opened[a.pane] !== "failed" && <span className="font-sans text-[11px] text-faint">{opened[a.pane] === "opened" ? "window opened" : "window raised"}</span>}
                  {opened[a.pane] === "failed" && <span className="font-sans text-[11px] text-[#b23b2e]">could not open WezTerm</span>}
                </button>
                <button
                  type="button"
                  onClick={() => navigator.clipboard?.writeText(cmd).then(() => { setCopied(cmd); setTimeout(() => setCopied(""), 1500); })}
                  className="border-l border-line px-2.5 py-1.5 hover:text-ink"
                  title="Copy the command to paste in a terminal yourself"
                >
                  {copied === cmd ? <Check size={13} /> : <Copy size={13} />}
                </button>
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

// Workspaces page: switch, import a team (team file or team charter), delete.
// A workspace made by hand: a name, then bots added from this computer (right-click an oracle) or with New bot.
export function NewWorkspaceButton() {
  const { switchTo } = useWorkspace();
  const menu = useMenu();
  return (
    <button
      type="button"
      onClick={async () => {
        const name = await menu.ask("New workspace", "");
        if (!name) return;
        const r = await fetch("/api/workspaces/new", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) });
        const w = await r.json();
        if (!r.ok) return alert(w.error ?? `HTTP ${r.status}`);
        switchTo(w.id);
      }}
      className="mt-2 flex shrink-0 items-center gap-2 rounded-full bg-ginger-fill px-4 py-2 text-[14px] font-semibold text-ginger-ink hover:bg-ginger-hover"
    >
      <Plus size={16} strokeWidth={2.4} /> New workspace
    </button>
  );
}

export function WorkspacesPage() {
  const { id, list, switchTo, reload } = useWorkspace();
  const [type, setType] = useState<"fleet" | "charter" | "openbot">("openbot");
  const filePick = useRef<HTMLInputElement>(null);
  const [path, setPath] = useState("");
  const [name, setName] = useState("");
  const [preview, setPreview] = useState<Workspace | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // charter: pick one team (Nat 2026-11-29: "Team Charter บอกชื่อบริษัท ... ได้ Session ... Session บอก Team Member")
  const [teams, setTeams] = useState<{ name: string; members: { machine: string | null }[]; machine?: string; session?: string }[]>([]);
  const [team, setTeam] = useState("");
  useEffect(() => {
    if (type !== "charter" || !path) return setTeams([]);
    fetch(`/api/teams?path=${encodeURIComponent(path)}`)
      .then((r) => r.json())
      .then((d) => setTeams(d.teams ?? []))
      .catch(() => setTeams([]));
  }, [type, path]);
  useEffect(() => {
    fetch("/api/config")
      .then((r) => r.json())
      .then((c) =>
        setPath(
          type === "fleet"
            ? (c.teamFilePath ?? "")
            : type === "charter"
              ? (c.charterPath ?? "")
              : "~/Downloads/openbot-export-2026-11-27.zip",
        ),
      )
      .catch(() => {});
    setPreview(null);
  }, [type]);
  const run = async (save: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const w = await importWorkspace({ type, path, name, save, team: type === "charter" && team ? team : undefined });
      setPreview(w);
      if (save) {
        reload();
        switchTo(w.id);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-[760px] px-8 pt-12 pb-16">
        <div className="flex items-start gap-4">
          <div className="min-w-0 flex-1">
            <h2 className="page-title text-[36px] leading-[1.1] font-bold tracking-[-0.03em]">Workspaces</h2>
            <p className="mt-2 text-soft">Like accounts: pick one and purrbot shows only its bots and sessions.</p>
          </div>
          <NewWorkspaceButton />
        </div>
        <div className="mt-6 grid gap-3">
          {list.map((w) => {
            const current = w.id === id;
            return (
              <div
                key={w.id}
                role="button"
                tabIndex={0}
                aria-pressed={current}
                onClick={() => !current && switchTo(w.id, { stay: true })}
                onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && !current && switchTo(w.id, { stay: true })}
                className={`group flex items-center gap-4 rounded-2xl border px-5 py-4 transition-colors duration-150 ${
                  current ? "border-ink bg-ink text-bg" : "border-line hover:border-[color-mix(in_oklab,var(--ink)_35%,var(--line))] hover:bg-side"
                }`}
              >
                <span className={`grid size-10 shrink-0 place-items-center rounded-xl ${current ? "bg-bg/15" : "bg-raise"}`}>
                  {w.kind === "local" ? <img src={BRAND} alt="" width={26} height={26} className="shrink-0 rounded-[24%]" /> : <span className="text-[15px] font-bold">{w.bots}</span>}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[15.5px] font-semibold">{w.name}</span>
                  <span className={`block truncate text-[12.5px] ${current ? "text-bg/75" : "text-faint"}`}>
                    {w.kind === "local"
                      ? "every Claude Code session on this computer"
                      : w.source?.type === "manual"
                        ? `${w.bots} bots · made in purrbot`
                        : `${w.bots} bots · ${w.source?.type === "charter" ? "team charter" : w.source?.type === "openbot" ? "OpenBot import" : "team file"} · ${shortPath(w.source?.path)}`}
                  </span>
                </span>
                {current ? (
                  <span className="flex shrink-0 items-center gap-1.5 text-[13px] font-semibold">
                    <Check size={16} /> Signed in
                  </span>
                ) : (
                  <span className="shrink-0 text-[13px] font-medium text-soft opacity-0 transition-opacity group-hover:opacity-100">Switch →</span>
                )}
                {w.kind !== "local" && (
                  <button
                    type="button"
                    aria-label={`Delete ${w.name}`}
                    title="Delete this workspace (its sessions stay on disk)"
                    onClick={async (e) => {
                      e.stopPropagation();
                      await deleteWorkspace(w.id);
                      if (current) switchTo("local");
                      reload();
                    }}
                    className={`grid size-8 shrink-0 place-items-center rounded-md ${current ? "text-bg/70 hover:bg-bg/15 hover:text-bg" : "text-faint hover:bg-raise hover:text-danger"}`}
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            );
          })}
        </div>

        <h3 className="mt-12 text-[18px] font-semibold">Import a team</h3>
        <div className="mt-3 space-y-3 rounded-xl border border-line p-4 text-[14px]">
          <div className="space-y-1.5">
            {(
              [
                ["openbot", "OpenBot import (.zip or openbot-import.json)", "the file we made for OpenBot: agents with instructions, channels with a lead"],
                ["fleet", "Team file (fleet YAML)", "bots with soul, model and folder in one YAML file"],
                ["charter", "Team charter repo", "a repo with teams/<team>.yaml and oracles/<name>/config.yaml; each bot runs in its real body"],
              ] as const
            ).map(([t, label, note]) => (
              <label key={t} className="flex items-start gap-2">
                <input type="radio" checked={type === t} onChange={() => setType(t)} className="mt-1 accent-[#e8892b]" />
                <span>
                  {label}
                  <span className="block text-[12px] text-faint">{note}</span>
                </span>
              </label>
            ))}
          </div>
          <label className="block">
            <span className="text-[12.5px] text-faint">{type === "charter" ? "Charter repo folder" : "File (path, Choose file…, or drop it here)"}</span>
            <span className="mt-1 flex gap-2">
              <input
                value={path}
                onChange={(e) => setPath(e.target.value)}
                onDrop={async (e) => {
                  const f = e.dataTransfer.files[0];
                  if (!f) return;
                  e.preventDefault();
                  const a = await upload(f);
                  setPath(a.path);
                }}
                className="w-full rounded-lg border border-line bg-bg px-3 py-2 font-mono text-[13px] outline-none"
              />
              {type !== "charter" && (
                <>
                  <input
                    ref={filePick}
                    type="file"
                    hidden
                    accept={type === "openbot" ? ".zip,.json" : ".yaml,.yml"}
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (f) setPath((await upload(f)).path);
                      e.target.value = "";
                    }}
                  />
                  <button type="button" onClick={() => filePick.current?.click()} className="shrink-0 rounded-lg border border-line px-3 text-[13px] font-medium hover:bg-side">
                    Choose file…
                  </button>
                </>
              )}
            </span>
          </label>
          {type === "charter" && teams.length > 0 && (
            <label className="block">
              <span className="text-[12.5px] text-faint">Team (one team = one workspace; or all of them)</span>
              <select value={team} onChange={(e) => (setTeam(e.target.value), setPreview(null))} className="mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 text-[14px] outline-none">
                <option value="">All {teams.length} teams</option>
                {teams.map((t) => (
                  <option key={t.name} value={t.name}>
                    {t.name} · {t.members.length} members{t.machine ? ` · ${t.machine}` : ""}{t.session ? ` · session ${t.session}` : ""}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="block">
            <span className="text-[12.5px] text-faint">Workspace name (optional)</span>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder={preview?.name ?? ""} className="mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 outline-none" />
          </label>
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => run(false)} className="rounded-full border border-line px-4 py-1.5 font-medium hover:bg-side disabled:opacity-50">
              Preview
            </button>
            <button type="button" disabled={busy || !preview} onClick={() => run(true)} className="rounded-full bg-ginger-fill px-4 py-1.5 font-semibold text-ginger-ink hover:bg-ginger-hover disabled:opacity-50">
              Import and switch
            </button>
          </div>
          {error && <p className="text-danger">{error}</p>}
          {preview && (
            <div className="text-[13px]">
              <p className="font-medium">
                {preview.name}: {preview.bots.length} bots in {new Set(preview.bots.map((b) => b.team)).size} teams
              </p>
              <ul className="mt-2 max-h-64 overflow-y-auto rounded-lg border border-line">
                {preview.bots.map((b) => (
                  <li key={b.id} className="flex gap-3 border-b border-line/70 px-3 py-1.5 last:border-0">
                    <span className="w-40 shrink-0 truncate font-medium">{b.name}</span>
                    <span className="min-w-0 flex-1 truncate text-faint">{b.team} · {b.model ?? "default"} · {shortPath(b.cwd)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <ResetPanel onDone={() => {
          reload();
          switchTo("local");
        }} />
      </div>
    </div>
  );
}

// Start over: purrbot's own files move to a backup folder; Claude Code sessions and repos stay as they are.
function ResetPanel({ onDone }: { onDone: () => void }) {
  const [what, setWhat] = useState({ workspaces: true, prefs: true, uploads: false });
  const [sure, setSure] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const run = async () => {
    const r = await fetch("/api/reset", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(what) }).then((x) => x.json());
    setResult(r.backup ? `Moved ${r.moved.join(", ")} to ${shortPath(r.backup)}` : "Nothing to reset.");
    setSure(false);
    onDone();
  };
  const item = (k: keyof typeof what, label: string, note: string) => (
    <label className="flex items-start gap-2">
      <input type="checkbox" checked={what[k]} onChange={(e) => setWhat({ ...what, [k]: e.target.checked })} className="mt-1 accent-[#e8892b]" />
      <span>
        {label}
        <span className="block text-[12px] text-faint">{note}</span>
      </span>
    </label>
  );
  return (
    <div className="mt-12">
      <h3 className="text-[18px] font-semibold">Reset purrbot</h3>
      <div className="mt-3 space-y-3 rounded-xl border border-line p-4 text-[14px]">
        {item("workspaces", "Imported workspaces", "~/.config/purrbot/workspaces")}
        {item("prefs", "Settings", "pins, tokens, models, arguments and icons kept on this computer")}
        {item("uploads", "Attached files", "~/.cache/purrbot/uploads")}
        <p className="text-[12.5px] text-soft">
          Files move to ~/.config/purrbot/backups/, nothing is deleted. Claude Code sessions, bot folders and repos are not touched.
        </p>
        {sure ? (
          <div className="flex items-center gap-2">
            <button type="button" onClick={run} className="rounded-full bg-danger px-4 py-1.5 font-semibold text-white hover:opacity-90">
              Yes, reset
            </button>
            <button type="button" onClick={() => setSure(false)} className="rounded-full px-3 py-1.5 text-soft hover:bg-side">
              Cancel
            </button>
          </div>
        ) : (
          <button type="button" onClick={() => setSure(true)} disabled={!Object.values(what).some(Boolean)} className="rounded-full border border-line px-4 py-1.5 font-medium hover:bg-side disabled:opacity-50">
            Reset…
          </button>
        )}
        {result && <p className="text-[13px] text-soft">{result}</p>}
      </div>
    </div>
  );
}

export { titleOf };
