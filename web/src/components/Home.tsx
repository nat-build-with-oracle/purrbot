import { t } from "../lib/i18n";
import { useMemo, useState } from "react";
import { Plus, Search, Star } from "lucide-react";
import { type HerdrAgent, type Prefs, type SessionInfo } from "../lib/api";
import { ago, pathTail, shortPath } from "../lib/util";
import { type Bot, botState, botsFrom, needsYou, titleOf } from "../lib/lib";
import { BotAvatar, useIdentity } from "./identity";
import { botKeyOf } from "../lib/bots";
import { useActions, useMenu } from "./ContextMenu";



type HomeProps = {
  sessions: SessionInfo[] | null;
  error: string | null;
  prefs: Prefs;
  herdr: HerdrAgent[];
  onPin: (kind: "pinnedSessions" | "pinnedFolders", value: string) => void;
};

// The Bots page, the same in every look (Nat 2026-12-08: "make ux menu consistency of each theme"): the heading, New bot
// and New chat, one search for everything, the cards ("pinned first") and one-line session rows.
export function Home(props: HomeProps) {
  return <SiteHome {...props} />;
}

// "4 m", "2 h": the designs put a space before the unit
const agoSpaced = (ms: number) => ago(ms).replace(/^(\d+)([mhd])$/, "$1 $2");

function SiteHome({ sessions, error, prefs, herdr, onPin }: HomeProps) {
  const [q, setQ] = useState("");
  const bots = useMemo(() => botsFrom(sessions ?? [], herdr), [sessions, herdr]);
  const pinned = new Set(prefs.pinnedFolders);
  const all = [...bots.values()];
  const oracles = all.filter((b) => b.kind === "oracle");
  // the cards: every oracle, every pinned folder, every folder live in herdr; pinned first
  const shown = all.filter((b) => b.kind === "oracle" || pinned.has(b.key) || b.live.length > 0);
  shown.sort((a, b) => Number(pinned.has(b.key)) - Number(pinned.has(a.key)) || Number(b.kind === "oracle") - Number(a.kind === "oracle") || b.last - a.last);
  const need = herdr.filter(needsYou).length;
  const needle = q.trim().toLowerCase();
  const match = (b: Bot) => !needle || b.name.toLowerCase().includes(needle) || b.folder.toLowerCase().includes(needle);
  const cards = shown.filter(match);
  const list = useMemo(() => (sessions ?? []).filter((s) => !needle || titleOf(s).toLowerCase().includes(needle) || (s.cwd ?? "").toLowerCase().includes(needle)), [sessions, needle]);
  // the one and the many ("1 oracle", "3 oracles") are each their own source string, so a language words its own plural
  const counts = sessions
    ? [
        t("@n live in herdr", { "@n": herdr.length }),
        oracles.length === 1 ? t("1 oracle") : t("@n oracles", { "@n": oracles.length }),
        bots.size - oracles.length === 1 ? t("1 folder") : t("@n folders", { "@n": bots.size - oracles.length }),
        sessions.length === 1 ? t("1 session") : t("@n sessions", { "@n": sessions.length }),
      ].join(" · ")
    : t("Reading the sessions on this computer…");
  const empty = sessions && !list.length && (
    <p className="mt-8 text-center text-soft">{sessions.length ? t("No session matches “@q”.", { "@q": q }) : t("No Claude Code sessions yet. Start one with New chat.")}</p>
  );
  const rows = list.slice(0, 120).map((s, i) => <SiteSessionRow key={s.sessionId} s={s} agent={herdr.find((a) => a.sessionId === s.sessionId)} last={i === Math.min(list.length, 120) - 1} />);



  const onlyOracles = cards.every((b) => b.kind === "oracle");
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex max-w-[904px] flex-col gap-[26px] px-8 pt-[52px] pb-16">
        <div className="flex flex-wrap items-end gap-4">
          {/* on a phone the buttons go under the heading, as in the other looks */}
          <div className="flex min-w-0 flex-1 flex-col gap-2 max-sm:basis-full">
            <h2 className="page-title text-[34px] leading-10">{t("Pick up a thread.")}</h2>
            <p className="text-[14px] leading-[18px] text-mute tabular">
              {need > 0 && sessions && <span className="text-[#b7791f] dark:text-[#f0b35a]">{need === 1 ? t("1 needs you") : t("@n need you", { "@n": need })} · </span>}
              {counts}
            </p>
          </div>
          <a href="#/newbot" className="flex h-9 shrink-0 items-center gap-[7px] rounded-[9px] border border-select px-3.5 text-[14px] leading-[18px] font-medium hover:bg-raise">
            <Plus size={14} strokeWidth={2.1} /> {t("New bot")}
          </a>
          <a href="#/new" className="flex h-9 shrink-0 items-center gap-[7px] rounded-[9px] bg-ginger-fill px-3.5 text-[14px] leading-[18px] font-medium text-ginger-ink hover:bg-ginger-hover">
            <Plus size={14} strokeWidth={2.1} /> {t("New chat")}
          </a>
        </div>
        <label className="flex h-11 shrink-0 items-center gap-2.5 rounded-xl border border-line bg-field px-3.5">
          <Search size={16} className="shrink-0 text-mute" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Find an oracle, a folder or a session")} className="min-w-0 flex-1 bg-transparent text-[14.5px] leading-[18px] outline-none placeholder:text-faint" />
        </label>
        {cards.length > 0 && (
          <section className="flex flex-col gap-3">
            <div className="flex items-baseline gap-2.5">
              <h3 className="text-[14px] leading-[18px] font-medium">{onlyOracles ? t("Oracles") : t("Bots")}</h3>
              <span className="text-[13px] leading-4 text-faint">{t("pinned first")}</span>
            </div>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(232px,1fr))] gap-3">
              {cards.map((b) => (
                <SiteBotCard key={b.key} bot={b} pinned={pinned.has(b.key)} onPin={() => onPin("pinnedFolders", b.key)} />
              ))}
            </div>
          </section>
        )}
        <section className="flex flex-col gap-1.5">
          <div className="flex items-baseline gap-2.5 pb-1">
            <h3 className="text-[14px] leading-[18px] font-medium">{t("All sessions")}</h3>
            <span className="text-[13px] leading-4 text-faint">{t("newest first")}</span>
          </div>
          {error && <p className="mt-2 text-danger">{t("Could not list sessions: @error", { "@error": error })}</p>}
          <div>{rows}</div>
          {empty}
        </section>
      </div>
    </div>
  );
}

