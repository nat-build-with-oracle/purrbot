// A bot's live herdr pane(s) as cards: where it runs, chat or watch, and the attach command.
import { Check, Copy, SquareTerminal } from "lucide-react";
import { useState } from "react";
import { showHerdr, type HerdrAgent, type SessionInfo } from "../lib/api";
import { useWhere } from "../components/ui";
import { SERIF } from "./siteParts";
import { t } from "../lib/i18n";

// A bot's live herdr pane(s): where it runs (herdr session › workspace › pane), what it's doing, one click to chat or watch,
// and the command to attach from a terminal.
export function LiveNow({ agents, sessions }: { agents: HerdrAgent[]; sessions: Pick<SessionInfo, "sessionId" | "summary" | "firstPrompt">[] }) {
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
  const copy = (cmd: string) => navigator.clipboard?.writeText(cmd).then(() => (setCopied(cmd), setTimeout(() => setCopied(""), 1500)));
  return (
    <div className="flex flex-col gap-3">
      {agents.map((a) => {
        const s = sessions.find((x) => x.sessionId === a.sessionId);
        const hs = a.hsession ?? "default";
        const cmd = `herdr --session ${hs}`;
        const w = where[a.cwd ?? ""];
        // the checkout and the herdr workspace (the Classic card's chips) on hover
        const tip = `${t("herdr session @session · workspace @workspace · pane @pane", {
          "@session": hs,
          "@workspace": a.workspace ?? "?",
          "@pane": a.pane,
        })}${w ? `\n${w.git === false ? t("no git") : `⎇ ${w.branch ?? "?"} · ${t("wt @worktree", { "@worktree": w.worktree ?? "main" })}`}` : ""}`;
        const said = opened[a.pane];
        const note = said === "failed" ? t("could not open WezTerm") : said === "opened" ? t("window opened") : said ? t("window raised") : "";
        const title = s?.summary || s?.firstPrompt || a.title || a.sessionId.slice(0, 8);
        const dot = (
          <span className={`relative flex shrink-0 size-[7px]`}>
            {a.status === "working" && <span className={`absolute inline-flex size-full animate-ping rounded-full opacity-60 bg-[#2f8a4c] dark:bg-[#5fc48a]`} />}
            <span className={`relative inline-flex size-full rounded-full bg-[#2f8a4c] dark:bg-[#5fc48a]`} />
          </span>
        );
        const openTitle = t("Open this herdr session in a WezTerm window on this computer (raises it if one is already open)");
        const watchTitle = t("Watch herdr pane @pane live here (the same pane, nothing restarts)", { "@pane": a.pane });
        return (
          <div key={a.pane + a.sessionId} className="flex flex-col gap-3 rounded-[14px] border border-[#5fc48a59] bg-[#5fc48a0a] px-[18px] py-4">
            <div className="flex min-w-0 items-center gap-2">
              {dot}
              <span className="shrink-0 text-[13px] leading-4 font-medium text-[#2f8a4c] dark:text-[#5fc48a]">{t("Live now")} · {a.status}</span>
              <span className="min-w-2 flex-1" />
              <span className="truncate font-mono text-[11.5px] leading-[15px] text-faint" title={tip}>
                {t("herdr")} {hs} · {t("pane")} {a.pane} · {t("session")} {a.sessionId.slice(0, 8)}
              </span>
            </div>
            <a href={`#/s/${a.sessionId}`} className={`${SERIF} text-[17.5px] leading-[26px] hover:underline`}>
              {title}
            </a>
            <div className="flex flex-wrap items-center gap-2">
              <a href={`#/s/${a.sessionId}`} className="flex h-8 items-center rounded-lg bg-ginger-fill px-[13px] text-[13.5px] leading-4 font-medium text-ginger-ink hover:bg-ginger-hover">
                {t("Chat")}
              </a>
              <a href={`#/s/${a.sessionId}?view=terminal`} title={watchTitle} className="flex h-8 items-center gap-1.5 rounded-lg border border-select px-3 text-[13.5px] leading-4 hover:bg-raise">
                <SquareTerminal size={14} strokeWidth={1.7} className="text-ink/85" /> {t("Watch")}
              </a>
              <span className="min-w-2 flex-1" />
              <span className="flex h-8 items-center rounded-lg bg-raise font-mono text-[12px] leading-4 text-ink/90">
                <button type="button" onClick={() => void open(a.pane, hs)} title={openTitle} className={`h-full pl-2.5 hover:text-ink ${said === "failed" ? "text-danger" : ""}`}>
                  {note || cmd}
                </button>
                <button type="button" onClick={() => void copy(cmd)} aria-label={t("Copy the command")} title={t("Copy the command to paste in a terminal yourself")} className="grid h-full place-items-center pr-2.5 pl-2 text-mute hover:text-ink">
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
