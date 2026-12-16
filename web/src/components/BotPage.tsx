import { Plus, Star } from "lucide-react";
import { useState } from "react";
import { getHerdr, type HerdrAgent, moveFromHerdr, type Prefs, type SessionInfo } from "../lib/api";
import { shortPath } from "../lib/util";
import { botKeyOf, byWorktree } from "../lib/bots";
import { type Bot, botState, botsFrom } from "../lib/lib";
import { useIdentities } from "./identity";
import { BotIconEditor } from "./BotIconEditor";
import { BrainCard } from "./Brain";
import { LOOK, NEW_FRAME } from "../lib/look";
import { t } from "../lib/i18n";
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
  // Nothing made up for a bot this computer does not know (a typo in a link, an old link, sessions moved away): the page
  // used to show "last Jan 1", "on another machine" and Awaken / New chat buttons that act on nothing. A folder with no
  // sessions yet (a new bot) or a pinned one keeps its page.
  if (sessions === null && !pinned) return <p className="grid flex-1 place-items-center text-[14px] text-soft">{t("Loading bots…")}</p>;
  if (sessions && !mine.length && !bot.live.length && !pinned && !botKey.startsWith("/")) return <NoSuchBot botKey={botKey} sessions={sessions} herdr={herdr} />;
  const ordered = (list: SessionInfo[]) =>
    [...list].sort(
      (a, b) =>
        Number(prefs.pinnedSessions.includes(b.sessionId)) - Number(prefs.pinnedSessions.includes(a.sessionId)) ||
        b.lastModified - a.lastModified,
    );
  // The newer looks (Paper bot page): built like a team bot's page (workspace.tsx), without what only a team bot has
  // (soul, settings, team file). Icon, Pin, Move from herdr and each worktree's New here stay.
  const name = ids[botKey]?.name ?? bot.name;
  // two panes on one session are one card, the pane herdr knows the state of first (as on a team bot's page)
  const seen = new Set<string>();
  const live = [...bot.live]
    .sort((x, y) => Number(x.status === "unknown") - Number(y.status === "unknown"))
    .filter((a) => a.sessionId && !seen.has(a.sessionId) && !!seen.add(a.sessionId));
  const counts = [
    mine.length === 1 ? t("@n session", { "@n": mine.length }) : t("@n sessions", { "@n": mine.length }),
    bot.worktrees === 1 ? t("@n worktree", { "@n": bot.worktrees }) : t("@n worktrees", { "@n": bot.worktrees }),
    t("@n live", { "@n": bot.live.length }),
  ].join(" · ");
  const quiet = (
    <>
      <BotIconEditor botKey={botKey} folder={bot.folder} />
      <button type="button" onClick={() => onPin("pinnedFolders", botKey)} aria-pressed={pinned} className={siteBtn()}>
        <Star size={15} strokeWidth={PURPLE ? 2 : 1.7} className={pinned ? "fill-ginger text-ginger" : "text-soft"} />
        {pinned ? t("Pinned") : t("Pin bot")}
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
      crumb={{ href: "#/", label: t("Bots") }}
      line={
        <>
          <span className={WORD[st.tone]}>{st.label}</span> · {counts}
        </>
      }
      mono={shortPath(bot.folder)}
      github={bot.folder}
      actions={<>{chat}{quiet}</>}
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
        title={only ? (live.length ? t("Other sessions") : t("Sessions")) : (w.worktree ?? t("Main checkout"))}
        note={only ? t("on this computer") : w.worktree ? (w.gone ? t("worktree · removed") : t("worktree")) : t("main checkout")}
        sessions={rest}
        prefs={prefs}
        onPin={onPin}
        action={
          // a removed worktree has no folder to start in: no New here
          w.gone ? undefined : <a
            href={`#/new?cwd=${encodeURIComponent(cwd)}`}
            title={t("New chat in @path", { "@path": shortPath(cwd) })}
            className={
              PURPLE
                ? "flex shrink-0 items-center gap-1 text-[13px] leading-4 font-semibold text-[#5132bb] hover:underline dark:text-ginger"
                : "flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[13px] leading-4 text-mute hover:bg-raise hover:text-ink"
            }
          >
            <Plus size={13} strokeWidth={PURPLE ? 2.4 : 1.8} /> {t("New here")}
          </a>
        }
      />
    );
  });
  const empty = sessions && !mine.length && <p className="text-[14px] text-soft">{t("No sessions for this bot yet. Start one with New chat.")}</p>;
  const brain = bot.folder && <BrainCard cwd={bot.folder} name={name} />;
  const awaken = bot.folder && <AwakenBlock bot={{ name, folder: bot.folder }} folderName={bot.folder.split("/").pop() ?? bot.name} fallback={`/new?cwd=${encodeURIComponent(bot.folder)}`} />;
  return (
    <div className="flex min-h-0 flex-1 max-lg:flex-col max-lg:overflow-y-auto">
      <div className="min-h-0 min-w-0 flex-1 overflow-y-auto max-lg:flex-none max-lg:overflow-visible">
        <div className="flex flex-col gap-6 sp-pt-30 pr-11 pb-16 pl-13 max-md:px-6">
          {head}
          {live.length > 0 && <LiveNow agents={live} sessions={mine} />}
          {lists}
          {empty}
        </div>
      </div>
      {bot.folder && (
        <aside className="w-[340px] shrink-0 overflow-y-auto border-l border-line sp-px-22 sp-pt-26 pb-8 max-lg:w-auto max-lg:overflow-visible max-lg:border-t max-lg:border-l-0">
          {brain}
          {awaken}
        </aside>
      )}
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
          setState([t("@n moved", { "@n": r.moved.length }), r.skipped.length ? t("@n left in herdr", { "@n": r.skipped.length }) : ""].filter(Boolean).join(" · "));
        } catch (e) {
          setState((e as Error).message);
        }
      }}
      className={NEW_FRAME ? siteBtn() : "flex items-center gap-2 rounded-full border border-line px-4 py-2 text-[14px] font-medium hover:bg-side disabled:text-faint"}
    >
      {state && state !== "moving" ? state : state === "moving" ? t("Moving…") : t("Move @n from herdr", { "@n": idle.length })}
    </button>
  );
}

