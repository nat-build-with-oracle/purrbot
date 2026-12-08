import { Segmented, useDismiss } from "./ui";
import { useRef, useState } from "react";
import { Copy, MessagesSquare, Star, TerminalSquare } from "lucide-react";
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
      labelClass="max-sm:sr-only"
      value={view}
      onChange={onChange}
      options={[
        { value: "chat", label: "Chat", icon: <MessagesSquare size={14} /> },
        { value: "terminal", label: "Terminal", icon: <TerminalSquare size={14} />, disabled: !canTerminal },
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
        <h1 className="truncate text-[15px] font-semibold">New chat</h1>
        <p className="truncate text-[12px] text-faint">{cwd ? shortPath(cwd) : "Choose where it runs"}</p>
      </div>
    );
  const id = route.page === "session" ? route.id : "";
  return (
    <div className="flex min-w-0 flex-1 items-center gap-3">
      <BotAvatar of={cwd} size={30} className="shrink-0" />
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-2">
          <h1 className="max-w-[60ch] truncate text-[15px] leading-tight font-semibold" title={titleOf(session)}>{titleOf(session)}</h1>
          <button type="button" onClick={onPin} aria-label={pinned ? "Unpin session" : "Pin session"} title={pinned ? "Unpin" : "Pin"}>
            <Star size={14} className={pinned ? "fill-ginger-fill text-ginger-fill" : "text-faint hover:text-ink"} />
          </button>
          {live && <span className="@max-2xl:hidden"><HerdrBadge agent={live} /></span>}
        </div>
        <div className="flex min-w-0 items-center gap-2 text-[12px] text-faint">
          <button type="button" onClick={() => copy("id", id)} title={`Copy the session id ${id}`} className="font-mono hover:text-ink">
            {copied === "id" ? "copied" : id.slice(0, 8)}
          </button>
          <span>·</span>
          <button type="button" onClick={() => copy("cmd", resumeCommand(cwd, id))} title={`Copy: ${resumeCommand(cwd, id)}`} className="flex items-center gap-1 hover:text-ink">
            {copied === "cmd" ? "copied" : "resume"} <Copy size={10} />
          </button>
          <span>·</span>
          <span className="truncate font-mono" title={cwd}>{cwd.split("/").filter(Boolean).pop()}</span>
        </div>
      </div>
    </div>
  );
}
