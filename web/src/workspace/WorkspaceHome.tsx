// A team workspace's home page, laid out like the Bots page in every look.
import { useActions, useMenu } from "../ContextMenu";
import { Plus, Search } from "lucide-react";
import { useState } from "react";
import { type SessionInfo, type Workspace, type WsBot } from "../api";
import { BotAvatar } from "../identity";
import { titleOf } from "../lib";
import { ago, shortPath } from "../util";
import { GithubLink, useGithub } from "../github";
import { SiteSessionRow } from "../Home";
import { useWorkspace, tagPrefix } from "./context";
import { siteBtn, SITE_MAIN } from "./siteParts";

// Home of a team workspace: every bot as a card, by team.
export function WorkspaceHome({ sessions }: { sessions: SessionInfo[] | null }) {
  const { ws } = useWorkspace();
  if (!ws) return <div className="flex-1" />;
  return <SiteWorkspaceHome ws={ws} sessions={sessions} />;
}



// The team's home in the newer looks, laid out like the Bots page (Home.tsx SiteHome): the team's name and counts, its
// bots as cards and the sessions started here, with the team's own buttons (Team control, Awaken all, New bot)
function SiteWorkspaceHome({ ws, sessions }: { ws: Workspace; sessions: SessionInfo[] | null }) {
  const menu = useMenu();
  const actions = useActions();
  const [q, setQ] = useState("");
  const teams = [...new Set(ws.bots.map((b) => b.team ?? ws.name))];
  const t = q.trim().toLowerCase();
  const prefix = tagPrefix(ws.id);
  const mineOf = (b: WsBot) => (sessions ?? []).filter((x) => x.tag === `${prefix}${b.id}`);
  const match = (b: WsBot) => !t || [b.name, b.title ?? "", ...(b.aliases ?? [])].some((n) => n.toLowerCase().includes(t));
  const list = (sessions ?? []).filter((s) => !t || titleOf(s).toLowerCase().includes(t) || (s.cwd ?? "").toLowerCase().includes(t)).sort((a, b) => b.lastModified - a.lastModified);
  const rows = list.slice(0, 120).map((s, i) => <SiteSessionRow key={s.sessionId} s={s} last={i === Math.min(list.length, 120) - 1} />);
  const card = (b: WsBot) => <WsSiteBotCard key={b.id} bot={b} team={b.team ?? ws.name} sessions={mineOf(b)} onMenu={(e) => menu.open(e, actions.forBot(b))} />;
  const counts = (
    <>
      {ws.bots.length} bots · {teams.length} {teams.length === 1 ? "team" : "teams"} · {(sessions ?? []).length} sessions started here ·{" "}
      {ws.source.type === "manual" ? (
        "made in purrbot"
      ) : (
        <>
          imported from {ws.source.type === "charter" ? "the team charter" : ws.source.type === "openbot" ? "an OpenBot import" : "a team file"}{" "}
          <span className="font-mono text-[0.92em]">{shortPath(ws.source.path)}</span>
          <GithubLink path={ws.source.path} className="ml-2 align-middle font-mono text-[0.92em]" />
        </>
      )}
    </>
  );
  const buttons = (
    <>
      {ws.source.type === "charter" && (
        <a href="#/team" className={siteBtn()}>
          Team control
        </a>
      )}
      {/* the orb is Classic's; here Awaken all is a quiet button beside New bot, as the Bots page has no orb */}
      <a href="#/awaken?all=1" title={`Awaken all ${ws.bots.length} bots together`} className={siteBtn()}>
        <span className="text-ginger">✦</span> Awaken all
      </a>
      <a href="#/newbot" className={SITE_MAIN}>
        <Plus size={14} strokeWidth={2.1} /> New bot
      </a>
    </>
  );
  const empty = sessions && !list.length && (
    <p className="mt-6 text-center text-[14px] text-soft">{sessions.length ? `No session matches “${q}”.` : "No session yet. Open a bot and start one with New chat."}</p>
  );
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex max-w-[904px] flex-col gap-[26px] px-8 pt-[52px] pb-16">
        <div className="flex flex-wrap items-end gap-4">
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <h2 className="page-title text-[34px] leading-10">{ws.name}</h2>
            <p className="text-[14px] leading-[18px] text-mute tabular">{counts}</p>
          </div>
          {buttons}
        </div>
        <label className="flex h-11 shrink-0 items-center gap-2.5 rounded-xl border border-line bg-field px-3.5">
          <Search size={16} className="shrink-0 text-mute" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a bot or a session" className="min-w-0 flex-1 bg-transparent text-[14.5px] leading-[18px] outline-none placeholder:text-faint" />
        </label>
        {teams.map((x) => {
          const bots = ws.bots.filter((b) => (b.team ?? ws.name) === x && match(b));
          if (!bots.length) return null;
          return (
            <section key={x} className="flex flex-col gap-3">
              <div className="flex items-baseline gap-2.5">
                <h3 className="text-[14px] leading-[18px] font-medium">{teams.length === 1 ? "Bots" : x}</h3>
                <span className="text-[13px] leading-4 text-faint tabular">{bots.length}</span>
              </div>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(232px,1fr))] gap-3">{bots.map(card)}</div>
            </section>
          );
        })}
        <section className="flex flex-col gap-1.5">
          <div className="flex items-baseline gap-2.5 pb-1">
            <h3 className="text-[14px] leading-[18px] font-medium">All sessions</h3>
            <span className="text-[13px] leading-4 text-faint">newest first</span>
          </div>
          <div>{rows}</div>
          {empty}
        </section>
      </div>
    </div>
  );
}

// A team bot as a Bots-page card (Home.tsx SiteBotCard): face, name, state, where it lives (its GitHub repo when it has
// one), sessions. Its title, folder, model and token are in the tooltip, as in the sidebar; it opens the bot's page.
function WsSiteBotCard({ bot, team, sessions, onMenu }: { bot: WsBot; team: string; sessions: SessionInfo[]; onMenu: (e: React.MouseEvent) => void }) {
  const gh = useGithub(bot.cwd);
  const last = sessions.reduce((m, s) => Math.max(m, s.lastModified), 0);
  const state = bot.chief ? `Lead · ${team}` : last ? `last ${ago(last)}` : "no sessions yet";
  const where = gh ? <GithubLink path={bot.cwd} inCard className="max-w-full align-top" /> : shortPath(bot.cwd);
  const stats = [`${sessions.length} session${sessions.length === 1 ? "" : "s"}`, bot.model, bot.machine].filter(Boolean).join(" · ");
  const common = {
    href: `#/wbot/${bot.id}`,
    onContextMenu: onMenu,
    title: [bot.title, bot.cwd, bot.model, bot.token ? `token ${bot.token}` : null].filter(Boolean).join("\n"),
  };
  return (
    <a {...common} className="group flex min-w-0 flex-col gap-3.5 rounded-[14px] border border-line bg-card p-4 hover:bg-raise/50">
      <div className="flex items-center gap-3">
        <BotAvatar of={bot.cwd} size={34} />
        <div className="flex min-w-0 flex-1 flex-col gap-[3px]">
          <p className="truncate text-[15px] leading-[18px] font-medium">{bot.name}</p>
          <p className="truncate text-[13px] leading-4 text-faint">{state}</p>
        </div>
      </div>
      <div className="flex flex-col gap-[5px]">
        <p className="truncate font-mono text-[11.5px] leading-[15px] text-faint">{where}</p>
        <p className="truncate text-[13px] leading-4 text-mute tabular">{stats}</p>
      </div>
    </a>
  );
}
