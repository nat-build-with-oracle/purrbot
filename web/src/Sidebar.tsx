import { useActions, useMenu } from "./ContextMenu";
import { t } from "./i18n";
import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronRight, Folder, GitBranch, Plus, RefreshCw, Search, Settings, Smartphone } from "lucide-react";
import { type HerdrAgent, type Prefs, type SessionInfo } from "./api";
import { NAV, SEARCH, SETTINGS_ON, SIDEBAR_MAIN, SIDEBAR_REST, isOn, segmentOfHash } from "./nav";
import { Cat } from "./cat";
import { ago } from "./util";
import { type Group, botKeyOf, byWorktree, checkoutLabel, groupByBot, worktreeOf } from "./bots";
import { go, plainFolders, statusOf, titleOf } from "./lib";
import { NavItem, PinButton, Segmented, ArchiveButton } from "./ui";
import { useWorkspace, WorkspaceSwitcher, WorkspaceTree } from "./workspace";
import { BotAvatar } from "./identity";
import { moveFromHerdr } from "./api";
import { backendLabel, changeMachine, hosted, machineWhere } from "./host";
import { BotTree } from "./sidebar/BotTree";
import { SessionFlat } from "./sidebar/SessionFlat";

export { BotTree } from "./sidebar/BotTree";
export { SessionFlat } from "./sidebar/SessionFlat";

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
  onSearch,
  machine = null,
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
  onSearch: () => void;
  machine?: string | null; // the server's machine name (/api/info), when it sends one
}) {
  const menu = useMenu();
  const actions = useActions();
  // which page is open, for the active menu item (#/new, #/newbot, #/workspaces, #/wbot/…, home)
  const [page, setPage] = useState(() => segmentOfHash(location.hash));
  useEffect(() => {
    const f = () => setPage(segmentOfHash(location.hash));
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

  const navRow = (id: (typeof SIDEBAR_REST)[number]) => {
    const n = NAV[id];
    const a = n.add ? NAV[n.add] : null;
    return (
      <NavItem
        key={id}
        icon={<n.Icon size={17} />}
        label={n.label}
        hint={n.hint}
        active={isOn(id, page) || Boolean(n.add && isOn(n.add, page))}
        onClick={() => go(n.route)}
        add={a && n.add ? { label: a.label, onClick: () => go(a.route), active: isOn(n.add, page) } : undefined}
      />
    );
  };

  return (
    <aside className="flex w-[280px] shrink-0 flex-col border-r border-line bg-side">
      <WorkspaceSwitcher />
      <nav className="space-y-0.5 px-3">
        {/* the same rows, groups and order as every other look (nav.ts): New chat, Search, Live board, Office, a rule, the rest */}
        {SIDEBAR_MAIN.flatMap((id, i) => (i === 1 ? ["search" as const, id] : [id])).map((id) => (id === "search" ? (
          <NavItem key="search" icon={<Search size={17} />} label={SEARCH.label} hint={SEARCH.hint} onClick={onSearch} />
        ) : navRow(id)))}
        <div className="mx-2 my-1.5 h-px bg-line" />
        {SIDEBAR_REST.map(navRow)}
      </nav>
      <div className={`mt-2 flex items-center justify-between px-3 text-[12.5px] font-medium text-faint ${ws ? "hidden" : ""}`}>
        <Segmented
          size="sm"
          label={t("Group sessions by")}
          value={mode}
          onChange={setMode}
          options={[
            { value: "bots", label: t("Bots") },
            { value: "folders", label: t("Folders") },
            { value: "sessions", label: t("Sessions") },
          ]}
        />
        <button type="button" onClick={onRefresh} aria-label={t("Refresh sessions")} className="rounded p-1 hover:bg-raise hover:text-ink">
          <RefreshCw size={13} />
        </button>
      </div>
      <div className="px-3 pt-2">
        <label className="flex items-center gap-2 rounded-lg border border-line bg-bg px-2 py-1.5 text-[13px]">
          <Search size={14} className="text-faint" />
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder={t("Filter sessions and folders")}
            className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-faint"
          />
        </label>
      </div>
      <div className="mt-2 min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        {pinnedSessions.length > 0 && !filter && (
          <div className="mb-2 border-b border-line pb-2">
            <p className="px-2 pt-1 pb-1 text-[12px] font-medium text-faint">{t("Pinned")}</p>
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
        {error && <p className="px-3 py-2 text-[13px] text-danger">{t("Could not list sessions: @error", { "@error": error })}</p>}
        {!sessions && !error && <p className="px-3 py-2 text-[13px] text-faint">{t("Loading sessions…")}</p>}
        {!ws && sessions && !groups.length && <p className="px-3 py-2 text-[13px] text-faint">{filter.trim() ? t("No session matches “@q”.", { "@q": filter }) : t("No sessions yet.")}</p>}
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
                        <span className="size-1.5 shrink-0 rounded-full bg-[#4cae6a]" title={t("Live in a herdr pane")} />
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
                    <p className="px-2 py-1 text-[12px] text-faint">{t("+ @n more on the bot page", { "@n": g.sessions.length - 16 })}</p>
                  )}
                  <a
                    href={`#/bot/${encodeURIComponent(mode === "folders" ? botKeyOf(g.folder).key : g.key)}`}
                    className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[12.5px] text-faint hover:bg-raise hover:text-ink"
                  >
                    <ChevronRight size={13} /> {t("Open bot page")}
                  </a>
                  <a
                    href={`#/new?cwd=${encodeURIComponent(g.folder)}`}
                    className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[12.5px] text-faint hover:bg-raise hover:text-ink"
                  >
                    <Plus size={13} /> {t("New chat here")}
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
          {/* the machine line reads the same in every look: its name, then where it is */}
          <p className="flex items-center gap-2 text-soft">
            <span className="size-2 shrink-0 rounded-full bg-[#4cae6a]" />
            <span className="truncate">
              <span className="font-semibold text-ink">{machine ?? backendLabel()}</span> · {machineWhere()}
            </span>
            {/* a hosted copy (ginger/lilac/flame.buildwithoracle.com) talks to the machine picked with ?host= */}
            {hosted && (
              <button type="button" onClick={changeMachine} className="shrink-0 text-faint underline-offset-2 hover:text-ink hover:underline">
                {t("Change")}
              </button>
            )}
          </p>
          <p className="mt-0.5 truncate font-mono" title={gateway ? `Server default: ${gateway}. Turns with "Server env" go there; a Claude token or a folder with its own Claude login goes to Claude.` : "Claude Code login on this computer"}>
            {backendLabel()}
            {gateway ? ` · default ${gateway.includes("z.ai") ? "Z.ai" : gateway}` : " · Claude"}
          </p>
        </div>
        <a href="#/pair" aria-label={NAV.pair.label} title={t("Pair a phone: scan a QR code")} aria-current={page === "pair" ? "page" : undefined} className={`grid size-9 shrink-0 place-items-center rounded-lg hover:bg-raise hover:text-ink ${page === "pair" ? "bg-raise text-ginger" : "text-soft"}`}>
          <Smartphone size={17} />
        </a>
        <a
          href="#/settings"
          aria-label={NAV.settings.label}
          title={NAV.settings.label}
          aria-current={SETTINGS_ON.includes(page) ? "page" : undefined}
          className={`grid size-9 shrink-0 place-items-center rounded-lg hover:bg-raise hover:text-ink ${SETTINGS_ON.includes(page) ? "bg-raise text-ginger" : "text-soft"}`}
        >
          <Settings size={18} />
        </a>
      </footer>
    </aside>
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