// a bot's state as a pill (Purple) or a coloured word (Claude look)
const PILL = {
  need: "bg-[#f9eee2] text-[#965010] dark:bg-[#f0b35a]/12 dark:text-[#f0b35a]",
  work: "bg-[#eeeafb] text-[#6842d8] dark:bg-ginger/15 dark:text-ginger",
  idle: "bg-[#e5f3ec] text-[#198154] dark:bg-[#5fc48a]/12 dark:text-[#5fc48a]",
  rest: "bg-[#f0f0f5] text-[#5d6076] dark:bg-raise dark:text-soft",
};
const PILL_DOT = { need: "bg-[#965010] dark:bg-[#f0b35a]", work: "bg-[#6842d8] dark:bg-ginger", idle: "bg-[#198154] dark:bg-[#5fc48a]", rest: "border-[1.5px] border-[#9a9bad]" };
// the same colours as lib.ts TONE / DOT: working is the accent, green is live and idle (they were both green)
const WORD = { need: "text-[#b7791f] dark:text-[#f0b35a]", work: "text-ginger", idle: "text-[#198154] dark:text-[#5fc48a]", rest: "text-faint" };
const BADGE = { need: "bg-[#f0b35a]", work: "bg-ginger", idle: "bg-[#198154] dark:bg-[#5fc48a]" };

export function Pill({ tone, label }: { tone: keyof typeof PILL; label: string }) {
  return (
    <span className={`inline-flex max-w-full items-center gap-1.5 rounded-full px-[9px] py-[3px] text-[12px] leading-[15px] font-semibold ${PILL[tone]}`}>
      <span className={`size-1.5 shrink-0 rounded-full ${PILL_DOT[tone]}`} />
      <span className="truncate">{label}</span>
    </span>
  );
}

