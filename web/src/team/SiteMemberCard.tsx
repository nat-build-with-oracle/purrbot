// One member as a card in the newer looks, with its repo line and state badge colours.
import { Crown, Moon } from "lucide-react";
import { BotAvatar, keyOf, useTint } from "../identity";
import { useGithub } from "../github";
import { type WsBot } from "../api";
import { coatFor } from "../cat";
import { LOOK } from "../look";
import { type Act, type ChatTo, CrownFill, type Live, repoLabel } from "./shared";

// the folder's repo as the Purple card writes it (owner/repo, mono, in the accent); "local only" when it has none
export function RepoLine({ path }: { path: string }) {
  const url = useGithub(path);
  const cls = "min-w-0 truncate font-mono text-[11px] leading-[15px]";
  if (url === undefined) return <span className={`${cls} text-faint`}>&nbsp;</span>;
  if (url === null)
    return (
      <span className={`${cls} text-faint`} title="This folder is not a git repository with a GitHub remote, so it exists only on this computer">
        local only · not on GitHub
      </span>
    );
  return (
    <a href={url} target="_blank" rel="noopener" title={url} className={`${cls} text-[#5132bb] hover:underline dark:text-ginger`}>
      {repoLabel(url)}
    </a>
  );
}

export type Tone = "need" | "work" | "idle" | "rest";
export const STATE: Record<Tone, string> = { need: "needs you", work: "working", idle: "awake", rest: "asleep" };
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
  // claude started in its pane but has no session yet: it waits at a first-run prompt (trust this folder?)
  const waiting = awake && !l?.session && Boolean(l?.pane);
  const tone: Tone = !awake ? "rest" : waiting || l?.status === "needs you" || l?.status === "blocked" ? "need" : l?.status === "working" ? "work" : "idle";
  const drift = awake && b.session && l?.liveSession && b.session !== l.liveSession;
  const remote = l?.local === false;
  const via = remote ? ` · goes to the purrbot on ${l?.machine}` : "";
  const pane = awake && l?.pane ? `${l.herdr ?? ""} ${P ? "" : "pane "}${l.pane}`.trim() : b.session ? `session ${b.session}` : "";
  const where = `${l?.machine ?? b.machine ?? "this machine"}${pane ? ` · ${pane}` : ""}${b.token ? ` · ${b.token}` : ""}`;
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
      title={waiting ? "Click: answer Claude Code's 'trust this folder?' with Yes" : undefined}
      className={
        P
          ? `absolute top-2.5 right-2.5 flex items-center gap-[5px] rounded-full bg-card px-2 py-0.5 text-[11.5px] leading-[15px] font-semibold ${P_WORD[tone]} ${waiting ? "cursor-pointer hover:bg-[#fbf3ea] dark:hover:bg-raise" : ""}`
          : `absolute top-2.5 right-2.5 flex items-center gap-[5px] rounded-md bg-white/85 px-2 py-0.5 text-[11.5px] leading-[15px] dark:bg-black/35 ${C_WORD[tone]} ${waiting ? "cursor-pointer hover:bg-white dark:hover:bg-black/55" : ""}`
      }
    >
      <span className={`size-1.5 shrink-0 rounded-full ${P ? P_DOT[tone] : C_DOT[tone]}`} />
      {STATE[tone]}
    </span>
  );
  const driftLine = drift && (
    <p className="text-[11.5px] leading-[15px] text-[#b7791f] dark:text-[#f0b35a]" title="The charter names one herdr session, the bot runs in another. Fix the charter or move the bot.">
      charter says {b.session}, live in {l?.liveSession}
    </p>
  );
  const tips = {
    chat: "Talk to it now, one turn at a time (works asleep too)",
    watch: `Watch its herdr pane ${l?.pane ?? ""} live here (the same pane, nothing restarts)`,
    trust: "Answer Claude Code's 'trust this folder?' with Yes (only if that is the question on screen)",
    open: `Open it in its herdr session and keep it running${via}`,
    close: `Close its herdr pane (transcript kept, wake card written)${via}`,
    waiting: "claude started but has no session yet: it is waiting at a first-run prompt (trust this folder?)",
  };

  if (P) {
    const btn = "shrink-0 rounded-[9px] border px-[9px] py-[5px] text-[12.5px] leading-4 disabled:opacity-50";
    const plain = `${btn} border-[#dcddeb] font-semibold hover:bg-select dark:border-line`;
    return (
      <div style={{ "--tint": tint } as React.CSSProperties} className="flex min-w-0 flex-col overflow-hidden rounded-[20px] border border-line bg-card">
        <a
          href={`#/wbot/${b.id}`}
          title={`${b.name}: its page`}
          className={`group relative flex h-20 shrink-0 items-center justify-center ${awake ? "bg-[color:color-mix(in_oklab,var(--tint)_12%,var(--card))] dark:bg-[color:color-mix(in_oklab,var(--tint)_22%,var(--card))]" : "bg-[#f3f2f7] dark:bg-[#262a39]"}`}
        >
          <BotAvatar of={b.cwd} size={54} className="transition duration-200 group-hover:scale-105" />
          {b.chief && (
            <span className="absolute top-2.5 left-2.5 flex items-center gap-1 rounded-full bg-card px-2 py-0.5 text-[11.5px] leading-[15px] font-bold text-ginger">
              <CrownFill /> Lead
            </span>
          )}
          {badge}
        </a>
        <div className="flex flex-1 flex-col gap-1 px-4 pt-3.5 pb-4">
          <p className="truncate text-[16px] leading-5 font-semibold">{b.name}</p>
          <p className="min-h-4 truncate text-[12.5px] leading-4 text-soft">{b.title}</p>
          <div className="flex min-w-0 pt-1">
            <RepoLine path={b.cwd} />
          </div>
          {waiting ? (
            <p className="truncate text-[12px] leading-[15px] font-medium text-[#965010] dark:text-[#f0b35a]" title={tips.waiting}>
              waiting at a prompt, pane {l?.pane}
            </p>
          ) : (
            <p className="truncate font-mono text-[11px] leading-[15px] text-soft" title="machine · herdr session · Claude token">
              {where}
            </p>
          )}
          {driftLine}
          <div className="mt-auto flex flex-wrap gap-1.5 pt-2.5">
            <button type="button" onClick={talk} title={tips.chat} className={plain}>
              Chat
            </button>
            {canWatch && (
              <button type="button" onClick={watch} title={tips.watch} className={plain}>
                Watch
              </button>
            )}
            {waiting && (
              <button type="button" disabled={!!busy} onClick={trust} title={tips.trust} className={`${btn} border-[#e8c9a6] bg-[#fbf3ea] font-semibold text-[#965010] hover:bg-[#f7e9da] dark:border-[#f0b35a]/40 dark:bg-[#f0b35a]/12 dark:text-[#f0b35a]`}>
                Trust folder
              </button>
            )}
            {/* a card waiting at a prompt has no room for three words: its Close is the moon alone */}
            {awake ? (
              waiting ? (
                <button type="button" disabled={!!busy} onClick={sleep} title={tips.close} aria-label="Close" className={`${plain} px-[7px]`}>
                  {busy === b.id ? "…" : <Moon size={13} className="my-px" />}
                </button>
              ) : (
                <button type="button" disabled={!!busy} onClick={sleep} title={tips.close} className={plain}>
                  {busy === b.id ? "…" : "Close"}
                </button>
              )
            ) : (
              <button type="button" disabled={!!busy} onClick={wake} title={tips.open} className={`${btn} border-[#d7f36a] bg-[#d7f36a] font-bold text-[#263409] hover:bg-[#cbe955]`}>
                {busy === b.id ? "…" : "Open"}
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  const btn = "flex h-7 shrink-0 items-center rounded-[7px] px-[11px] text-[13px] leading-4 disabled:opacity-50";
  const plain = `${btn} border border-select hover:bg-raise`;
  const primary = `${btn} bg-ginger-fill font-medium text-ginger-ink hover:bg-ginger-hover`;
  const chip = "flex items-center rounded-md bg-white/85 px-[7px] py-0.5 text-[11.5px] leading-[15px] dark:bg-black/35";
  return (
    <div
      style={{ "--tint": tint, "--band": `${bandShare(tint)}%` } as React.CSSProperties}
      className={`flex min-w-0 flex-col overflow-hidden rounded-[14px] border ${tone === "need" ? "border-[#ecd9b8] dark:border-[#3b3326]" : awake ? "border-raise" : "border-line"} ${awake ? "bg-card" : "bg-card/60"}`}
    >
      <a
        href={`#/wbot/${b.id}`}
        title={`${b.name}: its page`}
        className={`group relative flex h-[76px] shrink-0 items-center justify-center ${awake ? "bg-[color:color-mix(in_oklab,var(--tint)_var(--band),var(--card))]" : "bg-side dark:bg-field"}`}
      >
        <BotAvatar of={b.cwd} size={44} className={`transition duration-200 group-hover:scale-105 ${awake ? "" : "opacity-45"}`} />
        {(b.chief || remote) && (
          <span className="absolute top-2.5 left-2.5 flex gap-1">
            {b.chief && (
              <span className={`${chip} gap-1 text-ink`}>
                <Crown size={11} className="text-[#b7791f] dark:text-[#f0b35a]" /> Lead
              </span>
            )}
            {remote && (
              <span className={`${chip} text-soft dark:text-[#d6d6d6]`} title="Open / Close go to the purrbot on that machine">
                via {l?.machine}
              </span>
            )}
          </span>
        )}
        {badge}
      </a>
      <div className="flex flex-1 flex-col gap-2.5 px-4 pt-3.5 pb-4">
        <div className="flex min-w-0 flex-col gap-[3px]">
          <p className={`truncate text-[15px] leading-[18px] font-medium ${awake ? "" : "text-ink/90"}`}>{b.name}</p>
          {waiting ? (
            <p className="truncate text-[13px] leading-[17px] text-[#b7791f] dark:text-[#f0b35a]" title={tips.waiting}>
              Waiting at a prompt in pane {l?.pane}
            </p>
          ) : (
            <p className="min-h-[17px] truncate text-[13px] leading-[17px] text-mute">{b.title}</p>
          )}
        </div>
        <p className="truncate font-mono text-[11.5px] leading-[15px] text-faint" title="machine · herdr session · Claude token">
          {where}
        </p>
        {driftLine}
        <div className="mt-auto flex items-center gap-1.5 pt-0.5">
          {waiting && (
            <button type="button" disabled={!!busy} onClick={trust} title={tips.trust} className={primary}>
              Trust folder
            </button>
          )}
          {!awake && (
            <button type="button" disabled={!!busy} onClick={wake} title={tips.open} className={primary}>
              {busy === b.id ? "…" : "Open"}
            </button>
          )}
          <button type="button" onClick={talk} title={tips.chat} className={plain}>
            Chat
          </button>
          {canWatch && (
            <button type="button" onClick={watch} title={tips.watch} className={plain}>
              Watch
            </button>
          )}
          {awake && (
            <button type="button" disabled={!!busy} onClick={sleep} title={tips.close} className="ml-auto shrink-0 text-[13px] leading-4 text-mute hover:text-ink disabled:opacity-50">
              {busy === b.id ? "…" : "Close"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
