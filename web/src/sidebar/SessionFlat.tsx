// The sidebar's Sessions mode: every session, one row each, by last update or by creation.
import { useActions, useMenu } from "../ContextMenu";
import { type Prefs, type SessionInfo } from "../api";
import { botKeyOf, worktreeOf } from "../bots";
import { titleOf } from "../lib";
import { ArchiveButton, PinButton } from "../ui";
import { ago } from "../util";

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
