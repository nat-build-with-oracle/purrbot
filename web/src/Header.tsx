import { Segmented, useDismiss } from "./ui";
import { useRef, useState } from "react";
import { Check, ChevronDown, Copy, MessageSquare, MessagesSquare, PanelRight, Star, TerminalSquare } from "lucide-react";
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

// ---- the newer looks (Paper designs: b · 03 Conversation, c · 05 Terminal) ----

// the CLI lines a session page offers to copy (purrbot's own commands; see bin/purrbot.ts)
const sh = (x: string) => (/^[\w@%+=:,./-]+$/.test(x) ? x : `'${x.replace(/'/g, "'\\''")}'`);
export function sessionCommands(cwd: string, id: string) {
  const name = cwd.split("/").filter(Boolean).pop() || "<folder>";
  return {
    askShown: `purrbot ask ${name} --session ${id.slice(0, 8)}`,
    ask: `purrbot ask ${sh(cwd)} --session ${id} "<message>"`,
    summon: `purrbot wake ${id}`,
    peek: `purrbot peek ${id}`,
    release: `purrbot sleep ${id}`,
    resume: resumeCommand(cwd, id),
  };
}

function useCopied() {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = async (what: string, text: string) => {
    if (await copyText(text)) {
      setCopied(what);
      setTimeout(() => setCopied((c) => (c === what ? null : c)), 1400);
    }
  };
  return [copied, copy] as const;
}

// Purple: Chat / Terminal as a row of tabs under the header (b · 03 "View tabs")
export function PurpleViewTabs({ view, onChange, canTerminal }: { view: View; onChange: (v: View) => void; canTerminal: boolean }) {
  const tab = (v: View, label: string, icon: React.ReactNode, disabled = false) => (
    <button
      type="button"
      role="tab"
      aria-selected={view === v}
      disabled={disabled}
      onClick={() => onChange(v)}
      className={`flex items-center gap-2 rounded-[22px] px-[15px] py-2 text-[13px] leading-4 disabled:opacity-40 ${view === v ? "bg-ink font-bold text-bg" : "font-medium text-soft hover:text-ink"}`}
    >
      {icon}
      {label}
    </button>
  );
  return (
    <div role="tablist" aria-label="View" className="flex shrink-0 items-center gap-1.5 px-[26px] pt-3.5">
      {tab("chat", "Chat", <MessageSquare size={15} strokeWidth={1.6} />)}
      {tab("terminal", "Terminal", <TerminalSquare size={15} strokeWidth={1.6} />, !canTerminal)}
    </div>
  );
}

// the Claude look: Chat / Terminal as a small segmented control in the top bar (c · 05)
export function ClaudeViewSwitch({ view, onChange, canTerminal }: { view: View; onChange: (v: View) => void; canTerminal: boolean }) {
  const seg = (v: View, label: string, icon: React.ReactNode, disabled = false) => (
    <button
      type="button"
      role="tab"
      aria-selected={view === v}
      disabled={disabled}
      onClick={() => onChange(v)}
      className={`flex items-center gap-[7px] rounded-lg py-[5px] pr-[11px] pl-[9px] text-[13.5px] leading-4 disabled:opacity-40 ${view === v ? "bg-select font-medium text-ink" : "text-soft hover:text-ink"}`}
    >
      {icon}
      {label}
    </button>
  );
  return (
    <div role="tablist" aria-label="View" className="flex shrink-0 gap-0.5 rounded-[10px] bg-line p-[3px] [[data-theme=light]_&]:bg-raise">
      {seg("chat", "Chat", <MessageSquare size={15} strokeWidth={1.4} />)}
      {seg("terminal", "Terminal", <TerminalSquare size={15} strokeWidth={1.4} />, !canTerminal)}
    </div>
  );
}

// the Claude look: the right-hand panel button of the top bar opens the debug panel (what happens behind the page)
export function PanelButton({ open, onClick }: { open: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={open}
      aria-label="Debug: what happens behind the page"
      title="Debug: what happens behind the page"
      onClick={onClick}
      className={`-mr-[7px] grid size-8 shrink-0 place-items-center rounded-lg hover:bg-select ${open ? "bg-select text-ink" : "text-soft hover:text-ink"}`}
    >
      <PanelRight size={18} strokeWidth={1.5} />
    </button>
  );
}

