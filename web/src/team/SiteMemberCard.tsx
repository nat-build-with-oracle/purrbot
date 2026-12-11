// One member as a card in the newer looks, with its repo line and state badge colours.
import { Crown } from "lucide-react";
import { BotAvatar, keyOf, useTint } from "../components/identity";
import { useGithub } from "../components/github";
import { type WsBot } from "../lib/api";
import { coatFor } from "../components/cat";
import { LOOK } from "../lib/look";
import { type Act, type ChatTo, type Live, repoLabel } from "./shared";
import { t } from "../lib/i18n";

// the folder's repo as the Purple card writes it (owner/repo, mono, in the accent); "local only" when it has none
export function RepoLine({ path }: { path: string }) {
  const url = useGithub(path);
  const cls = "min-w-0 truncate font-mono text-[11px] leading-[15px]";
  if (url === undefined) return <span className={`${cls} text-faint`}>&nbsp;</span>;
  if (url === null)
    return (
      <span className={`${cls} text-faint`} title={t("This folder is not a git repository with a GitHub remote, so it exists only on this computer")}>
        {t("local only · not on GitHub")}
      </span>
    );
  return (
    <a href={url} target="_blank" rel="noopener" title={url} className={`${cls} text-[#5132bb] hover:underline dark:text-ginger`}>
      {repoLabel(url)}
    </a>
  );
}

export type Tone = "need" | "work" | "idle" | "rest";
export const STATE: Record<Tone, string> = { need: t("needs you"), work: t("working"), idle: t("awake"), rest: t("asleep") };
// the state badge on the band: Claude look on a dark glass chip (a white one in its light theme), Purple on a white pill
export const C_WORD: Record<Tone, string> = { need: "text-[#b7791f] dark:text-[#f0b35a]", work: "text-[#2f8a4c] dark:text-[#5fc48a]", idle: "text-soft dark:text-[#d6d6d6]", rest: "text-faint dark:text-mute" };
export const C_DOT: Record<Tone, string> = { need: "bg-[#b7791f] dark:bg-[#f0b35a]", work: "animate-pulse bg-[#2f8a4c] dark:bg-[#5fc48a]", idle: "bg-[#2f8a4c] dark:bg-[#5fc48a]", rest: "border-[1.2px] border-faint" };
export const P_WORD: Record<Tone, string> = { need: "border border-[#e8c9a6] text-[#965010] dark:border-[#f0b35a]/40 dark:text-[#f0b35a]", work: "text-ginger", idle: "text-[#198154] dark:text-[#5fc48a]", rest: "text-soft" };
export const P_DOT: Record<Tone, string> = { need: "bg-[#965010] dark:bg-[#f0b35a]", work: "animate-pulse bg-ginger", idle: "bg-[#198154] dark:bg-[#5fc48a]", rest: "bg-[#9a9bad] dark:bg-hint" };