export function SiteBotCard({ bot, pinned, onPin }: { bot: Bot; pinned: boolean; onPin: () => void }) {
  const st = botState(bot);
  const name = useIdentity(bot.key)?.name ?? bot.name;
  const stats = [
    bot.sessions.length === 1 ? t("1 session") : t("@n sessions", { "@n": bot.sessions.length }),
    t("@n live", { "@n": bot.live.length }),
    ...(bot.worktrees ? [bot.worktrees === 1 ? t("1 worktree") : t("@n worktrees", { "@n": bot.worktrees })] : []),
  ].join(" · ");
  const star = (
    <button
      type="button"
      aria-label={pinned ? t("Unpin bot") : t("Pin bot")}
      title={pinned ? t("Unpin") : t("Pin")}
      onClick={(e) => (e.preventDefault(), e.stopPropagation(), onPin())}
      className={`-m-1 grid size-[25px] shrink-0 place-items-center rounded-md hover:bg-select/60 ${pinned ? "" : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100"}`}
    >
      <Star size={15} strokeWidth={pinned ? 0 : 1.6} className={pinned ? "fill-soft" : "text-faint"} />
    </button>
  );

  return (
    <a
      href={`#/bot/${encodeURIComponent(bot.key)}`}
      className={`group flex min-w-0 flex-col gap-3.5 rounded-[14px] border bg-card p-4 hover:bg-raise/50 ${st.tone === "need" ? "border-[#ecd9b8] dark:border-[#3b3326]" : "border-line"}`}
    >
      <div className="flex items-center gap-3">
        <span className="relative shrink-0">
          <BotAvatar of={bot.key} size={34} />
          {st.tone !== "rest" && <span className={`absolute -right-[3px] -bottom-[3px] size-3 rounded-full border-2 border-card ${BADGE[st.tone]}`} />}
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-[3px]">
          <p className="line-clamp-2 text-[15px] leading-[18px] font-medium break-words">{name}</p>
          <p className={`truncate text-[13px] leading-4 ${WORD[st.tone]}`}>{st.label}</p>
        </div>
        {star}
      </div>
      <div className="flex flex-col gap-[5px]">
        <p className="truncate font-mono text-[11.5px] leading-[15px] text-faint" title={bot.folder}>{pathTail(bot.folder)}</p>
        <p className="text-[13px] leading-4 text-mute tabular">{stats}</p>
      </div>
    </a>
  );
}

// One session in the Bots page list, one line: the face, the title, folder · branch, its herdr state, how long ago
export function SiteSessionRow({ s, agent, last }: { s: SessionInfo; agent?: HerdrAgent; last: boolean }) {
  const menu = useMenu();
  const actions = useActions();
  const k = botKeyOf(s.cwd);
  const folder = k.kind === "oracle" ? k.name : shortPath(s.cwd);
  const branch = s.gitBranch && s.gitBranch !== "HEAD" ? s.gitBranch : null;
  const tone = agent ? (agent.status === "blocked" ? "need" : agent.status === "working" ? "work" : "idle") : null;
  const common = { href: `#/s/${s.sessionId}`, onContextMenu: (e: React.MouseEvent) => menu.open(e, actions.forSession(s)), title: s.cwd ?? undefined };

  return (
    <a {...common} className="flex items-center gap-3 border-t border-line px-1 row-y-11 hover:bg-raise/40">
      <BotAvatar of={s.cwd ?? ""} size={22} />
      <span className="min-w-0 shrink truncate row-text-14.5 leading-[18px]">{titleOf(s)}</span>
      <span className="min-w-0 shrink-[2] truncate text-[13px] leading-4 text-faint">
        {folder}
        {branch && ` · ${branch}`}
      </span>
      <span className="min-w-0 flex-1" />
      {tone && (
        <span className={`inline-flex shrink-0 items-center gap-[5px] rounded-md px-2 py-0.5 text-[12px] leading-4 ${tone === "need" ? "bg-[#f0b35a]/10 text-[#b7791f] dark:text-[#f0b35a]" : tone === "work" ? "bg-[#5fc48a]/10 text-[#2f8a4c] dark:text-[#5fc48a]" : "bg-raise text-soft"}`}>
          <span className={`size-1.5 rounded-full ${tone === "need" ? "bg-[#f0b35a]" : tone === "work" ? "bg-[#5fc48a]" : "bg-faint"}`} />
          {t("herdr · @status", { "@status": agent!.status })}
        </span>
      )}
      <span className="w-16 shrink-0 text-right text-[13px] leading-4 text-faint tabular">{agoSpaced(s.lastModified)}</span>
    </a>
  );
}
