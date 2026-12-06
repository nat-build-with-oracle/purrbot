// The sidebar of a team workspace: its teams and bots, and each bot's sessions.
import { useActions, useMenu } from "../ContextMenu";
import { ChevronDown, Crown, Eye, EyeOff } from "lucide-react";
import { useState } from "react";
import { type HerdrAgent, type SessionInfo } from "../api";
import { BotAvatar } from "../identity";
import { statusOf, titleOf } from "../lib";
import { byWorktree, checkoutLabel } from "../bots";
import { useWhere } from "../ui";
import { ago } from "../util";
import { useWorkspace, tagPrefix } from "./context";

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
