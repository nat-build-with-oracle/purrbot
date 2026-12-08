import { useMemo, useState } from "react";
import { ChevronRight, Plus, Search, Star } from "lucide-react";
import { LOOK, NEW_FRAME } from "./look";
import { type HerdrAgent, type Prefs, type SessionInfo } from "./api";
import { Cat } from "./cat";
import { ago, pathTail, shortPath } from "./util";
import { type Bot, DOT, TONE, botState, botsFrom, needsYou, titleOf } from "./lib";
import { PinButton, Section } from "./ui";
import { SessionList } from "./SessionList";
import { BotAvatar, useIdentity } from "./identity";
import { botKeyOf, isScratchFolder } from "./bots";
import { useActions, useMenu } from "./ContextMenu";

export function BotCard({ bot, pinned, onPin }: { bot: Bot; pinned: boolean; onPin: () => void }) {
  const st = botState(bot);
  const name = useIdentity(bot.key)?.name;
  return (
    <a
      href={`#/bot/${encodeURIComponent(bot.key)}`}
      className="group flex flex-col gap-3 rounded-2xl border border-line bg-bg p-4 transition-shadow duration-150 hover:shadow-[0_8px_28px_-16px_rgb(0_0_0/0.35)]"
    >
      <div className="flex items-start gap-3">
        <BotAvatar of={bot.key} size={40} live={bot.live.length > 0} />
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 text-[15.5px] leading-5 font-semibold break-words">{name ?? bot.name}</p>
          <p className={`flex items-center gap-1.5 text-[12.5px] font-medium ${TONE[st.tone]}`}>
            <span className={`size-1.5 rounded-full ${DOT[st.tone]}`} />
            {st.label}
          </p>
        </div>
        <PinButton on={pinned} label="bot" onClick={onPin} />
      </div>
      <p className="truncate font-mono text-[11.5px] text-faint" title={bot.folder}>
        {bot.worktrees ? `${pathTail(bot.folder)} · ${bot.worktrees} worktree${bot.worktrees === 1 ? "" : "s"}` : pathTail(bot.folder)}
      </p>
      <p className="text-[12.5px] text-soft tabular">
        {bot.sessions.length} session{bot.sessions.length === 1 ? "" : "s"} · {bot.live.length} live
      </p>
    </a>
  );
}

