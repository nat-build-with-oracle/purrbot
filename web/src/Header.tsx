import { Segmented } from "./ui";
import { useState } from "react";
import { Copy, GitFork, LayoutGrid, MessagesSquare, Star, TerminalSquare } from "lucide-react";
import { type HerdrAgent, type SessionInfo } from "./api";
import { Cat } from "./cat";
import { copyText, resumeCommand, shortPath } from "./util";
import { type Route, type View, titleOf } from "./lib";
import { HerdrBadge } from "./ui";
import { BotAvatar } from "./identity";

export function ViewSwitch({ view, onChange, canTerminal }: { view: View; onChange: (v: View) => void; canTerminal: boolean }) {
  return (
    <Segmented
      label="View"
      value={view}
      onChange={onChange}
      options={[
        { value: "chat", label: "Chat", icon: <MessagesSquare size={14} /> },
        { value: "terminal", label: "Terminal", icon: <TerminalSquare size={14} />, disabled: !canTerminal },
        { value: "herdr", label: "herdr", icon: <LayoutGrid size={14} /> },
      ]}
    />
  );
}

export function SessionHeading({
  route,
  session,
  cwd,
  live,
  pinned,
  onPin,
  onFork,
  onHerdr,
  herdrLive = false,
}: {
  route: Route;
  session?: SessionInfo;
  cwd: string;
  live?: HerdrAgent;
  pinned: boolean;
  onPin: () => void;
  onFork?: () => void;
  onHerdr?: () => void;
  herdrLive?: boolean;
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
    <div className="flex min-w-0 flex-1 items-center gap-3">
      <BotAvatar of={cwd} size={30} className="shrink-0" />
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-2">
          <h1 className="truncate text-[15px] leading-tight font-semibold">{titleOf(session)}</h1>
          <button type="button" onClick={onPin} aria-label={pinned ? "Unpin session" : "Pin session"} title={pinned ? "Unpin" : "Pin"}>
            <Star size={14} className={pinned ? "fill-ginger-fill text-ginger-fill" : "text-faint hover:text-ink"} />
          </button>
          {onFork && (
            <button
              type="button"
              onClick={onFork}
              className="flex shrink-0 items-center gap-1 rounded-md border border-line px-1.5 py-0.5 text-[11.5px] text-soft hover:border-ink/30 hover:text-ink"
              title="Fork: copy this conversation into a new session that continues here (works even when this one is locked elsewhere)"
            >
              <GitFork size={12} /> Fork
            </button>
          )}
          {onHerdr && (
            <button
              type="button"
              onClick={onHerdr}
              className="flex shrink-0 items-center gap-1 rounded-md border border-line px-1.5 py-0.5 text-[11.5px] text-soft hover:border-ink/30 hover:text-ink"
              title={herdrLive ? "Open this session's herdr pane in a WezTerm window" : "Fork this session into a new herdr workspace (long run, stays open) and open it in WezTerm; this one stays here"}
            >
              <TerminalSquare size={12} /> {herdrLive ? "Open in herdr" : "Run in herdr"}
            </button>
          )}
          {live && <span className="@max-2xl:hidden"><HerdrBadge agent={live} /></span>}
        </div>
        <div className="flex min-w-0 items-center gap-3 text-[12px] text-faint">
          <button type="button" onClick={() => copy("id", id)} className="flex items-center gap-1 font-mono hover:text-ink">
            {copied === "id" ? "copied" : id.slice(0, 8)} <Copy size={11} />
          </button>
          <button
            type="button"
            onClick={() => copy("cmd", resumeCommand(cwd, id))}
            className="flex min-w-0 items-center gap-1 truncate font-mono hover:text-ink @max-3xl:hidden"
            title={resumeCommand(cwd, id)}
          >
            <span className="truncate">{copied === "cmd" ? "copied" : `claude --resume ${id.slice(0, 8)}…`}</span>
            <Copy size={11} className="shrink-0" />
          </button>
          <span className="truncate @max-4xl:hidden">{shortPath(cwd)}</span>
        </div>
      </div>
    </div>
  );
}
