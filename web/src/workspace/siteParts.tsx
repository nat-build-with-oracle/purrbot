// Shared parts of the newer looks' bot pages: header buttons, the page head, the sessions list and the block frame.
// BotPage.tsx (a bot on This computer) builds its page from these too.
import { useActions, useMenu } from "../ContextMenu";
import { ChevronLeft, ChevronRight, Crown, Plus } from "lucide-react";
import { useState } from "react";
import { type HerdrAgent, type Prefs, type SessionInfo } from "../api";
import { BotAvatar } from "../identity";
import { titleOf } from "../lib";
import { worktreeOf } from "../bots";
import { PinButton } from "../ui";
import { ago, shortPath } from "../util";
import { GithubLink, useGithub } from "../github";
import { LOOK } from "../look";

// ---- The newer looks (Paper designs, Nat 2026-12-06: bot page, team home, Workspaces). Classic keeps its markup above.
// The Claude look (Build with Oracle too) puts a bot's soul, brain and team file in a panel on the right; Purple puts
// them in cards under the header. BotPage.tsx builds the same page for a bot on This computer from these parts.
export const PURPLE = LOOK === "purple";
// "4 m", "2 d": the designs put a space before the unit
export const agoSpaced = (ms: number) => ago(ms).replace(/^(\d+)([mhd])$/, "$1 $2");
// the live session's title in the Claude look's serif (Build with Oracle has no serif: its own font, medium)
export const SERIF = LOOK === "claude" ? "font-['Source_Serif_4_Variable','Sukhumvit_Set',Georgia,serif]" : "font-medium";

// the header buttons: a quiet one (on = pressed, like an open Bot settings) and the main one, Purple's lime pill or the
// Claude look's light fill
export const siteBtn = (on = false) =>
  PURPLE
    ? `flex shrink-0 items-center gap-2 rounded-[28px] border px-[18px] py-3.5 text-[15px] leading-[18px] font-semibold disabled:opacity-50 ${on ? "border-ink bg-ink text-bg" : "border-[#dcddeb] bg-card hover:bg-select dark:border-line"}`
    : `flex h-9 shrink-0 items-center gap-[7px] rounded-[9px] border border-select px-3.5 text-[14px] leading-[18px] disabled:opacity-50 ${on ? "bg-raise" : "hover:bg-raise"}`;
export const SITE_MAIN = PURPLE
  ? "flex shrink-0 items-center gap-2 rounded-[28px] bg-[#d7f36a] px-[21px] py-[15px] text-[15px] leading-[18px] font-bold text-[#263409] hover:bg-[#cbe955]"
  : "flex h-9 shrink-0 items-center gap-[7px] rounded-[9px] bg-ginger-fill px-3.5 text-[14px] leading-[18px] font-medium text-ginger-ink hover:bg-ginger-hover";

export function NewChatLink({ href }: { href: string }) {
  return (
    <a href={href} className={SITE_MAIN}>
      <Plus size={PURPLE ? 16 : 14} strokeWidth={PURPLE ? 2.6 : 2.1} /> New chat
    </a>
  );
}

// the team lead's mark beside its name: a quiet tag in the Claude look, a lilac pill in Purple
export function LeadBadge() {
  return PURPLE ? (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-select px-[9px] py-[3px] text-[12px] leading-[15px] font-semibold">
      <Crown size={12} className="text-ginger" /> Lead
    </span>
  ) : (
    <span className="inline-flex shrink-0 items-center gap-[5px] rounded-md bg-code px-2 py-0.5 text-[12px] leading-4 text-ink/90">
      <Crown size={12} strokeWidth={1.7} className="text-[#b7791f] dark:text-[#f0b35a]" /> Lead
    </span>
  );
}

// a team bot's state from its herdr panes, in the Bots page's words (lib.ts botState)
export function liveState(live: HerdrAgent[], last: number): { tone: "need" | "work" | "idle" | "rest"; label: string } {
  if (live.some((a) => a.status === "blocked")) return { tone: "need", label: "needs you" };
  if (live.some((a) => a.status === "working")) return { tone: "work", label: "working" };
  if (live.length) return { tone: "idle", label: "idle in herdr" };
  return { tone: "rest", label: last ? `last ${ago(last)}` : "no sessions yet" };
}

// The head of a bot page: who it is and where it lives, then its buttons (the Claude look: a way back above, the
// buttons on their own row; Purple: the buttons at the right)
export function BotPageHead({ of, live = false, name, crumb, badges, line, mono, github, actions }: {
  of: string;
  live?: boolean;
  name: string;
  crumb: { href: string; label: string };
  badges?: React.ReactNode;
  line?: React.ReactNode;
  mono: string;
  github: string;
  actions: React.ReactNode;
}) {
  const gh = useGithub(github);
  const repo = <GithubLink path={github} showMissing className={`self-start font-mono text-[12px] leading-4 ${PURPLE && gh ? "text-[#5132bb]! dark:text-ginger!" : ""}`} />;
  if (PURPLE)
    return (
      <div className="flex flex-wrap items-center gap-x-[22px] gap-y-4">
        <BotAvatar of={of} size={84} live={live} />
        <div className="flex min-w-[240px] flex-1 flex-col gap-1.5">
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
            <h2 className="page-title min-w-0 truncate text-[44px] leading-12">{name}</h2>
            {badges}
          </div>
          {line && <p className="truncate text-[16px] leading-[22px] font-medium text-soft" title={typeof line === "string" ? line : undefined}>{line}</p>}
          <div className="flex flex-col items-start gap-[5px] pt-0.5">
            <p className="max-w-full truncate font-mono text-[12px] leading-4 text-soft">{mono}</p>
            {repo}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">{actions}</div>
      </div>
    );
  return (
    <>
      <a href={crumb.href} className="flex items-center gap-2 self-start text-[13.5px] leading-4 text-mute hover:text-ink">
        <ChevronLeft size={14} strokeWidth={1.8} /> {crumb.label}
      </a>
      <div className="flex items-start gap-[18px]">
        <BotAvatar of={of} size={56} live={live} />
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <h2 className="page-title min-w-0 truncate text-[32px] leading-[38px]">{name}</h2>
            {badges}
          </div>
          {line && <p className="text-[15px] leading-5 text-soft">{line}</p>}
          <p className="truncate font-mono text-[12px] leading-4 text-faint">{mono}</p>
          {repo}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2.5">{actions}</div>
    </>
  );
}