function ClassicHome({
  sessions,
  error,
  prefs,
  herdr,
  onPin,
}: {
  sessions: SessionInfo[] | null;
  error: string | null;
  prefs: Prefs;
  herdr: HerdrAgent[];
  onPin: (kind: "pinnedSessions" | "pinnedFolders", value: string) => void;
}) {
  const [q, setQ] = useState("");
  const bots = useMemo(() => botsFrom(sessions ?? [], herdr), [sessions, herdr]);
  const pinned = new Set(prefs.pinnedFolders);
  const all = [...bots.values()];
  // test and demo folders (temp dirs, purrbot's demo bots) fold into their own section at the end, unless pinned or live
  const scratch = (b: Bot) => isScratchFolder(b.folder) && !pinned.has(b.key) && !b.live.length;
  const oracles = [...all.filter((b) => b.kind === "oracle" && pinned.has(b.key)), ...all.filter((b) => b.kind === "oracle" && !pinned.has(b.key) && !scratch(b))];
  const pinnedBots = all.filter((b) => b.kind === "folder" && pinned.has(b.key));
  const liveBots = all.filter((b) => b.kind === "folder" && b.live.length && !pinned.has(b.key));
  const scratchBots = all.filter((b) => b.kind === "oracle" && scratch(b));
  const need = herdr.filter(needsYou).length;
  const siteLook = NEW_FRAME; // the b/c designs keep the heading and put "N needs you" in the line under it
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (sessions ?? []).filter((s) => !t || titleOf(s).toLowerCase().includes(t) || (s.cwd ?? "").toLowerCase().includes(t));
  }, [sessions, q]);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className={`mx-auto px-8 pt-12 pb-16 ${LOOK === "claude" ? "max-w-[880px]" : "max-w-[1080px]"}`}>
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div>
            <h2 className="page-title text-[44px] leading-[1.05] font-bold tracking-[-0.03em] text-balance">
              {need && !siteLook ? (
                <>
                  <span className="text-ginger tabular">{need}</span> need{need === 1 ? "s" : ""} you
                </>
              ) : (
                <>
                  Pick up <span className="text-ginger">a thread.</span>
                </>
              )}
            </h2>
            <p className="mt-3 text-[15px] text-soft tabular">
              {siteLook && need > 0 && sessions && <span className="font-medium text-ginger">{need} need{need === 1 ? "s" : ""} you · </span>}
              {sessions
                ? `${herdr.length} live in herdr · ${oracles.length} oracles · ${all.filter((b) => b.kind === "folder").length} folders · ${sessions.length} sessions`
                : "Reading the sessions on this computer…"}
            </p>
          </div>
          {LOOK === "claude" ? (
            <div className="flex items-center gap-2">
              <a href="#/newbot" className="flex h-9 items-center gap-1.5 rounded-lg border border-line px-3.5 text-[14px] font-medium hover:bg-raise">
                <Plus size={15} /> New bot
              </a>
              <a href="#/new" className="flex h-9 items-center gap-1.5 rounded-lg bg-ginger-fill px-3.5 text-[14px] font-medium text-ginger-ink hover:bg-ginger-hover">
                <Plus size={15} /> New chat
              </a>
            </div>
          ) : (
          // the Bots page makes bots too: New bot left the sidebar for the Bots row's "+" (nav.ts), so it is here as well
          <div className="flex shrink-0 items-center gap-2">
            <a href="#/newbot" className="flex items-center gap-2 rounded-full border border-line px-4 py-2.5 text-[14.5px] font-semibold text-ink hover:bg-raise">
              <Plus size={17} strokeWidth={2.4} /> New bot
            </a>
            <a
              href="#/new"
              className="flex items-center gap-2 rounded-full bg-ginger-fill px-5 py-2.5 text-[14.5px] font-semibold text-ginger-ink hover:bg-ginger-hover"
            >
              <Plus size={17} strokeWidth={2.4} /> New chat
            </a>
          </div>
          )}
        </div>

        {oracles.length > 0 && (
          <Section title="Oracles" note="folders with a -oracle repo in their path, worktrees included">
            {oracles.map((b) => (
              <BotCard key={b.key} bot={b} pinned={pinned.has(b.key)} onPin={() => onPin("pinnedFolders", b.key)} />
            ))}
          </Section>
        )}

        <Section title="Pinned folders" note={pinnedBots.length ? undefined : "Pin a folder with the star to keep it here."}>
          {pinnedBots.map((b) => (
            <BotCard key={b.key} bot={b} pinned onPin={() => onPin("pinnedFolders", b.key)} />
          ))}
        </Section>

        {liveBots.length > 0 && (
          <Section title="Live in herdr">
            {liveBots.map((b) => (
              <BotCard key={b.key} bot={b} pinned={false} onPin={() => onPin("pinnedFolders", b.key)} />
            ))}
          </Section>
        )}

        {scratchBots.length > 0 && (
          <details className="group mt-12">
            <summary className="flex cursor-pointer list-none items-baseline gap-3 [&::-webkit-details-marker]:hidden">
              <span className="flex items-center gap-1.5 text-[13px] font-semibold text-soft group-hover:text-ink">
                <ChevronRight size={14} className="self-center transition-transform group-open:rotate-90" />
                Tests and demos <span className="tabular">{scratchBots.length}</span>
              </span>
              <span className="text-[12.5px] text-faint">oracles in temp folders and purrbot's demo bots, folded away</span>
            </summary>
            <div className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(230px,1fr))] gap-3">
              {scratchBots.map((b) => (
                <BotCard key={b.key} bot={b} pinned={false} onPin={() => onPin("pinnedFolders", b.key)} />
              ))}
            </div>
          </details>
        )}

        <h3 className="mt-12 text-[13px] font-semibold text-soft">All sessions</h3>
        <label className="mt-3 flex items-center gap-3 rounded-xl border border-line bg-bg px-4 py-3">
          <Search size={17} className="text-faint" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Find a session by title or folder"
            className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-faint"
          />
        </label>
        {error && <p className="mt-6 text-danger">Could not list sessions: {error}</p>}
        <SessionList sessions={list.slice(0, 120)} prefs={prefs} herdr={herdr} onPin={onPin} />
        {sessions && !list.length && (
          <p className="mt-10 text-center text-soft">
            {sessions.length ? `No session matches “${q}”.` : "No Claude Code sessions yet. Start one with New chat."}
          </p>
        )}
      </div>
    </div>
  );
}

type HomeProps = Parameters<typeof ClassicHome>[0];

// The Bots page. Classic keeps its own; the newer looks follow their Paper designs (Nat 2026-12-06, "perfect pixel"):
// Purple (lilac) a heavy two-line heading, the lime New bot button, filter tabs over one grid of cards, then the
// sessions with their own search; the Claude look (flame) a serif heading, one search for everything, the cards
// ("pinned first") and one-line session rows.
export function Home(props: HomeProps) {
  return NEW_FRAME ? <SiteHome {...props} /> : <ClassicHome {...props} />;
}

