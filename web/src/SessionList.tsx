import { useActions, useMenu } from "./ContextMenu";
import { ChevronRight } from "lucide-react";
import { type HerdrAgent, type Prefs, type SessionInfo } from "./api";
import { Cat } from "./cat";
import { ago, shortPath } from "./util";
import { botKeyOf, worktreeOf } from "./bots";
import { titleOf } from "./lib";
import { HerdrBadge, PinButton } from "./ui";
import { BotAvatar } from "./identity";

export function SessionList({
  className = "mt-4",
  sessions,
  prefs,
  herdr,
  onPin,
}: {
  className?: string;
  sessions: SessionInfo[];
  prefs: Prefs;
  herdr: HerdrAgent[];
  onPin: (kind: "pinnedSessions" | "pinnedFolders", value: string) => void;
}) {
  const menu = useMenu();
  const actions = useActions();
  return (
    <ul className={`${className} divide-y divide-line`}>
      {sessions.map((s) => {
        const a = herdr.find((x) => x.sessionId === s.sessionId);
        return (
          <li key={s.sessionId}>
            <a href={`#/s/${s.sessionId}`} onContextMenu={(e) => menu.open(e, actions.forSession(s))} className="group flex items-center gap-4 rounded-xl px-2 py-3 hover:bg-side">
              <BotAvatar of={s.cwd ?? ""} size={34} live={Boolean(a)} />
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
