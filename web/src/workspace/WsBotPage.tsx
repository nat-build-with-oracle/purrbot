// The page of one bot in a team workspace (#/wbot/<id>), Classic and the newer looks.
import { BotSettings } from "../components/BotSettings";
import { SlidersHorizontal } from "lucide-react";
import { useEffect, useState } from "react";
import { type HerdrAgent, type Prefs, type SessionInfo, type WsBot } from "../lib/api";
import { setHashParam } from "../lib/lib";
import { BrainCard } from "../components/Brain";
import { shortPath } from "../lib/util";
import { useWorkspace, tagPrefix } from "./context";
import { PURPLE, siteBtn, NewChatLink, LeadBadge, BotPageHead, BotSessions } from "./siteParts";
import { SoulBlock, AwakenBlock, TeamFileBlock } from "./BotBlocks";
import { LiveNow } from "./LiveNow";
import { t } from "../lib/i18n";
import { BotMemoryBlock } from "../people/BotMemory";

// A bot of a team workspace: who it is, where it works, and the sessions started for it here.
export function WsBotPage({ bot, sessions, prefs, herdr, onPin }: {
  bot: WsBot;
  sessions: SessionInfo[] | null;
  prefs: Prefs;
  herdr: HerdrAgent[];
  onPin: (kind: "pinnedSessions" | "pinnedFolders", value: string) => void;
}) {
  const { ws } = useWorkspace();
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
  const others = mine.filter((s) => !live.some((a) => a.sessionId === s.sessionId));
  const mono = [shortPath(bot.cwd), bot.model ?? t("default model"), bot.token && t("token @token", { "@token": bot.token }), bot.machine].filter(Boolean).join(" · ");
  const lead = bot.chief && <LeadBadge />;
  const settingsButton = (
    <button type="button" onClick={() => showSettings(!settings)} aria-pressed={settings} className={siteBtn(settings)}>
      <SlidersHorizontal size={15} strokeWidth={PURPLE ? 2 : 1.7} /> {t("Bot settings")}
    </button>
  );
  const head = (
    <BotPageHead
      of={bot.cwd}
      live={live.length > 0}
      name={bot.name}
      crumb={{ href: "#/", label: `${t("Bots")} · ${ws?.name ?? ""}` }}
      badges={lead}
      line={bot.title}
      mono={mono}
      github={bot.cwd}
      actions={<><NewChatLink href={newHref} />{settingsButton}</>}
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
    others.length > 0 && <BotSessions title={live.length ? t("Other sessions") : t("Sessions")} note={t("in this workspace")} sessions={others} prefs={prefs} onPin={onPin} />
  ) : (
    <p className="text-[14px] text-soft">{t("No session yet. New chat starts one with this bot's soul.")}</p>
  );
  // the Claude look: the bot and its sessions on the left, a panel on the right (Bot settings takes its place)
  return (
    <div className="flex min-h-0 flex-1 max-lg:flex-col max-lg:overflow-y-auto">
      <div className="min-h-0 min-w-0 flex-1 overflow-y-auto max-lg:flex-none max-lg:overflow-visible">
        <div className="flex flex-col gap-6 sp-pt-30 pr-11 pb-16 pl-13 max-md:px-6">
          {head}
          {live.length > 0 && <LiveNow agents={live} sessions={mine} />}
          {list}
        </div>
      </div>
      {settings ? (
        <BotSettings bot={bot} onClose={() => showSettings(false)} />
      ) : (
        <aside className="w-[340px] shrink-0 overflow-y-auto border-l border-line sp-px-22 sp-pt-26 pb-8 max-lg:w-auto max-lg:overflow-visible max-lg:border-t max-lg:border-l-0">
          {soul}
          {brain}
          {awaken}
          {teamFile}
          {ws && <BotMemoryBlock ws={ws.id} bot={bot.id} />}
        </aside>
      )}
    </div>
  );
}