// Purple: the session header's left part, title over its id and the CLI lines to copy (b · 03)
export function PurpleSessionHeading({ id, session, cwd, live, pinned, onPin }: { id: string; session?: SessionInfo; cwd: string; live?: HerdrAgent; pinned: boolean; onPin: () => void }) {
  const [copied, copy] = useCopied();
  const [all, setAll] = useState(false);
  const c = sessionCommands(cwd, id);
  const copyIcon = (what: string, text: string, label: string) => (
    <button type="button" onClick={() => copy(what, text)} title={`${label}: ${text}`} aria-label={label} className="grid size-4 shrink-0 place-items-center text-soft hover:text-ink">
      {copied === what ? <Check size={12} strokeWidth={2.4} /> : <Copy size={12} strokeWidth={2} />}
    </button>
  );
  const chip = (what: string, text: string, label: string) => (
    <button type="button" onClick={() => copy(what, text)} title={text} className="shrink-0 rounded-[7px] border border-[#dcddeb] bg-card px-2.5 py-[5px] text-[12px] leading-4 font-medium text-ink hover:bg-select dark:border-line">
      {copied === what ? "Copied" : label}
    </button>
  );
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div className="flex min-w-0 items-center gap-2">
        <h1 className="truncate text-[19px] leading-6 font-semibold max-sm:text-[17px]" title={titleOf(session)}>
          {titleOf(session)}
        </h1>
        <button type="button" onClick={onPin} aria-label={pinned ? "Unpin session" : "Pin session"} title={pinned ? "Unpin" : "Pin"} className="shrink-0">
          <Star size={15} strokeWidth={1.8} className={pinned ? "fill-ginger text-ginger" : "text-hint hover:text-ink"} />
        </button>
        {live && <HerdrBadge agent={live} />}
      </div>
      {/* on a phone the title is enough: the id and the commands stay on a wider screen (mobile, 2026-12-07) */}
      <div className="flex items-center gap-2 text-[11px] leading-[14px] max-sm:hidden">
        <span className="text-soft">Session</span>
        <span className="font-mono text-ink">{id.slice(0, 8)}</span>
        {copyIcon("id", id, "Copy the session id")}
      </div>
      <div className="flex min-w-0 items-center gap-2 max-sm:hidden">
        <span className="truncate font-mono text-[11px] leading-[14px] text-ink" title={c.ask}>
          {c.askShown}
        </span>
        {copyIcon("ask", c.ask, "Copy the ask command")}
        {chip("wake", c.summon, "Copy wake")}
        {chip("peek", c.peek, "Copy peek")}
      </div>
      <button type="button" onClick={() => setAll(!all)} aria-expanded={all} className="self-start text-[12px] leading-4 font-medium text-[#5132bb] hover:underline max-sm:hidden dark:text-ginger">
        {all ? "⌄ Hide the commands" : "› Show all commands"}
      </button>
      {all && (
        <div className="mt-0.5 grid max-w-[640px] grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 text-[11px] leading-[14px]">
          {(
            [
              ["resume", "Resume in a terminal", c.resume],
              ["ask2", "Ask it one message", c.ask],
              ["summon2", "Wake it: long run in herdr", c.summon],
              ["release", "Put it to sleep (ad hoc)", c.release],
              ["peek2", "Peek at what it does", c.peek],
            ] as const
          ).map(([k, label, cmd]) => (
            <div key={k} className="contents">
              <span className="text-soft">{label}</span>
              <span className="truncate font-mono text-ink" title={cmd}>
                {cmd}
              </span>
              {copyIcon(k, cmd, `Copy: ${label}`)}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// the Claude look: the session title with a menu of its commands (c · 05: "Live ok check ⌄")
export function ClaudeSessionTitle({ id, session, cwd, live, pinned, onPin }: { id: string; session?: SessionInfo; cwd: string; live?: HerdrAgent; pinned: boolean; onPin: () => void }) {
  const [open, setOpen] = useState(false);
  const [copied, copy] = useCopied();
  const box = useRef<HTMLDivElement>(null);
  useDismiss(box, open, () => setOpen(false));
  const c = sessionCommands(cwd, id);
  const item = (key: string, label: string, onClick: () => void, note?: string) => (
    <button key={key} type="button" role="menuitem" onClick={onClick} className="flex w-full items-start gap-2.5 rounded-[9px] px-2.5 py-[7px] text-left hover:bg-select">
      <span className="min-w-0 flex-1">
        <span className="block text-[13.5px] leading-[18px] font-medium text-ink">{copied === key ? "Copied" : label}</span>
        {note && <span className="block truncate font-mono text-[11.5px] leading-4 text-faint">{note}</span>}
      </span>
    </button>
  );
  return (
    <div ref={box} className="relative flex min-w-0 items-center gap-2.5">
      <button type="button" onClick={() => setOpen(!open)} aria-haspopup="menu" aria-expanded={open} className="flex min-w-0 items-center gap-2.5 rounded-lg py-1 pr-1 text-left hover:text-ink">
        <h1 className="truncate text-[16px] leading-5 font-medium" title={titleOf(session)}>
          {titleOf(session)}
        </h1>
        <ChevronDown size={14} strokeWidth={1.5} className={`shrink-0 text-soft transition-transform duration-150 ${open ? "rotate-180" : ""}`} />
      </button>
      {pinned && <Star size={13} className="shrink-0 fill-ginger text-ginger" aria-label="Pinned" />}
      {live && <span className="@max-2xl:hidden"><HerdrBadge agent={live} /></span>}
      {open && (
        <div role="menu" className="absolute top-full left-0 z-40 mt-1.5 w-[320px] rounded-[14px] border border-select bg-[#262626] p-1.5 shadow-[0_14px_36px_rgb(0_0_0/0.5)] [[data-theme=light]_&]:bg-bg [[data-theme=light]_&]:shadow-[0_14px_36px_rgb(0_0_0/0.12)]">
          {item("pin", pinned ? "Unpin" : "Pin", () => (onPin(), setOpen(false)))}
          {item("id", "Copy the session id", () => copy("id", id), id)}
          {item("resume", "Copy: resume in a terminal", () => copy("resume", c.resume), c.resume)}
          {item("ask", "Copy: ask it one message", () => copy("ask", c.ask), c.ask)}
          {item("summon", "Copy wake", () => copy("summon", c.summon), c.summon)}
          {item("peek", "Copy peek", () => copy("peek", c.peek), c.peek)}
        </div>
      )}
    </div>
  );
}
