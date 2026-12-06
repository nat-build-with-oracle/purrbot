import { useMemo, useState } from "react";
import { Plus, Search } from "lucide-react";
import { LOOK, NEW_FRAME } from "./look";
import { type HerdrAgent, type Prefs, type SessionInfo } from "./api";
import { Cat } from "./cat";
import { shortPath } from "./util";
import { type Bot, DOT, TONE, botState, botsFrom, needsYou, titleOf } from "./lib";
import { PinButton, Section } from "./ui";
import { SessionList } from "./SessionList";
import { BotAvatar, useIdentity } from "./identity";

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
          <p className="truncate text-[15.5px] font-semibold">{name ?? bot.name}</p>
          <p className={`flex items-center gap-1.5 text-[12.5px] font-medium ${TONE[st.tone]}`}>
            <span className={`size-1.5 rounded-full ${DOT[st.tone]}`} />
            {st.label}
          </p>
        </div>
        <PinButton on={pinned} label="bot" onClick={onPin} />
      </div>
      <p className="truncate font-mono text-[11.5px] text-faint">
        {bot.worktrees ? `${shortPath(bot.folder)} · ${bot.worktrees} worktree${bot.worktrees === 1 ? "" : "s"}` : shortPath(bot.folder)}
      </p>
      <p className="text-[12.5px] text-soft tabular">
        {bot.sessions.length} session{bot.sessions.length === 1 ? "" : "s"} · {bot.live.length} live
      </p>
    </a>
  );
}

export function Home({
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
  const oracles = [...all.filter((b) => b.kind === "oracle" && pinned.has(b.key)), ...all.filter((b) => b.kind === "oracle" && !pinned.has(b.key))];
  const pinnedBots = all.filter((b) => b.kind === "folder" && pinned.has(b.key));
  const liveBots = all.filter((b) => b.kind === "folder" && b.live.length && !pinned.has(b.key));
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
                ? `${herdr.length} live in herdr · ${oracles.length} oracles · ${bots.size - oracles.length} folders · ${sessions.length} sessions`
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
          <a
            href="#/new"
            className="flex items-center gap-2 rounded-full bg-ginger-fill px-5 py-2.5 text-[14.5px] font-semibold text-ginger-ink hover:bg-ginger-hover"
          >
            <Plus size={17} strokeWidth={2.4} /> New session
          </a>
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
            {sessions.length ? `No session matches “${q}”.` : "No Claude Code sessions yet. Start one with New session."}
          </p>
        )}
      </div>
    </div>
  );
}
