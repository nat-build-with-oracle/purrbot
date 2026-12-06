import { GitBranch, Plus, Star } from "lucide-react";
import { useState } from "react";
import { getHerdr, type HerdrAgent, moveFromHerdr, type Prefs, type SessionInfo } from "./api";
import { shortPath } from "./util";
import { botKeyOf, byWorktree } from "./bots";
import { type Bot, DOT, TONE, botState, botsFrom } from "./lib";
import { SessionList } from "./SessionList";
import { BotAvatar, useIdentities } from "./identity";
import { BotIconEditor } from "./BotIconEditor";
import { BrainCard } from "./Brain";
import { AwakenAgain } from "./AwakenAgain";
import { GithubLink } from "./github";
import { LOOK, NEW_FRAME } from "./look";
import { Pill } from "./Home";
import { AwakenBlock, BotPageHead, BotSessions, LiveNow, NewChatLink, siteBtn } from "./workspace";

const PURPLE = LOOK === "purple";
// the state as a coloured word in the Claude look's header (the Bots page cards use the same colours)
const WORD = { need: "text-[#b7791f] dark:text-[#f0b35a]", work: "text-[#2f8a4c] dark:text-[#5fc48a]", idle: "text-soft", rest: "text-faint" };

export function BotPage({
  botKey,
  sessions,
  prefs,
  herdr,
  onPin,
}: {
  botKey: string;
  sessions: SessionInfo[] | null;
  prefs: Prefs;
  herdr: HerdrAgent[];
  onPin: (kind: "pinnedSessions" | "pinnedFolders", value: string) => void;
}) {
  const mine = (sessions ?? []).filter((s) => botKeyOf(s.cwd).key === botKey);
  const bot: Bot = botsFrom(mine, herdr).get(botKey) ?? {
    ...botKeyOf(botKey.startsWith("oracle:") ? `/${botKey.slice(7)}` : botKey),
    key: botKey,
    folder: botKey.startsWith("oracle:") ? "" : botKey,
    sessions: [],
    last: 0,
    worktrees: 0,
    live: [],
  };
  const st = botState(bot);
  const { ids } = useIdentities();
  const pinned = prefs.pinnedFolders.includes(botKey);
  const ordered = (list: SessionInfo[]) =>
    [...list].sort(
      (a, b) =>
        Number(prefs.pinnedSessions.includes(b.sessionId)) - Number(prefs.pinnedSessions.includes(a.sessionId)) ||
        b.lastModified - a.lastModified,
    );
  // The newer looks (Paper bot page): built like a team bot's page (workspace.tsx), without what only a team bot has
  // (soul, settings, team file). Icon, Pin, Move from herdr and each worktree's New here stay.
  if (NEW_FRAME) {
    const name = ids[botKey]?.name ?? bot.name;
    // two panes on one session are one card, the pane herdr knows the state of first (as on a team bot's page)
    const seen = new Set<string>();
    const live = [...bot.live]
      .sort((x, y) => Number(x.status === "unknown") - Number(y.status === "unknown"))
      .filter((a) => a.sessionId && !seen.has(a.sessionId) && !!seen.add(a.sessionId));
    const counts = `${mine.length} session${mine.length === 1 ? "" : "s"} · ${bot.worktrees} worktree${bot.worktrees === 1 ? "" : "s"} · ${bot.live.length} live`;
    const quiet = (
      <>
        <BotIconEditor botKey={botKey} folder={bot.folder} />
        <button type="button" onClick={() => onPin("pinnedFolders", botKey)} aria-pressed={pinned} className={siteBtn()}>
          <Star size={15} strokeWidth={PURPLE ? 2 : 1.7} className={pinned ? "fill-ginger text-ginger" : "text-soft"} />
          {pinned ? "Pinned" : "Pin bot"}
        </button>
        {bot.live.length > 0 && <MoveHere live={bot.live} />}
      </>
    );
    const chat = bot.folder && <NewChatLink href={`#/new?cwd=${encodeURIComponent(bot.folder)}`} />;
    const head = (
      <BotPageHead
        of={botKey}
        live={bot.live.length > 0}
        name={name}
        crumb={{ href: "#/", label: "Bots" }}
        badges={PURPLE ? <Pill tone={st.tone} label={st.label} /> : undefined}
        line={
          PURPLE ? (
            counts
          ) : (
            <>
              <span className={WORD[st.tone]}>{st.label}</span> · {counts}
            </>
          )
        }
        mono={shortPath(bot.folder)}
        github={bot.folder}
        actions={PURPLE ? <>{quiet}{chat}</> : <>{chat}{quiet}</>}
      />
    );
    // the sessions by checkout, as before; the live one is the card above, so the lists hold the others
    const groups = byWorktree(mine);
    const lists = groups.map((w) => {
      const cwd = w.sessions[0].cwd ?? "";
      const rest = ordered(w.sessions).filter((s) => !live.some((a) => a.sessionId === s.sessionId));
      const only = groups.length === 1 && !w.worktree;
      // one checkout and its only session live: nothing else to list (New chat starts in this folder)
      if (only && !rest.length) return null;
      return (
        <BotSessions
          key={w.worktree ?? "(root)"}
          title={only ? (live.length ? "Other sessions" : "Sessions") : (w.worktree ?? "Main checkout")}
          note={only ? "on this computer" : w.worktree ? "worktree" : "main checkout"}
          sessions={rest}
          prefs={prefs}
          onPin={onPin}
          action={
            <a
              href={`#/new?cwd=${encodeURIComponent(cwd)}`}
              title={`New session in ${shortPath(cwd)}`}
              className={
                PURPLE
                  ? "flex shrink-0 items-center gap-1 text-[13px] leading-4 font-semibold text-[#5132bb] hover:underline dark:text-ginger"
                  : "flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[13px] leading-4 text-mute hover:bg-raise hover:text-ink"
              }
            >
              <Plus size={13} strokeWidth={PURPLE ? 2.4 : 1.8} /> New here
            </a>
          }
        />
      );
    });
    const empty = sessions && !mine.length && <p className="text-[14px] text-soft">No sessions for this bot yet. Start one with New chat.</p>;
    const brain = bot.folder && <BrainCard cwd={bot.folder} name={name} />;
    const awaken = bot.folder && <AwakenBlock bot={{ name, folder: bot.folder }} folderName={bot.folder.split("/").pop() ?? bot.name} fallback={`/new?cwd=${encodeURIComponent(bot.folder)}`} />;
    if (PURPLE)
      return (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="flex flex-col gap-[18px] px-14 pt-3 pb-14 max-md:px-6">
            {head}
            {live.length > 0 && <LiveNow agents={live} sessions={mine} />}
            {bot.folder && (
              <div className="grid grid-cols-[repeat(auto-fit,minmax(300px,1fr))] items-stretch gap-4">
                {brain}
                {awaken}
              </div>
            )}
            {lists}
            {empty}
          </div>
        </div>
      );
    return (
      <div className="flex min-h-0 flex-1 max-lg:flex-col max-lg:overflow-y-auto">
        <div className="min-h-0 min-w-0 flex-1 overflow-y-auto max-lg:flex-none max-lg:overflow-visible">
          <div className="flex flex-col gap-6 pt-[30px] pr-11 pb-16 pl-13 max-md:px-6">
            {head}
            {live.length > 0 && <LiveNow agents={live} sessions={mine} />}
            {lists}
            {empty}
          </div>
        </div>
        {bot.folder && (
          <aside className="w-[340px] shrink-0 overflow-y-auto border-l border-line px-[22px] pt-[26px] pb-8 max-lg:w-auto max-lg:overflow-visible max-lg:border-t max-lg:border-l-0">
            {brain}
            {awaken}
          </aside>
        )}
      </div>
    );
  }
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-[880px] px-8 pt-12 pb-16">
        <div className="flex flex-wrap items-center gap-5">
          <BotAvatar of={botKey} size={72} live={bot.live.length > 0} />
          <div className="min-w-[260px] flex-1">
            <h2 className="truncate page-title text-[38px] leading-[1.1] font-bold tracking-[-0.03em]">{ids[botKey]?.name ?? bot.name}</h2>
            <p className={`mt-1 flex items-center gap-2 text-[14px] font-medium ${TONE[st.tone]}`}>
              <span className={`size-2 rounded-full ${DOT[st.tone]}`} />
              {st.label}
              <span className="font-normal text-faint tabular">
                · {mine.length} session{mine.length === 1 ? "" : "s"} · {bot.worktrees} worktree{bot.worktrees === 1 ? "" : "s"} ·{" "}
                {bot.live.length} live
              </span>
            </p>
            <p className="mt-1 truncate font-mono text-[12px] text-faint">{shortPath(bot.folder)}</p>
            <GithubLink path={bot.folder} showMissing className="mt-1.5 font-mono text-[12px]" />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <BotIconEditor botKey={botKey} folder={bot.folder} />
            <button
              type="button"
              onClick={() => onPin("pinnedFolders", botKey)}
              className="flex items-center gap-2 rounded-full border border-line px-4 py-2 text-[14px] font-medium hover:bg-side"
            >
              <Star size={15} className={pinned ? "fill-ginger-fill text-ginger-fill" : "text-soft"} />
              {pinned ? "Pinned" : "Pin bot"}
            </button>
            {bot.live.length > 0 && <MoveHere live={bot.live} />}
            {bot.folder && (
              <a
                href={`#/new?cwd=${encodeURIComponent(bot.folder)}`}
                className="flex items-center gap-2 rounded-full bg-ginger-fill px-4 py-2 text-[14px] font-semibold text-ginger-ink hover:bg-ginger-hover"
              >
                <Plus size={16} strokeWidth={2.4} /> New session
              </a>
            )}
          </div>
        </div>
        {bot.folder && (
          <div className="mt-6 flex items-center gap-4">
            <AwakenAgain
              bot={{ name: ids[botKey]?.name ?? bot.name, folder: bot.folder }}
              folderName={bot.folder.split("/").pop() ?? bot.name}
              fallback={`/new?cwd=${encodeURIComponent(bot.folder)}`}
            />
            <p className="text-[13px] text-faint">Reads its soul, asks what changed, adds a Growth section and rebuilds its brain. Nothing is rewritten.</p>
          </div>
        )}
        {bot.folder && <BrainCard cwd={bot.folder} name={ids[botKey]?.name ?? bot.name} />}
        {byWorktree(mine).map((w) => (
          <section key={w.worktree ?? "(root)"} className="mt-10 first-of-type:mt-8">
            <h3 className="flex items-center gap-2 text-[13px] font-semibold text-soft" title={w.sessions[0].cwd}>
              <GitBranch size={14} className="shrink-0" />
              <span className="min-w-0 truncate">{w.worktree ?? "Main checkout"}</span>
              <span className="shrink-0 font-normal text-faint tabular">{w.sessions.length}</span>
              <a
                href={`#/new?cwd=${encodeURIComponent(w.sessions[0].cwd ?? "")}`}
                className="ml-auto flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-[12px] font-medium text-faint hover:bg-side hover:text-ink"
              >
                <Plus size={13} /> New here
              </a>
            </h3>
            <SessionList className="mt-1" sessions={ordered(w.sessions)} prefs={prefs} herdr={herdr} onPin={onPin} />
          </section>
        ))}
        {sessions && !mine.length && <p className="mt-8 text-soft">No sessions for this bot yet. Start one with New session.</p>}
      </div>
    </div>
  );
}

// Move every session of this bot that is open in herdr over to purrbot: their panes close (ones still
// working are left alone), and they continue here.
function MoveHere({ live }: { live: HerdrAgent[] }) {
  const [state, setState] = useState<string | null>(null);
  const idle = live.filter((a) => a.status !== "working");
  return (
    <button
      type="button"
      disabled={!idle.length || state === "moving"}
      title={live.map((a) => `${a.hsession ?? ""} ${a.pane} · ${a.status}`).join("\n")}
      onClick={async () => {
        setState("moving");
        try {
          const r = await moveFromHerdr(idle.map((a) => a.sessionId));
          await getHerdr().catch(() => null);
          setState(`${r.moved.length} moved${r.skipped.length ? ` · ${r.skipped.length} left in herdr` : ""}`);
        } catch (e) {
          setState((e as Error).message);
        }
      }}
      className={NEW_FRAME ? siteBtn() : "flex items-center gap-2 rounded-full border border-line px-4 py-2 text-[14px] font-medium hover:bg-side disabled:text-faint"}
    >
      {state && state !== "moving" ? state : state === "moving" ? "Moving…" : `Move ${idle.length} from herdr`}
    </button>
  );
}