// A bot's sessions, five until asked for all (the Claude look: one line each; Purple: the face and the checkout too)
export function BotSessions({ title, note, sessions, prefs, onPin, action }: {
  title: string;
  note?: string;
  sessions: SessionInfo[];
  prefs: Prefs;
  onPin: (kind: "pinnedSessions" | "pinnedFolders", value: string) => void;
  action?: React.ReactNode;
}) {
  const menu = useMenu();
  const actions = useActions();
  const [all, setAll] = useState(false);
  const more = sessions.length > 5;
  const rows = (all ? sessions : sessions.slice(0, 5)).map((s) => {
    const common = { href: `#/s/${s.sessionId}`, onContextMenu: (e: React.MouseEvent) => menu.open(e, actions.forSession(s)), title: `${titleOf(s)}\n${s.cwd ?? ""}` };
    const pin = <PinButton on={prefs.pinnedSessions.includes(s.sessionId)} label="session" onClick={() => onPin("pinnedSessions", s.sessionId)} />;
    if (PURPLE) {
      const wt = worktreeOf(s.cwd);
      const branch = s.gitBranch && s.gitBranch !== "HEAD" ? s.gitBranch : null;
      return (
        <a key={s.sessionId} {...common} className="group flex items-center gap-3.5 rounded-xl p-2 hover:bg-card">
          <BotAvatar of={s.cwd ?? ""} size={30} />
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="truncate text-[15px] leading-[19px] font-medium">{titleOf(s)}</span>
            <span className="truncate font-mono text-[11.5px] leading-4 text-soft">{wt ? `wt/${wt}` : (branch ?? shortPath(s.cwd))}</span>
          </span>
          {pin}
          <span className="w-[34px] shrink-0 text-right text-[12.5px] leading-4 text-soft tabular">{agoSpaced(s.lastModified)}</span>
          <ChevronRight size={16} className="shrink-0 text-soft" />
        </a>
      );
    }
    return (
      <a key={s.sessionId} {...common} className="group flex items-center gap-3 border-t border-line px-0.5 py-[11px] hover:bg-raise/40">
        <span className="min-w-0 flex-1 truncate text-[14.5px] leading-[18px]">{titleOf(s)}</span>
        {pin}
        <span className="shrink-0 text-[13px] leading-4 text-faint tabular">{agoSpaced(s.lastModified)}</span>
      </a>
    );
  });
  if (PURPLE)
    return (
      <section className="flex flex-col gap-1">
        <div className="flex items-center gap-2 px-2">
          <h3 className="min-w-0 flex-1 truncate text-[15px] leading-5 font-semibold">
            {title} <span className="font-medium text-faint tabular">{sessions.length}</span>
          </h3>
          {action}
          {more && (
            <button type="button" onClick={() => setAll(!all)} className="shrink-0 text-[13px] leading-4 font-semibold text-[#5132bb] hover:underline dark:text-ginger">
              {all ? "Show fewer" : "See all"}
            </button>
          )}
        </div>
        {rows}
      </section>
    );
  return (
    <section className="flex flex-col gap-1">
      <div className="flex items-baseline gap-2.5 pb-1.5">
        <h3 className="text-[14px] leading-[18px] font-medium">{title}</h3>
        {note && <span className="text-[13px] leading-4 text-faint">{note}</span>}
        {action && <span className="ml-auto self-center">{action}</span>}
      </div>
      {rows}
      {more && (
        <button type="button" onClick={() => setAll(!all)} className="border-t border-line px-0.5 py-[11px] text-left text-[14.5px] leading-[18px] text-faint hover:text-ink">
          {all ? "Show fewer" : `Show all ${sessions.length} sessions`}
        </button>
      )}
    </section>
  );
}

// One block of a bot page: a section of the right panel in the Claude look (a rule between them), a card in Purple
// (grow: fill the column's height, so both columns end together)
export function BotBlock({ title, note, icon, action, grow = false, className = "gap-3", children }: {
  title?: string;
  note?: React.ReactNode;
  icon?: React.ReactNode;
  action?: React.ReactNode;
  grow?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const head =
    title &&
    (PURPLE ? (
      <div className="flex items-center gap-2.5">
        {icon}
        <h3 className="shrink-0 text-[15px] leading-5 font-semibold">{title}</h3>
        <span className="min-w-0 flex-1 truncate text-[12.5px] leading-4 text-soft">{note}</span>
        {action}
      </div>
    ) : (
      <div className="flex items-center gap-2">
        <h3 className="shrink-0 text-[14px] leading-[18px] font-medium">{title}</h3>
        {note && <span className="min-w-0 truncate text-[12.5px] leading-4 text-faint">{note}</span>}
        <span className="flex-1" />
        {action}
      </div>
    ));
  return (
    <section className={`flex flex-col ${className} ${PURPLE ? `rounded-2xl border border-line bg-card px-5 py-[18px] ${grow ? "flex-1" : ""}` : "border-b border-line py-[18px] first:pt-0 last:border-b-0"}`}>
      {head}
      {children}
    </section>
  );
}
