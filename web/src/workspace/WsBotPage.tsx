// The page of one bot in a team workspace (#/wbot/<id>), Classic and the newer looks.
import { BotSettings } from "../BotSettings";
import { Crown, Plus, Settings2, SlidersHorizontal } from "lucide-react";
import { useEffect, useState } from "react";
import { type HerdrAgent, type Prefs, type SessionInfo, type WsBot } from "../api";
import { BotAvatar } from "../identity";
import { setHashParam } from "../lib";
import { worktreeOf } from "../bots";
import { SessionList } from "../SessionList";
import { AwakenAgain } from "../AwakenAgain";
import { CharterFiles } from "../TeamPage";
import { BrainCard } from "../Brain";
import { shortPath } from "../util";
import { GithubLink } from "../github";
import { NEW_FRAME } from "../look";
import { Pill } from "../Home";
import { useWorkspace, tagPrefix } from "./context";
import { PURPLE, siteBtn, NewChatLink, LeadBadge, liveState, BotPageHead, BotSessions } from "./siteParts";
import { SoulBlock, AwakenBlock, TeamFileBlock } from "./BotBlocks";
import { LiveNow } from "./LiveNow";

// A bot of a team workspace: who it is, where it works, and the sessions started for it here.
export function WsBotPage({ bot, sessions, prefs, herdr, onPin }: {
  bot: WsBot;
  sessions: SessionInfo[] | null;
  prefs: Prefs;
  herdr: HerdrAgent[];
  onPin: (kind: "pinnedSessions" | "pinnedFolders", value: string) => void;
}) {
  const { ws } = useWorkspace();
  const [soulOpen, setSoulOpen] = useState(false);
  const [settings, setSettings] = useState(() => location.hash.includes("settings=1"));
  useEffect(() => {
    const on = () => setSettings(location.hash.includes("settings=1"));
    on();
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, [bot.id]);
  const showSettings = (v: boolean) => setHashParam("settings", v ? "1" : null);
  const mine = (sessions ?? []).filter((s) => ws && s.tag === `${tagPrefix(ws.id)}${bot.id}`).sort((a, b) => b.lastModified - a.lastModified);
  // the session running in herdr right now is the bot's prime one: its own card on top (Nat 2026-11-29: "it should special? and prime?")
  const live = (herdr ?? []).filter((a) => a.sessionId && (a.cwd === bot.cwd || mine.some((s) => s.sessionId === a.sessionId)));
  // two panes on one session (a restore beside a wake) are one card: the pane herdr knows the state of wins
  const seen = new Set<string>();
  live.sort((x, y) => Number(x.status === "unknown") - Number(y.status === "unknown"));
  live.splice(0, live.length, ...live.filter((a) => !seen.has(a.sessionId) && seen.add(a.sessionId)));
  const newHref = `#/new?cwd=${encodeURIComponent(bot.cwd)}&bot=${bot.id}${bot.token ? `&auth=${encodeURIComponent(`token:${bot.token}`)}` : ""}`;
  if (NEW_FRAME) {
    const others = mine.filter((s) => !live.some((a) => a.sessionId === s.sessionId));
    const worktrees = new Set(mine.map((s) => worktreeOf(s.cwd)).filter(Boolean)).size;
    const st = liveState(live, mine[0]?.lastModified ?? 0);
    const mono = [shortPath(bot.cwd), bot.model ?? "default model", bot.token && `token ${bot.token}`, bot.machine].filter(Boolean).join(" · ");
    const lead = bot.chief && <LeadBadge />;
    const settingsButton = (
      <button type="button" onClick={() => showSettings(!settings)} aria-pressed={settings} className={siteBtn(settings)}>
        <SlidersHorizontal size={15} strokeWidth={PURPLE ? 2 : 1.7} /> Bot settings
      </button>
    );
    const head = (
      <BotPageHead
        of={bot.cwd}
        live={live.length > 0}
        name={bot.name}
        crumb={{ href: "#/", label: `Bots · ${ws?.name ?? ""}` }}
        badges={PURPLE ? <><Pill tone={st.tone} label={st.label} />{lead}</> : lead}
        line={PURPLE ? [bot.title, ws?.name, `${mine.length} session${mine.length === 1 ? "" : "s"}`, `${worktrees} worktree${worktrees === 1 ? "" : "s"}`].filter(Boolean).join(" · ") : bot.title}
        mono={mono}
        github={bot.cwd}
        actions={PURPLE ? <>{settingsButton}<NewChatLink href={newHref} /></> : <><NewChatLink href={newHref} />{settingsButton}</>}
      />
    );
    const soul = bot.soul ? <SoulBlock soul={bot.soul} onEdit={() => showSettings(true)} /> : null;
    const brain = <BrainCard cwd={bot.cwd} name={bot.name} title={bot.title} model={bot.model} workspace={ws?.id} />;
    const awaken = (
      <AwakenBlock
        bot={{ name: bot.name, title: bot.title, soul: bot.soul, folder: bot.cwd, workspace: ws?.id, botId: bot.id, model: bot.model, token: bot.token }}
        folderName={bot.cwd.split("/").pop() ?? bot.id}
        fallback={`/wbot/${bot.id}`}
      />
    );
    const teamFile = ws && ws.source.type !== "manual" ? <TeamFileBlock ws={ws} mark={bot.id} /> : null;
    const list = mine.length ? (
      others.length > 0 && <BotSessions title={live.length ? "Other sessions" : "Sessions"} note="in this workspace" sessions={others} prefs={prefs} onPin={onPin} />
    ) : (
      <p className="text-[14px] text-soft">No session yet. New chat starts one with this bot's soul.</p>
    );
    // Purple: cards under the header, soul and team file beside brain and awaken (they stack when the page is narrow)
    if (PURPLE)
      return (
        <div className="flex min-h-0 flex-1">
          <div className="min-h-0 min-w-0 flex-1 overflow-y-auto">
            <div className="flex flex-col gap-[18px] px-14 pt-3 pb-14 max-md:px-6">
              {head}
              {live.length > 0 && <LiveNow agents={live} sessions={mine} />}
              <div className="flex flex-wrap items-stretch gap-4">
                {(soul || teamFile) && <div className="flex min-w-[280px] flex-[999_1_0%] flex-col gap-4">{soul}{teamFile}</div>}
                <div className="flex min-w-[280px] flex-[1_1_340px] flex-col gap-4">
                  {brain}
                  {awaken}
                </div>
              </div>
              {list}
            </div>
          </div>
          {settings && <BotSettings bot={bot} onClose={() => showSettings(false)} />}
        </div>
      );
    // the Claude look: the bot and its sessions on the left, a panel on the right (Bot settings takes its place)
    return (
      <div className="flex min-h-0 flex-1 max-lg:flex-col max-lg:overflow-y-auto">
        <div className="min-h-0 min-w-0 flex-1 overflow-y-auto max-lg:flex-none max-lg:overflow-visible">
          <div className="flex flex-col gap-6 pt-[30px] pr-11 pb-16 pl-13 max-md:px-6">
            {head}
            {live.length > 0 && <LiveNow agents={live} sessions={mine} />}
            {list}
          </div>
        </div>
        {settings ? (
          <BotSettings bot={bot} onClose={() => showSettings(false)} />
        ) : (
          <aside className="w-[340px] shrink-0 overflow-y-auto border-l border-line px-[22px] pt-[26px] pb-8 max-lg:w-auto max-lg:overflow-visible max-lg:border-t max-lg:border-l-0">
            {soul}
            {brain}
            {awaken}
            {teamFile}
          </aside>
        )}
      </div>
    );
  }
  return (
    <div className="flex min-h-0 flex-1">
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-[880px] px-8 pt-12 pb-16">
        <div className="flex flex-wrap items-center gap-5">
          <BotAvatar of={bot.cwd} size={72} />
          <div className="min-w-[260px] flex-1">
            <h2 className="flex items-center gap-2 truncate page-title text-[38px] leading-[1.1] font-bold tracking-[-0.03em]">
              {bot.name} {bot.chief && <Crown size={22} className="text-ginger" />}
            </h2>
            <p className="mt-1 text-[14px] text-soft">{bot.title}</p>
            <p className="mt-1 truncate font-mono text-[12px] text-faint">
              {shortPath(bot.cwd)} · {bot.model ?? "default model"}
              {bot.token ? ` · token ${bot.token}` : ""}
            </p>
            <GithubLink path={bot.cwd} showMissing className="mt-1.5 font-mono text-[12px]" />
          </div>
          <button
            type="button"
            onClick={() => showSettings(!settings)}
            aria-pressed={settings}
            className={`flex items-center gap-2 rounded-full border px-4 py-2 text-[14px] font-medium ${settings ? "border-ink bg-ink text-bg" : "border-line hover:bg-side"}`}
          >
            <Settings2 size={15} /> Bot settings
          </button>
          <a href={newHref} className="flex items-center gap-2 rounded-full bg-ginger-fill px-4 py-2 text-[14px] font-semibold text-ginger-ink hover:bg-ginger-hover">
            <Plus size={16} strokeWidth={2.4} /> New session
          </a>
        </div>
        {live.length > 0 && <LiveNow agents={live} sessions={mine} />}
        <div className="mt-6 flex items-center gap-4">
          <AwakenAgain
            bot={{ name: bot.name, title: bot.title, soul: bot.soul, folder: bot.cwd, workspace: ws?.id, botId: bot.id, model: bot.model, token: bot.token }}
            folderName={bot.cwd.split("/").pop() ?? bot.id}
            fallback={`/wbot/${bot.id}`}
          />
          <p className="text-[13px] text-faint">Reads its soul, asks what changed, adds a Growth section and rebuilds its brain. Nothing is rewritten.</p>
        </div>
        <BrainCard cwd={bot.cwd} name={bot.name} title={bot.title} model={bot.model} workspace={ws?.id} />
        {bot.soul && (
          <div className="mt-8 rounded-xl border border-line p-4">
            <button type="button" onClick={() => setSoulOpen(!soulOpen)} className="text-[13px] font-semibold text-soft">
              Soul (added to Claude Code's system prompt) {soulOpen ? "▾" : "▸"}
            </button>
            <p className={`mt-2 text-[13.5px] whitespace-pre-wrap text-soft ${soulOpen ? "" : "line-clamp-3"}`}>{bot.soul}</p>
          </div>
        )}
        {ws && ws.source.type !== "manual" && <CharterFiles wsId={ws.id} mark={bot.id} />}
        <h3 className="mt-10 text-[13px] font-semibold text-soft">{live.length ? "Other sessions" : "Sessions in this workspace"}</h3>
        <SessionList className="mt-1" sessions={mine.filter((s) => !live.some((a) => a.sessionId === s.sessionId))} prefs={prefs} herdr={herdr} onPin={onPin} />
        {!mine.length && <p className="mt-6 text-soft">No session yet. New session starts one with this bot's soul.</p>}
      </div>
    </div>
    {settings && <BotSettings bot={bot} onClose={() => showSettings(false)} />}
    </div>
  );
}
