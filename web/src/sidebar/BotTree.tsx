// The sidebar's Bots mode: oracles and folders, each repo checkout with its worktrees hanging off a guide line,
// their sessions under them, and the right-click menu for a whole group.
import { useEffect, useRef } from "react";
import { ChevronRight } from "lucide-react";
import { useActions, useMenu } from "../ContextMenu";
import { type HerdrAgent, type Prefs, type SessionInfo, moveFromHerdr } from "../api";
import { type Group, byWorktree, checkoutLabel, isScratchFolder, worktreeOf } from "../bots";
import { BotAvatar } from "../identity";
import { statusOf, titleOf } from "../lib";
import { ArchiveButton, PinButton } from "../ui";
import { ago } from "../util";
import { useWorkspace } from "../workspace";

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
  // demo and temp folders (purrbot's own demo bots, /tmp test runs) fold into one closed group at the end, as on the
  // Bots page: they were a third of the Oracles list on m5 (demo-pane-oracle, hang-probe-two-oracle ..., 2026-12-07).
  // A pinned one, a live one, the open one and anything a filter finds stay where they were.
  const scratchOf = (g: Group) =>
    isScratchFolder(g.folder) && !prefs.pinnedFolders.includes(g.key) && !g.sessions.some((s) => liveIds.has(s.sessionId) || s.sessionId === activeId);
  const real = filter ? groups : groups.filter((g) => !scratchOf(g));
  const scratch = filter ? [] : groups.filter(scratchOf);
  const scratchOpen = open["::scratch"] ?? false;
  const renderGroup = (g: Group, gi: number, list: Group[], quiet = false) => {
        const header = !quiet && (gi === 0 || list[gi - 1].kind !== g.kind);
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
  };
  return (
    <div className="text-[13px]">
      {real.map((g, gi) => renderGroup(g, gi, real))}
      {scratch.length > 0 && (
        <>
          <button
            type="button"
            onClick={() => setOpen({ ...open, "::scratch": !scratchOpen })}
            aria-expanded={scratchOpen}
            className="mt-4 flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-left text-[11.5px] font-semibold tracking-[0.04em] text-faint uppercase hover:bg-raise hover:text-ink"
          >
            <ChevronRight size={12} className={`shrink-0 transition-transform ${scratchOpen ? "rotate-90" : ""}`} />
            Tests and demos
            <span className="font-normal tabular">{scratch.length}</span>
          </button>
          {scratchOpen && scratch.map((g, gi) => renderGroup(g, gi, scratch, true))}
        </>
      )}
    </div>
  );
}
