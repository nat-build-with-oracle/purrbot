import { useActions, useMenu } from "./ContextMenu";
import { useEffect, useMemo, useRef, useState } from "react";
import { BotMessageSquare, ChevronRight, Folder, GitBranch, MessagesSquare, Plus, RefreshCw, Search, SquarePen, LayoutGrid, Settings, Users, Server, MessageCircle, ListTodo, HardDrive } from "lucide-react";
import { type HerdrAgent, type Prefs, type SessionInfo } from "./api";
import { Cat } from "./cat";
import { ago } from "./util";
import { type Group, botKeyOf, byWorktree, checkoutLabel, groupByBot, worktreeOf } from "./bots";
import { go, plainFolders, statusOf, titleOf } from "./lib";
import { NavItem, PinButton, Segmented, ArchiveButton } from "./ui";
import { useWorkspace, WorkspaceSwitcher, WorkspaceTree } from "./workspace";
import { BotAvatar } from "./identity";
import { moveFromHerdr } from "./api";
import { backendLabel, hosted, setBackend } from "./host";

export function Sidebar({
  wsActiveBot = null,
  sessions,
  error,
  activeId,
  onRefresh,
  gateway,
  prefs,
  herdr,
  working = [],
  waiting = [],
  onPin,
}: {
  wsActiveBot?: string | null;
  sessions: SessionInfo[] | null;
  error: string | null;
  activeId: string | null;
  onRefresh: () => void;
  gateway: string | null;
  prefs: Prefs;
  herdr: HerdrAgent[];
  working?: string[];
  waiting?: string[];
  onPin: (kind: "pinnedSessions" | "pinnedFolders", value: string) => void;
}) {
  const menu = useMenu();
  const actions = useActions();
  // which page is open, for the active menu item (#/new, #/newbot, #/workspaces, #/wbot/…, home)
  const [page, setPage] = useState(() => location.hash.replace(/^#\/?/, "").split(/[/?]/)[0]);
  useEffect(() => {
    const f = () => setPage(location.hash.replace(/^#\/?/, "").split(/[/?]/)[0]);
    window.addEventListener("hashchange", f);
    return () => window.removeEventListener("hashchange", f);
  }, []);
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
  const { ws } = useWorkspace();
  // every workspace has a Team page (a hand-made one too: its herdr session is named after it)
  const teamCharter = Boolean(ws);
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
      <WorkspaceSwitcher />
      <nav className="space-y-0.5 px-3">
        <NavItem icon={<SquarePen size={17} />} label="New session" active={page === "new"} onClick={() => go("/new")} />
        <NavItem icon={<BotMessageSquare size={17} />} label="New bot" active={page === "newbot"} onClick={() => go("/newbot")} />
        <NavItem icon={<MessagesSquare size={17} />} label="Bots" active={page === "" || page === "bot" || page === "wbot"} onClick={() => go("/")} />
        {teamCharter && <NavItem icon={<Users size={17} />} label="Team" active={page === "team"} onClick={() => go("/team")} />}
        {teamCharter && <NavItem icon={<MessageCircle size={17} />} label="Rooms" active={page === "rooms"} onClick={() => go("/rooms")} />}
        {teamCharter && <NavItem icon={<ListTodo size={17} />} label="Tasks" active={page === "tasks"} onClick={() => go("/tasks")} />}
        <NavItem icon={<Server size={17} />} label="herdr sessions" active={page === "herdr"} onClick={() => go("/herdr")} />
        <NavItem icon={<LayoutGrid size={17} />} label="Workspaces" active={page === "workspaces"} onClick={() => go("/workspaces")} />
        <NavItem icon={<HardDrive size={17} />} label="Your data" active={page === "data"} onClick={() => go("/data")} />
      </nav>
      <div className={`mt-2 flex items-center justify-between px-3 text-[12.5px] font-medium text-faint ${ws ? "hidden" : ""}`}>
        <Segmented
          size="sm"
          label="Group sessions by"
          value={mode}
          onChange={setMode}
          options={[
            { value: "bots", label: "Bots" },
            { value: "folders", label: "Folders" },
            { value: "sessions", label: "Sessions" },
          ]}
        />
        <button type="button" onClick={onRefresh} aria-label="Refresh sessions" className="rounded p-1 hover:bg-raise hover:text-ink">
          <RefreshCw size={13} />
        </button>
      </div>
      <div className="px-3 pt-2">
        <label className="flex items-center gap-2 rounded-lg border border-line bg-bg px-2 py-1.5 text-[13px]">
          <Search size={14} className="text-faint" />
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter sessions and folders"
            className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-faint"
          />
        </label>
      </div>
      <div className="mt-2 min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        {pinnedSessions.length > 0 && !filter && (
          <div className="mb-2 border-b border-line pb-2">
            <p className="px-2 pt-1 pb-1 text-[12px] font-medium text-faint">Pinned</p>
            {pinnedSessions.map((s) => (
              <a
                key={s.sessionId}
                href={`#/s/${s.sessionId}`}
        onContextMenu={(e) => menu.open(e, actions.forSession(s))}
                className={`group flex items-center gap-2 rounded-lg px-2 py-1.5 text-[13px] ${
                  s.sessionId === activeId ? "bg-raise font-medium text-ink" : "text-soft hover:bg-raise hover:text-ink"
                }`}
              >
                <BotAvatar of={s.cwd ?? ""} size={18} live={liveIds.has(s.sessionId)} />
                <span className="min-w-0 flex-1 truncate">{titleOf(s)}</span>
                {s.engine === "omp" && <span className="shrink-0 rounded bg-side px-1 font-mono text-[10px] text-soft">omp</span>}
                <PinButton on label="session" onClick={() => onPin("pinnedSessions", s.sessionId)} />
              </a>
            ))}
          </div>
        )}
        {error && <p className="px-3 py-2 text-[13px] text-danger">Could not list sessions: {error}</p>}
        {!sessions && !error && <p className="px-3 py-2 text-[13px] text-faint">Loading sessions…</p>}
        {!ws && sessions && !groups.length && <p className="px-3 py-2 text-[13px] text-faint">No session matches “{filter}”.</p>}
        {ws ? (
          <WorkspaceTree sessions={sessions ?? []} herdr={herdr} filter={filter} activeBot={wsActiveBot} activeSession={activeId} archived={prefs.archivedSessions ?? []} working={working} waiting={waiting} />
        ) : mode === "sessions" ? (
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
                {g.kind === "oracle" ? <BotAvatar of={g.key} size={16} /> : <Folder size={15} className="shrink-0 text-soft" />}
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
        onContextMenu={(e) => menu.open(e, actions.forSession(s))}
                      className={`group flex items-center gap-2 rounded-lg px-2 py-1.5 text-[13px] ${
                        s.sessionId === activeId ? "bg-raise font-medium text-ink" : "text-soft hover:bg-raise hover:text-ink"
                      }`}
                    >
                      {liveIds.has(s.sessionId) && (
                        <span className="size-1.5 shrink-0 rounded-full bg-[#4cae6a]" title="Live in a herdr pane" />
                      )}
                      <span className="min-w-0 flex-1 truncate">{titleOf(s)}</span>
                {s.engine === "omp" && <span className="shrink-0 rounded bg-side px-1 font-mono text-[10px] text-soft">omp</span>}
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
      <footer className="flex shrink-0 items-center gap-2 border-t border-line py-2.5 pr-3 pl-5 text-[12px] text-faint">
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 font-medium text-soft">
            <span className="size-2 rounded-full bg-[#4cae6a]" /> {hosted ? "Connected" : "Local on this computer"}
            {/* a hosted copy (a/b/c.buildwithoracle.com) talks to the machine picked with ?host= */}
            {hosted && (
              <button type="button" onClick={() => (setBackend(null), location.reload())} className="font-normal text-faint underline-offset-2 hover:text-ink hover:underline">
                Change machine
              </button>
            )}
          </p>
          <p className="mt-0.5 truncate font-mono" title={gateway ? `Server default: ${gateway}. Turns with "Server env" go there; a Claude token or a folder with its own Claude login goes to Claude.` : "Claude Code login on this computer"}>
            {backendLabel()}
            {gateway ? ` · default ${gateway.includes("z.ai") ? "Z.ai" : gateway}` : " · Claude"}
          </p>
        </div>
        <a
          href="#/settings"
          aria-label="Settings"
          title="Settings"
          className="grid size-9 shrink-0 place-items-center rounded-lg text-soft hover:bg-raise hover:text-ink"
        >
          <Settings size={18} />
        </a>
      </footer>
    </aside>
  );
}

export function BotTree({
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
  const menu = useMenu();
  const actions = useActions();
  const { list: wsList } = useWorkspace();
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
        onContextMenu={(e) => menu.open(e, actions.forSession(s))}
        className={`group flex items-center gap-2 rounded-md py-1 pr-2 text-[12.5px] ${indent} ${
          s.sessionId === activeId ? "bg-raise font-medium text-ink" : "text-soft hover:bg-raise hover:text-ink"
        }`}
      >
        <span className={liveIds.has(s.sessionId) ? "size-2 shrink-0 rounded-full bg-[#3fae5f]" : "size-2 shrink-0 rounded-full border-[1.5px] border-[color-mix(in_oklab,var(--ink)_38%,transparent)]"} />
        <span className="min-w-0 flex-1 truncate">{titleOf(s)}</span>
                {s.engine === "omp" && <span className="shrink-0 rounded bg-side px-1 font-mono text-[10px] text-soft">omp</span>}
        <ArchiveButton id={s.sessionId} />
<PinButton on={prefs.pinnedSessions.includes(s.sessionId)} label="session" onClick={() => onPin("pinnedSessions", s.sessionId)} />
        <span className="shrink-0 text-[11px] text-faint tabular">{ago(s.lastModified)}</span>
      </a>
    ));
  return (
    <div className="text-[13px]">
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
        const odd = branch && !/^(main|master|HEAD)$/.test(branch) ? branch : null; // only say the branch when it is unusual
        const name = g.kind === "oracle" ? g.name.replace(/ Oracle$/, "").toLowerCase().replace(/ /g, "-") + "-oracle" : g.name;
        return (
          <div key={g.key}>
            {header && (
              <p className={`px-2 pb-1.5 text-[11.5px] font-semibold tracking-[0.04em] text-faint uppercase ${gi === 0 ? "pt-1" : "pt-5"}`}>
                {g.kind === "oracle" ? "Oracles" : "Folders"}
              </p>
            )}
            <div
              ref={rootHere ? here : undefined}
              className={`group flex cursor-pointer items-center gap-2 rounded-md py-1 pr-2 pl-2 ${rootHere ? HERE : "hover:bg-raise"}`}
              onClick={() => setOpen({ ...open, [k]: !isOpen })}
              onContextMenu={(e) => {
                // the whole group (checkout + worktrees) out of herdr in one go
                const ids = new Set(g.sessions.map((x) => x.sessionId));
                const live = herdr.filter((a) => ids.has(a.sessionId) && a.status !== "working");
                const teams = wsList.filter((w) => w.kind === "team");
                const add = async (wsId: string) => {
                  const r = await fetch(`/api/workspaces/${wsId}/add`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ cwd: g.folder }) });
                  const b = await r.json();
                  alert(r.ok ? `${b.name} is now a bot of ${teams.find((w) => w.id === wsId)?.name ?? wsId}.` : (b.error ?? `HTTP ${r.status}`));
                };
                menu.open(e, [
                  { label: "Open bot page", onSelect: () => (location.hash = `#/bot/${encodeURIComponent(g.key)}`) },
                  ...(g.folder
                    ? [
                        "sep" as const,
                        ...teams.map((w) => ({ label: `Add to ${w.name}`, hint: "workspace", onSelect: () => add(w.id) })),
                        {
                          label: "Add to a new workspace…",
                          onSelect: async () => {
                            const name = await menu.ask("New workspace", "");
                            if (!name) return;
                            const r = await fetch("/api/workspaces/new", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) });
                            const w = await r.json();
                            if (!r.ok) return alert(w.error ?? `HTTP ${r.status}`);
                            await add(w.id);
                          },
                        },
                      ]
                    : []),
                  ...(live.length
                    ? [
                        "sep" as const,
                        {
                          label: `Move ${live.length} from herdr`,
                          hint: [...new Set(live.map((a) => a.hsession ?? ""))].join(", "),
                          onSelect: () =>
                            moveFromHerdr(live.map((a) => a.sessionId)).then((r) =>
                              alert(
                                `${r.moved.length} moved into purrbot (same sessions, they continue here)` +
                                  (r.filed?.length ? `\n${r.filed.length} filed under team bots: ${[...new Set(r.filed.map((f) => `${f.name} (${f.workspace})`))].join(", ")}` : "") +
                                  (r.skipped.length ? `\n${r.skipped.length} left in herdr:\n${r.skipped.map((x) => x.reason).join("\n")}` : ""),
                              ),
                            ),
                        },
                      ]
                    : []),
                ]);
              }}
              title={`${g.folder}${branch ? ` · ${branch}` : ""} · ${st.label}`}
            >
              <BotAvatar of={g.folder} size={20} live={st.label !== "not running"} />
              <a
                href={`#/bot/${encodeURIComponent(g.key)}`}
                onClick={(e) => e.stopPropagation()}
                className={`min-w-0 flex-1 truncate ${g.key === activeBot ? "font-semibold" : ""}`}
              >
                {name}
                {odd && <span className="ml-1.5 font-mono text-[11px] font-normal text-faint">{odd}</span>}
              </a>
              <PinButton on={prefs.pinnedFolders.includes(g.key)} label="bot" onClick={() => onPin("pinnedFolders", g.key)} />
              {root && <span className={`text-[11px] tabular ${rootHere ? "" : "text-faint"}`}>{root.sessions.length}</span>}
            </div>
            {isOpen && root && sessionRows(root.sessions, "pl-9")}
            {trees.length > 0 && (
              // worktrees hang off a thin guide line under the avatar, the way a tree does without text art
              <div className="ml-[17px] border-l border-line pl-1.5">
                {trees.map((t) => {
                  const tk = `${g.key}::${t.worktree}`;
                  const tOpen = open[tk] ?? Boolean(filter || t.sessions.some((s) => s.sessionId === activeId));
                  const ts = statusOf(t.sessions, herdr);
                  const wtHere = g.key === activeBot && activeWt === t.worktree;
                  return (
                    <div key={tk}>
                      <div
                        ref={wtHere ? here : undefined}
                        className={`flex cursor-pointer items-center gap-2 rounded-md py-1 pr-2 pl-2 ${wtHere ? HERE : "hover:bg-raise"}`}
                        onClick={() => setOpen({ ...open, [tk]: !tOpen })}
                        title={`${t.worktree}\n${t.sessions[0].cwd} · ${ts.label}`}
                      >
                        <span title={ts.label} className={ts.label === "not running" ? "size-2 shrink-0 rounded-full border-[1.5px] border-[color-mix(in_oklab,var(--ink)_38%,transparent)]" : "size-2 shrink-0 rounded-full bg-[#3fae5f]"} />
                        <span className={`min-w-0 flex-1 truncate text-[12.5px] ${wtHere ? "" : "text-soft"}`}>{checkoutLabel(t.worktree, t.sessions, name.replace(/-oracle$/, ""))}</span>
                        <span className={`text-[11px] tabular ${wtHere ? "" : "text-faint"}`}>{t.sessions.length}</span>
                      </div>
                      {tOpen && sessionRows(t.sessions, "pl-6")}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// "agy-quota-router-nexus-27nov-fri2026" -> "agy-quota-router": drop the oracle-and-date tail and a "worktree-" lead
// that every worktree of one repo shares, so the part that differs is what fits.
function shortWorktree(slug: string, owner = "") {
  const cut = owner ? slug.replace(new RegExp(`-${owner.replace(/[^a-z0-9-]/g, "")}(-.*)?$`), "") : slug;
  return (
    cut
      .replace(/^worktree-/, "")
      .replace(/-[a-z]+-\d{1,2}[a-z]{3}(-[a-z]{3}\d{4})?$/, "")
      .replace(/-\d{4}-?\d{2}-?\d{2}$/, "") || slug
  );
}

// Sessions mode: every session, one row each, by last update or by creation; each row says both times.
export function SessionFlat({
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
  const menu = useMenu();
  const actions = useActions();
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
        onContextMenu={(e) => menu.open(e, actions.forSession(s))}
            className={`group block rounded-md px-2 py-1.5 ${s.sessionId === activeId ? "bg-ink text-bg" : "hover:bg-raise"}`}
          >
            <span className="flex items-center gap-2">
              {liveIds.has(s.sessionId) && <span className="size-1.5 shrink-0 rounded-full bg-[#4cae6a]" title="Live in a herdr pane" />}
              <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{titleOf(s)}</span>
              <ArchiveButton id={s.sessionId} />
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