// a bot key that matches nothing here: say so, offer the closest names this computer does know, and the way on
function NoSuchBot({ botKey, sessions, herdr }: { botKey: string; sessions: SessionInfo[]; herdr: HerdrAgent[] }) {
  const want = (botKey.startsWith("oracle:") ? botKey.slice(7) : botKey).toLowerCase();
  const near = [...botsFrom(sessions, herdr).values()]
    .map((b) => ({ b, d: nameDistance(want, b.name.toLowerCase()) }))
    .filter((x) => x.d <= Math.max(2, Math.floor(want.length / 3)))
    .sort((x, y) => x.d - y.d || y.b.last - x.b.last)
    .slice(0, 4);
  const link = "rounded-full border border-line px-3 py-1.5 text-[13px] leading-4 font-semibold text-ink hover:border-ginger/50";
  return (
    <div className="grid flex-1 place-items-center p-8">
      <div className="flex max-w-md flex-col items-center gap-3 text-center">
        <h1 className="text-[18px] font-semibold text-ink">{t("No bot called “@name” here", { "@name": want })}</h1>
        <p className="text-[14px] text-soft">
          {t("This computer has no sessions, live pane or pinned folder for it. The link may have a typo, or its sessions were moved to another machine.")}
        </p>
        {near.length > 0 && (
          <p className="text-[14px] text-soft">
            {t("Did you mean")}{" "}
            {near.map((x, i) => (
              <span key={x.b.key}>
                {i > 0 && ", "}
                <a href={`#/bot/${encodeURIComponent(x.b.key)}`} className="font-semibold text-ginger hover:underline">
                  {x.b.name}
                </a>
              </span>
            ))}
            ?
          </p>
        )}
        <div className="mt-1 flex flex-wrap justify-center gap-2">
          <a href="#/bots" className={link}>
            {t("All bots")}
          </a>
          <a href="#/new" className={link}>
            {t("New chat")}
          </a>
        </div>
      </div>
    </div>
  );
}

// how far apart two names are: 0 when one holds the other, else the edit distance (a mistyped link is a letter or two off)
function nameDistance(a: string, b: string): number {
  if (!a || !b) return Infinity;
  if (a.includes(b) || b.includes(a)) return 0;
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}
