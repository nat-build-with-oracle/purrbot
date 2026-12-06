// A bot's live herdr pane(s) as cards: where it runs, chat or watch, and the attach command.
import { Check, Copy, ExternalLink, MessageSquare, SquareTerminal, X } from "lucide-react";
import { useState } from "react";
import { showHerdr, type HerdrAgent } from "../api";
import { WhereLine, useWhere } from "../ui";
import { NEW_FRAME } from "../look";
import { PURPLE, SERIF } from "./siteParts";

// A bot's live herdr pane(s): where it runs (herdr session › workspace › pane), what it's doing, one click to chat or watch,
// and the command to attach from a terminal.
export function LiveNow({ agents, sessions }: { agents: HerdrAgent[]; sessions: { sessionId: string; summary?: string; firstPrompt?: string }[] }) {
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
  if (NEW_FRAME) {
    const copy = (cmd: string) => navigator.clipboard?.writeText(cmd).then(() => (setCopied(cmd), setTimeout(() => setCopied(""), 1500)));
    return (
      <div className="flex flex-col gap-3">
        {agents.map((a) => {
          const s = sessions.find((x) => x.sessionId === a.sessionId);
          const hs = a.hsession ?? "default";
          const cmd = `herdr --session ${hs}`;
          const w = where[a.cwd ?? ""];
          // the checkout and the herdr workspace (the Classic card's chips) on hover
          const tip = `herdr session ${hs} · workspace ${a.workspace ?? "?"} · pane ${a.pane}${w ? `\n${w.git === false ? "no git" : `⎇ ${w.branch ?? "?"} · wt ${w.worktree ?? "main"}`}` : ""}`;
          const said = opened[a.pane];
          const note = said === "failed" ? "could not open WezTerm" : said === "opened" ? "window opened" : said ? "window raised" : "";
          const title = s?.summary || s?.firstPrompt || a.title || a.sessionId.slice(0, 8);
          const dot = (
            <span className={`relative flex shrink-0 ${PURPLE ? "size-2" : "size-[7px]"}`}>
              {a.status === "working" && <span className={`absolute inline-flex size-full animate-ping rounded-full opacity-60 ${PURPLE ? "bg-[#198154]" : "bg-[#2f8a4c]"} dark:bg-[#5fc48a]`} />}
              <span className={`relative inline-flex size-full rounded-full ${PURPLE ? "bg-[#198154]" : "bg-[#2f8a4c]"} dark:bg-[#5fc48a]`} />
            </span>
          );
          const openTitle = "Open this herdr session in a WezTerm window on this computer (raises it if one is already open)";
          const watchTitle = `Watch herdr pane ${a.pane} live here (the same pane, nothing restarts)`;
          if (PURPLE)
            return (
              <div key={a.pane + a.sessionId} className="flex flex-wrap items-center gap-x-5 gap-y-3 rounded-2xl border border-[#cfe6d9] bg-[#edf6f1] px-5 py-4 dark:border-[#5fc48a]/30 dark:bg-[#5fc48a]/[0.07]">
                <div className="flex min-w-[220px] flex-1 flex-col gap-[5px]">
                  <p className="flex items-center gap-2 text-[11.5px] leading-[14px] font-bold tracking-[0.08em] text-[#198154] uppercase dark:text-[#5fc48a]">
                    {dot} Live now · {a.status}
                  </p>
                  <a href={`#/s/${a.sessionId}`} className="truncate text-[18px] leading-6 font-semibold hover:underline">
                    {title}
                  </a>
                  <p className="truncate font-mono text-[12px] leading-4 text-soft" title={tip}>
                    herdr:{hs} {a.pane} · session {a.sessionId.slice(0, 8)}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <a href={`#/s/${a.sessionId}`} className="flex items-center gap-[7px] rounded-[22px] bg-ink px-4 py-[9px] text-[13px] leading-4 font-bold text-bg hover:opacity-85">
                    <MessageSquare size={14} /> Chat
                  </a>
                  <a href={`#/s/${a.sessionId}?view=terminal`} title={watchTitle} className="flex items-center gap-[7px] rounded-[22px] border border-[#dcddeb] bg-card px-[15px] py-2 text-[13px] leading-4 font-semibold hover:bg-select dark:border-line">
                    <SquareTerminal size={14} /> Watch
                  </a>
                  <span className="flex items-center rounded-[22px] border border-[#dcddeb] bg-card font-mono text-[12px] leading-4 text-soft dark:border-line">
                    <button type="button" onClick={() => void open(a.pane, hs)} title={openTitle} className={`py-2 pl-3 hover:text-ink ${said === "failed" ? "text-danger" : ""}`}>
                      {note || cmd}
                    </button>
                    <button type="button" onClick={() => void copy(cmd)} aria-label="Copy the command" title="Copy the command to paste in a terminal yourself" className="py-2 pr-3 pl-2.5 hover:text-ink">
                      {copied === cmd ? <Check size={13} /> : <Copy size={13} />}
                    </button>
                  </span>
                </div>
              </div>
            );
          return (
            <div key={a.pane + a.sessionId} className="flex flex-col gap-3 rounded-[14px] border border-[#5fc48a59] bg-[#5fc48a0a] px-[18px] py-4">
              <div className="flex min-w-0 items-center gap-2">
                {dot}
                <span className="shrink-0 text-[13px] leading-4 font-medium text-[#2f8a4c] dark:text-[#5fc48a]">Live now · {a.status}</span>
                <span className="min-w-2 flex-1" />
                <span className="truncate font-mono text-[11.5px] leading-[15px] text-faint" title={tip}>
                  herdr {hs} · pane {a.pane} · session {a.sessionId.slice(0, 8)}
                </span>
              </div>
              <a href={`#/s/${a.sessionId}`} className={`${SERIF} text-[17.5px] leading-[26px] hover:underline`}>
                {title}
              </a>
              <div className="flex flex-wrap items-center gap-2">
                <a href={`#/s/${a.sessionId}`} className="flex h-8 items-center rounded-lg bg-ginger-fill px-[13px] text-[13.5px] leading-4 font-medium text-ginger-ink hover:bg-ginger-hover">
                  Chat
                </a>
                <a href={`#/s/${a.sessionId}?view=terminal`} title={watchTitle} className="flex h-8 items-center gap-1.5 rounded-lg border border-select px-3 text-[13.5px] leading-4 hover:bg-raise">
                  <SquareTerminal size={14} strokeWidth={1.7} className="text-ink/85" /> Watch
                </a>
                <span className="min-w-2 flex-1" />
                <span className="flex h-8 items-center rounded-lg bg-raise font-mono text-[12px] leading-4 text-ink/90">
                  <button type="button" onClick={() => void open(a.pane, hs)} title={openTitle} className={`h-full pl-2.5 hover:text-ink ${said === "failed" ? "text-danger" : ""}`}>
                    {note || cmd}
                  </button>
                  <button type="button" onClick={() => void copy(cmd)} aria-label="Copy the command" title="Copy the command to paste in a terminal yourself" className="grid h-full place-items-center pr-2.5 pl-2 text-mute hover:text-ink">
                    {copied === cmd ? <Check size={14} /> : <Copy size={14} strokeWidth={1.7} />}
                  </button>
                </span>
              </div>
            </div>
          );
        })}
      </div>
    );
  }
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