// "4 m", "2 h": the designs put a space before the unit
const agoSpaced = (ms: number) => ago(ms).replace(/^(\d+)([mhd])$/, "$1 $2");

type Tab = "all" | "oracles" | "pinned" | "live";

function SiteHome({ sessions, error, prefs, herdr, onPin }: HomeProps) {
  const P = LOOK === "purple";
  const [q, setQ] = useState("");
  const [tab, setTab] = useState<Tab>("all");
  const bots = useMemo(() => botsFrom(sessions ?? [], herdr), [sessions, herdr]);
  const pinned = new Set(prefs.pinnedFolders);
  const all = [...bots.values()];
  const oracles = all.filter((b) => b.kind === "oracle");
  // the cards: every oracle, every pinned folder, every folder live in herdr; pinned first
  const shown = all.filter((b) => b.kind === "oracle" || pinned.has(b.key) || b.live.length > 0);
  shown.sort((a, b) => Number(pinned.has(b.key)) - Number(pinned.has(a.key)) || Number(b.kind === "oracle") - Number(a.kind === "oracle") || b.last - a.last);
  const need = herdr.filter(needsYou).length;
  const t = q.trim().toLowerCase();
  const match = (b: Bot) => !t || b.name.toLowerCase().includes(t) || b.folder.toLowerCase().includes(t);
  const tabs: { id: Tab; label: string; list: Bot[] }[] = [
    { id: "all", label: "All", list: shown },
    { id: "oracles", label: "Oracles", list: shown.filter((b) => b.kind === "oracle") },
    { id: "pinned", label: "Pinned", list: shown.filter((b) => pinned.has(b.key)) },
    { id: "live", label: "Live in herdr", list: shown.filter((b) => b.live.length > 0) },
  ];
  const cards = (P ? tabs.find((x) => x.id === tab)!.list : shown).filter(match);
  const list = useMemo(() => (sessions ?? []).filter((s) => !t || titleOf(s).toLowerCase().includes(t) || (s.cwd ?? "").toLowerCase().includes(t)), [sessions, t]);
  const counts = sessions ? `${herdr.length} live in herdr · ${oracles.length} oracles · ${bots.size - oracles.length} folders · ${sessions.length} sessions` : "Reading the sessions on this computer…";
  const empty = sessions && !list.length && (
    <p className="mt-8 text-center text-soft">{sessions.length ? `No session matches “${q}”.` : "No Claude Code sessions yet. Start one with New chat."}</p>
  );
  const rows = list.slice(0, 120).map((s, i) => <SiteSessionRow key={s.sessionId} s={s} agent={herdr.find((a) => a.sessionId === s.sessionId)} last={i === Math.min(list.length, 120) - 1} />);

  if (P)
    return (
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="flex flex-col gap-[18px] px-14 pt-3 pb-14">
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div className="flex flex-col gap-3">
              <h2 className="page-title text-[60px] leading-[60px]">
                Pick up
                <br />
                <span className="text-ginger">a thread.</span>
              </h2>
              <p className="text-[15px] leading-5 font-medium text-soft tabular">
                {need > 0 && sessions && <span className="text-[#965010] dark:text-[#f0b35a]">{need} need{need === 1 ? "s" : ""} you · </span>}
                {counts}
              </p>
            </div>
            {/* New bot and New chat, as on the Bots page of every look */}
            <div className="flex shrink-0 items-center gap-2.5">
              <a href="#/newbot" className="flex shrink-0 items-center gap-2 rounded-[28px] bg-[#d7f36a] px-[21px] py-[15px] text-[15px] leading-[18px] font-bold text-[#263409] hover:bg-[#cbe955]">
                <Plus size={16} strokeWidth={2.6} /> New bot
              </a>
              <a href="#/new" className="flex shrink-0 items-center gap-2 rounded-[28px] bg-ink px-[21px] py-[15px] text-[15px] leading-[18px] font-bold text-bg hover:opacity-90">
                <Plus size={16} strokeWidth={2.6} /> New chat
              </a>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            {tabs.map((x) => (
              <button
                key={x.id}
                type="button"
                onClick={() => setTab(x.id)}
                aria-pressed={tab === x.id}
                className={`flex items-center gap-[7px] rounded-[22px] px-[15px] py-2 text-[13px] leading-4 ${tab === x.id ? "bg-ink font-bold text-bg" : "font-medium text-soft hover:bg-select"}`}
              >
                {x.label}
                <span className={`font-medium tabular ${tab === x.id ? "text-[#b9b8cc] dark:text-[#5d6076]" : "text-faint"}`}>{x.list.length}</span>
              </button>
            ))}
          </div>
          {cards.length > 0 ? (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3.5">
              {cards.map((b) => (
                <SiteBotCard key={b.key} bot={b} pinned={pinned.has(b.key)} onPin={() => onPin("pinnedFolders", b.key)} />
              ))}
            </div>
          ) : (
            sessions && <p className="py-6 text-[14px] text-soft">{tab === "pinned" ? "Pin a bot with its star to keep it here." : tab === "live" ? "No bot is live in herdr right now." : "No oracle here yet: a folder whose path has an -oracle repo shows up as one."}</p>
          )}
          <div className="flex flex-col gap-1.5 pt-1">
            <div className="flex items-center gap-3.5">
              <p className="shrink-0 text-[15px] leading-5 font-semibold">
                All sessions <span className="font-medium text-faint tabular">{sessions?.length ?? ""}</span>
              </p>
              <label className="flex h-10 min-w-0 flex-1 items-center gap-2.5 rounded-xl border border-[#dcddeb] bg-field px-3.5 dark:border-line">
                <Search size={16} className="shrink-0 text-faint" />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a session by title or folder" className="min-w-0 flex-1 bg-transparent text-[14px] leading-[18px] outline-none placeholder:text-faint" />
              </label>
            </div>
            {error && <p className="mt-4 text-danger">Could not list sessions: {error}</p>}
            <div>{rows}</div>
            {empty}
          </div>
        </div>
      </div>
    );

  const onlyOracles = cards.every((b) => b.kind === "oracle");
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex max-w-[904px] flex-col gap-[26px] px-8 pt-[52px] pb-16">
        <div className="flex flex-wrap items-end gap-4">
          {/* on a phone the buttons go under the heading, as in the other looks */}
          <div className="flex min-w-0 flex-1 flex-col gap-2 max-sm:basis-full">
            <h2 className="page-title text-[34px] leading-10">Pick up a thread.</h2>
            <p className="text-[14px] leading-[18px] text-mute tabular">
              {need > 0 && sessions && <span className="text-[#b7791f] dark:text-[#f0b35a]">{need} need{need === 1 ? "s" : ""} you · </span>}
              {counts}
            </p>
          </div>
          <a href="#/newbot" className="flex h-9 shrink-0 items-center gap-[7px] rounded-[9px] border border-select px-3.5 text-[14px] leading-[18px] font-medium hover:bg-raise">
            <Plus size={14} strokeWidth={2.1} /> New bot
          </a>
          <a href="#/new" className="flex h-9 shrink-0 items-center gap-[7px] rounded-[9px] bg-ginger-fill px-3.5 text-[14px] leading-[18px] font-medium text-ginger-ink hover:bg-ginger-hover">
            <Plus size={14} strokeWidth={2.1} /> New chat
          </a>
        </div>
        <label className="flex h-11 shrink-0 items-center gap-2.5 rounded-xl border border-line bg-field px-3.5">
          <Search size={16} className="shrink-0 text-mute" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find an oracle, a folder or a session" className="min-w-0 flex-1 bg-transparent text-[14.5px] leading-[18px] outline-none placeholder:text-faint" />
        </label>
        {cards.length > 0 && (
          <section className="flex flex-col gap-3">
            <div className="flex items-baseline gap-2.5">
              <h3 className="text-[14px] leading-[18px] font-medium">{onlyOracles ? "Oracles" : "Bots"}</h3>
              <span className="text-[13px] leading-4 text-faint">pinned first</span>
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
            <h3 className="text-[14px] leading-[18px] font-medium">All sessions</h3>
            <span className="text-[13px] leading-4 text-faint">newest first</span>
          </div>
          {error && <p className="mt-2 text-danger">Could not list sessions: {error}</p>}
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
  const P = LOOK === "purple";
  const st = botState(bot);
  const name = useIdentity(bot.key)?.name ?? bot.name;
  const stats = `${bot.sessions.length} session${bot.sessions.length === 1 ? "" : "s"} · ${bot.live.length} live${bot.worktrees ? ` · ${bot.worktrees} worktree${bot.worktrees === 1 ? "" : "s"}` : ""}`;
  const star = (
    <button
      type="button"
      aria-label={pinned ? "Unpin bot" : "Pin bot"}
      title={pinned ? "Unpin" : "Pin"}
      onClick={(e) => (e.preventDefault(), e.stopPropagation(), onPin())}
      className={`-m-1 grid size-[25px] shrink-0 place-items-center rounded-md hover:bg-select/60 ${pinned || P ? "" : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100"}`}
    >
      {P ? (
        <Star size={17} strokeWidth={2} className={pinned ? "fill-ginger text-ginger" : "text-[#b9b8cc] dark:text-faint"} />
      ) : (
        <Star size={15} strokeWidth={pinned ? 0 : 1.6} className={pinned ? "fill-soft" : "text-faint"} />
      )}
    </button>
  );
  if (P)
    return (
      <a href={`#/bot/${encodeURIComponent(bot.key)}`} className="group flex min-w-0 flex-col gap-3 rounded-2xl border border-line bg-card p-[18px] transition-shadow duration-150 hover:shadow-[0_8px_28px_-18px_rgb(37_36_59/0.35)]">
        <div className="flex items-center gap-3">
          <BotAvatar of={bot.key} size={40} />
          <div className="flex min-w-0 flex-1 flex-col items-start gap-[5px]">
            <p className="line-clamp-2 max-w-full text-[16px] leading-5 font-semibold break-words">{name}</p>
            <Pill tone={st.tone} label={st.label} />
          </div>
          {star}
        </div>
        <p className="truncate font-mono text-[11.5px] leading-[15px] text-soft" title={bot.folder}>{pathTail(bot.folder)}</p>
        <p className="text-[13px] leading-4 font-medium text-soft tabular">{stats}</p>
      </a>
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

// One session in the Bots page list: Purple two lines (title; folder · branch), the Claude look one line
export function SiteSessionRow({ s, agent, last }: { s: SessionInfo; agent?: HerdrAgent; last: boolean }) {
  const P = LOOK === "purple";
  const menu = useMenu();
  const actions = useActions();
  const k = botKeyOf(s.cwd);
  const folder = k.kind === "oracle" ? k.name : shortPath(s.cwd);
  const branch = s.gitBranch && s.gitBranch !== "HEAD" ? s.gitBranch : null;
  const tone = agent ? (agent.status === "blocked" ? "need" : agent.status === "working" ? "work" : "idle") : null;
  const common = { href: `#/s/${s.sessionId}`, onContextMenu: (e: React.MouseEvent) => menu.open(e, actions.forSession(s)), title: s.cwd ?? undefined };
  if (P)
    return (
      <a {...common} className={`group flex items-center gap-3.5 rounded-xl px-2 py-2.5 hover:bg-card ${last ? "" : "rounded-b-none border-b border-line"}`}>
        <BotAvatar of={s.cwd ?? ""} size={32} />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-[15px] leading-[19px] font-medium">{titleOf(s)}</span>
          <span className="truncate text-[12.5px] leading-4 text-soft">
            {folder}
            {branch && (
              <>
                {" · "}
                <span className="font-mono text-[11.5px]">{branch}</span>
              </>
            )}
          </span>
        </span>
        {tone && <Pill tone={tone} label={agent!.status === "blocked" ? "needs you" : agent!.status === "working" ? "working" : "live"} />}
        <span className="w-[34px] shrink-0 text-right text-[12.5px] leading-4 text-soft tabular">{agoSpaced(s.lastModified)}</span>
        <ChevronRight size={16} className="shrink-0 text-soft" />
      </a>
    );
  return (
    <a {...common} className="flex items-center gap-3 border-t border-line px-1 py-[11px] hover:bg-raise/40">
      <BotAvatar of={s.cwd ?? ""} size={22} />
      <span className="min-w-0 shrink truncate text-[14.5px] leading-[18px]">{titleOf(s)}</span>
      <span className="min-w-0 shrink-[2] truncate text-[13px] leading-4 text-faint">
        {folder}
        {branch && ` · ${branch}`}
      </span>
      <span className="min-w-0 flex-1" />
      {tone && (
        <span className={`inline-flex shrink-0 items-center gap-[5px] rounded-md px-2 py-0.5 text-[12px] leading-4 ${tone === "need" ? "bg-[#f0b35a]/10 text-[#b7791f] dark:text-[#f0b35a]" : tone === "work" ? "bg-[#5fc48a]/10 text-[#2f8a4c] dark:text-[#5fc48a]" : "bg-raise text-soft"}`}>
          <span className={`size-1.5 rounded-full ${tone === "need" ? "bg-[#f0b35a]" : tone === "work" ? "bg-[#5fc48a]" : "bg-faint"}`} />
          herdr · {agent!.status}
        </span>
      )}
      <span className="w-16 shrink-0 text-right text-[13px] leading-4 text-faint tabular">{agoSpaced(s.lastModified)}</span>
    </a>
  );
}