// how much of the cat's colour the Claude look's band takes: the darker the coat, the more (the design: cream 16 %,
// lilac 18 %, blue 28 %), so every band reads about as light
export function bandShare(tint: string) {
  const hex = tint.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  const rgb = hex ? hex.slice(1).map((h) => parseInt(h, 16)) : (tint.match(/\d+(\.\d+)?/g) ?? []).slice(0, 3).map(Number);
  if (rgb.length < 3) return 22;
  const l = (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255;
  return l > 0.6 ? 16 : l > 0.5 ? 18 : l > 0.42 ? 22 : 28;
}

// One member as a card in the newer looks (Paper designs): a band in its cat's colour with the cat, the lead / machine
// badges and its state (the "needs you" badge answers the trust question in one click, as in Classic); then who it is,
// where it runs, and its actions. The GitHub line and the git chips of the Classic card are on the bot page (the band).
export function SiteMemberCard({ b, l, busy, act, chat }: { b: WsBot; l: Live | undefined; busy: string | null; act: Act; chat: ChatTo }) {
  const P = LOOK === "purple";
  const tint = useTint(b.cwd) ?? coatFor(keyOf(b.cwd));
  const awake = Boolean(l?.awake);
  // claude started in its pane but has no session yet: it may wait at a first-run prompt (trust this folder?). A fresh
  // claude that got past it is idle with no session either (no transcript before its first message): herdr's "idle"
  // says it is at the prompt, not at a question (nsmbox, 2026-12-11: 7 idle members all showed "needs you").
  const waiting = awake && !l?.session && Boolean(l?.pane) && l?.status !== "idle";
  const tone: Tone = !awake ? "rest" : waiting || l?.status === "needs you" || l?.status === "blocked" ? "need" : l?.status === "working" ? "work" : "idle";
  const drift = awake && b.session && l?.liveSession && b.session !== l.liveSession;
  const remote = l?.local === false;
  const via = remote ? ` · ${t("goes to the purrbot on @machine", { "@machine": l?.machine ?? "" })}` : "";
  const pane = awake && l?.pane ? `${l.herdr ?? ""} ${P ? "" : `${t("pane")} `}${l.pane}`.trim() : b.session ? `${t("session")} ${b.session}` : "";
  const where = `${l?.machine ?? b.machine ?? t("this machine")}${pane ? ` · ${pane}` : ""}${b.token ? ` · ${b.token}` : ""}`;
  const trust = () => void act(b.id, `bots/${b.id}/trust`);
  const wake = () => void act(b.id, `bots/${b.id}/wake`);
  const sleep = () => void act(b.id, `bots/${b.id}/sleep`);
  const talk = () => void chat(b.cwd, l?.session ?? null, l?.peer);
  const watch = () => l?.session && (l.peer ? window.open(`${l.peer}/#/s/${l.session}?view=terminal`, "_blank", "noopener") : (location.hash = `#/s/${l.session}?view=terminal`));
  const canWatch = awake && Boolean(l?.session && l?.pane);
  const badge = (
    <span
      onClick={(e) => {
        // "needs you" is a button: answer the trust question in one click
        if (waiting) {
          e.preventDefault();
          e.stopPropagation();
          trust();
        }
      }}
      title={waiting ? t("Click: answer Claude Code's 'trust this folder?' with Yes") : undefined}
      className={
        P
          ? `absolute top-2.5 right-2.5 flex items-center sp-gap-5 rounded-full bg-card px-2 py-0.5 text-[11.5px] leading-[15px] font-semibold ${P_WORD[tone]} ${waiting ? "cursor-pointer hover:bg-[#fbf3ea] dark:hover:bg-raise" : ""}`
          : `absolute top-2.5 right-2.5 flex items-center sp-gap-5 rounded-md bg-white/85 px-2 py-0.5 text-[11.5px] leading-[15px] dark:bg-black/35 ${C_WORD[tone]} ${waiting ? "cursor-pointer hover:bg-white dark:hover:bg-black/55" : ""}`
      }
    >
      <span className={`size-1.5 shrink-0 rounded-full ${P ? P_DOT[tone] : C_DOT[tone]}`} />
      {STATE[tone]}
    </span>
  );
  const driftLine = drift && (
    <p className="text-[11.5px] leading-[15px] text-[#b7791f] dark:text-[#f0b35a]" title={t("The charter names one herdr session, the bot runs in another. Fix the charter or move the bot.")}>
      {t("charter says @session, live in @live", { "@session": b.session ?? "", "@live": l?.liveSession ?? "" })}
    </p>
  );
  const tips = {
    chat: t("Talk to it now, one turn at a time (works asleep too)"),
    watch: t("Watch its herdr pane @pane live here (the same pane, nothing restarts)", { "@pane": l?.pane ?? "" }),
    trust: t("Answer Claude Code's 'trust this folder?' with Yes (only if that is the question on screen)"),
    open: t("Open it in its herdr session and keep it running") + via,
    close: t("Close its herdr pane (transcript kept, wake card written)") + via,
    waiting: t("claude started but has no session yet: it is waiting at a first-run prompt (trust this folder?)"),
  };


  const btn = "flex h-7 shrink-0 items-center rounded-[7px] sp-px-11 text-[13px] leading-4 disabled:opacity-50";
  const plain = `${btn} border border-select hover:bg-raise`;
  const primary = `${btn} bg-ginger-fill font-medium text-ginger-ink hover:bg-ginger-hover`;
  const chip = "flex items-center rounded-md bg-white/85 sp-px-7 py-0.5 text-[11.5px] leading-[15px] dark:bg-black/35";
  return (
    <div
      style={{ "--tint": tint, "--band": `${bandShare(tint)}%` } as React.CSSProperties}
      className={`flex min-w-0 flex-col overflow-hidden rounded-[14px] border ${tone === "need" ? "border-[#ecd9b8] dark:border-[#3b3326]" : awake ? "border-raise" : "border-line"} ${awake ? "bg-card" : "bg-card/60"}`}
    >
      <a
        href={`#/wbot/${b.id}`}
        title={t("@name: its page", { "@name": b.name })}
        className={`group relative flex h-[76px] shrink-0 items-center justify-center ${awake ? "bg-[color:color-mix(in_oklab,var(--tint)_var(--band),var(--card))]" : "bg-side dark:bg-field"}`}
      >
        <BotAvatar of={b.cwd} size={44} className={`transition duration-200 group-hover:scale-105 ${awake ? "" : "opacity-45"}`} />
        {(b.chief || remote) && (
          <span className="absolute top-2.5 left-2.5 flex gap-1">
            {b.chief && (
              <span className={`${chip} gap-1 text-ink`}>
                <Crown size={11} className="text-[#b7791f] dark:text-[#f0b35a]" /> {t("Lead")}
              </span>
            )}
            {remote && (
              <span className={`${chip} text-soft dark:text-[#d6d6d6]`} title={t("Open / Close go to the purrbot on that machine")}>
                {t("via")} {l?.machine}
              </span>
            )}
          </span>
        )}
        {badge}
      </a>
      <div className="flex flex-1 flex-col gap-2.5 px-4 pt-3.5 pb-4">
        <div className="flex min-w-0 flex-col sp-gap-3">
          <p className={`truncate text-[15px] leading-[18px] font-medium ${awake ? "" : "text-ink/90"}`}>{b.name}</p>
          {waiting ? (
            <p className="truncate text-[13px] leading-[17px] text-[#b7791f] dark:text-[#f0b35a]" title={tips.waiting}>
              {t("Waiting at a prompt in pane @pane", { "@pane": l?.pane ?? "" })}
            </p>
          ) : (
            <p className="min-h-[17px] truncate text-[13px] leading-[17px] text-mute">{b.title}</p>
          )}
        </div>
        <p className="truncate font-mono text-[11.5px] leading-[15px] text-faint" title={t("machine · herdr session · Claude token")}>
          {where}
        </p>
        {driftLine}
        <div className="mt-auto flex items-center gap-1.5 pt-0.5">
          {waiting && (
            <button type="button" disabled={!!busy} onClick={trust} title={tips.trust} className={primary}>
              {t("Trust folder")}
            </button>
          )}
          {!awake && (
            <button type="button" disabled={!!busy} onClick={wake} title={tips.open} className={primary}>
              {busy === b.id ? "…" : t("Open")}
            </button>
          )}
          <button type="button" onClick={talk} title={tips.chat} className={plain}>
            {t("Chat")}
          </button>
          {canWatch && (
            <button type="button" onClick={watch} title={tips.watch} className={plain}>
              {t("Watch")}
            </button>
          )}
          {awake && (
            <button type="button" disabled={!!busy} onClick={sleep} title={tips.close} className="ml-auto shrink-0 text-[13px] leading-4 text-mute hover:text-ink disabled:opacity-50">
              {busy === b.id ? "…" : t("Close")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
