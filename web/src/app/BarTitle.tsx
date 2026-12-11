// The title in App's top bar: the page name (always nav.ts's, so a page has one name in every look), the bot, or the
// session heading, drawn per look.
import { t } from "../lib/i18n";
import { type Prefs, type HerdrAgent, type SessionInfo, type WsBot } from "../lib/api";
import { NAV } from "../lib/nav";
import { LOOK } from "../lib/look";
import { shortPath } from "../lib/util";
import { botKeyOf } from "../lib/bots";
import { type Route, botName } from "../lib/lib";
import { Crumb } from "../components/ui";
import { SessionHeading } from "../components/Header";
import { BotAvatar } from "../components/identity";
import { type useWorkspace } from "../components/workspace";
import { PurpleCrumb } from "./AppBits";

type Props = {
  route: Route;
  ws: ReturnType<typeof useWorkspace>["ws"];
  wsBot: WsBot | undefined;
  sessionId: string | null;
  current: SessionInfo | undefined;
  cwd: string;
  live: HerdrAgent | undefined;
  prefs: Prefs;
  togglePin: (kind: "pinnedSessions" | "pinnedFolders", value: string) => void;
};

export function BarTitle({ route, ws, wsBot, sessionId, current, cwd, live, prefs, togglePin }: Props) {
  const barTitle = LOOK === "purple" ? "text-[19px] leading-6 font-semibold" : "text-[15px] font-semibold";
  return (
    <>
      {route.page === "newbot" ? (
        <h1 className={barTitle}>{LOOK === "purple" && <PurpleCrumb />}{NAV.newbot.label}</h1>
      ) : LOOK === "purple" && ((route.page === "wbot" && wsBot) || route.page === "bot") ? (
        <h1 className={`${barTitle} min-w-0 truncate`}>
          <PurpleCrumb />
          {route.page === "bot" ? botName(route.key) : wsBot?.name}
        </h1>
      ) : route.page === "settings" ? (
        <h1 className={barTitle}>{NAV.settings.label}</h1>
      ) : route.page === "proof" ? (
        <h1 className={barTitle}>{NAV.proof.label}</h1>
      ) : route.page === "plugins" ? (
        <h1 className={barTitle}>{NAV.plugins.label}</h1>
      ) : route.page === "workspaces" ? (
        <h1 className={barTitle}>{NAV.workspaces.label}</h1>
      ) : route.page === "team" ? (
        <h1 className={barTitle}>{NAV.team.label}</h1>
      ) : route.page === "herdr" ? (
        <h1 className={barTitle}>{NAV.live.label}</h1>
      ) : route.page === "rooms" ? (
        <h1 className={barTitle}>{NAV.rooms.label}</h1>
      ) : route.page === "tasks" ? (
        <h1 className={barTitle}>{NAV.tasks.label}</h1>
      ) : route.page === "chats" ? (
        <h1 className={barTitle}>{NAV.chats.label}</h1>
      ) : route.page === "pair" ? (
        <h1 className={barTitle}>{NAV.pair.label}</h1>
      ) : route.page === "data" ? (
        <h1 className={barTitle}>{NAV.data.label}</h1>
      ) : route.page === "office" ? (
        <h1 className={barTitle}>{NAV.office.label}</h1>
      ) : route.page === "wbot" && wsBot ? (
        <div className="flex min-w-0 items-center gap-3">
          <BotAvatar of={wsBot.cwd} size={30} />
          <div className="min-w-0">
            <h1 className="truncate text-[15px] leading-tight font-semibold">{wsBot.name}</h1>
            <p className="truncate text-[12px] text-faint">{ws?.name}</p>
          </div>
        </div>
      ) : route.page === "home" ? (
        <h1 className={barTitle}>{ws ? ws.name : NAV.home.label}</h1>
      ) : route.page === "bots" ? (
        <h1 className={barTitle}>{ws ? ws.name : NAV.bots.label}</h1>
      ) : route.page === "bot" ? (
        <div className="flex min-w-0 items-center gap-3">
          <Crumb href="#/bots" label={NAV.bots.label} />
          <BotAvatar of={route.key} size={30} />
          <div className="min-w-0">
            <h1 className="truncate text-[15px] leading-tight font-semibold">{botName(route.key)}</h1>
            <p className="truncate text-[12px] text-faint">{route.key.startsWith("oracle:") ? t("Oracle") : shortPath(route.key)}</p>
          </div>
        </div>
      ) : (
        <>
        {/* on a phone the top bar has its own back arrow to Chats: two chevrons side by side read as a glitch */}
        <Crumb
          href={current?.cwd ? `#/bot/${encodeURIComponent(botKeyOf(current.cwd).key)}` : "#/"}
          label={current?.cwd ? botKeyOf(current.cwd).name : NAV.home.label}
          className="max-sm:hidden"
        />
        <SessionHeading
          route={route}
          session={current}
          cwd={cwd}
          live={live}
          pinned={Boolean(sessionId && prefs.pinnedSessions.includes(sessionId))}
          onPin={() => sessionId && togglePin("pinnedSessions", sessionId)}
        />
        </>
      )}
    </>
  );
}
