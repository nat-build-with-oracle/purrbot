// A team workspace's home page: Classic's bot cards by team, and the newer looks' Bots-page layout.
import { useActions, useMenu } from "../ContextMenu";
import { Crown, Plus, Search } from "lucide-react";
import { useState } from "react";
import { type SessionInfo, type Workspace, type WsBot } from "../api";
import { BotAvatar, useTint } from "../identity";
import { titleOf } from "../lib";
import { Section } from "../ui";
import { ago, shortPath } from "../util";
import { GithubLink, useGithub } from "../github";
import { NEW_FRAME } from "../look";
import { Pill, SiteSessionRow } from "../Home";
import { useWorkspace, tagPrefix } from "./context";
import { PURPLE, siteBtn, SITE_MAIN } from "./siteParts";

// Home of a team workspace: every bot as a card, by team.
export function WorkspaceHome({ sessions }: { sessions: SessionInfo[] | null }) {
  const menu = useMenu();
  const actions = useActions();
  const { ws } = useWorkspace();
  if (!ws) return <div className="flex-1" />;
  if (NEW_FRAME) return <SiteWorkspaceHome ws={ws} sessions={sessions} />;
  const teams = [...new Set(ws.bots.map((b) => b.team ?? ws.name))];
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-[1080px] px-8 pt-12 pb-16">
        <div className="flex items-start gap-4">
          <h2 className="min-w-0 flex-1 page-title text-[44px] leading-[1.05] font-bold tracking-[-0.03em]">{ws.name}</h2>
          {ws.source.type === "charter" && (
            <a href="#/team" className="mt-2 flex shrink-0 items-center gap-2 rounded-full border border-line px-4 py-2 text-[14px] font-semibold text-soft hover:text-ink">
              Team control
            </a>
          )}
          <AwakenAllOrb bots={ws.bots} />
          <a href="#/newbot" className="mt-2 flex shrink-0 items-center gap-2 rounded-full bg-ginger-fill px-4 py-2 text-[14px] font-semibold text-ginger-ink hover:bg-ginger-hover">
            <Plus size={16} strokeWidth={2.4} /> New bot
          </a>
        </div>
        <p className="mt-3 text-[15px] text-soft tabular">
          {ws.bots.length} bots · {teams.length} {teams.length === 1 ? "team" : "teams"} · {(sessions ?? []).length} sessions started here ·
          {ws.source.type === "manual" ? (
            "made in purrbot"
          ) : (
            <>
              imported from {ws.source.type === "charter" ? "the team charter" : ws.source.type === "openbot" ? "an OpenBot import" : "a team file"} <span className="font-mono text-[13px]">{shortPath(ws.source.path)}</span>
              <GithubLink path={ws.source.path} className="ml-2 align-middle font-mono text-[13px]" />
            </>
          )}
        </p>
        {teams.map((t) => (
          <Section key={t} title={teams.length === 1 ? "Bots" : t} note={`${ws.bots.filter((b) => (b.team ?? ws.name) === t).length}`} wide>
            {ws.bots
              .filter((b) => (b.team ?? ws.name) === t)
              .map((b) => (
                <WsBotCard key={b.id} bot={b} count={(sessions ?? []).filter((x) => x.tag === `${tagPrefix(ws.id)}${b.id}`).length} onMenu={(e) => menu.open(e, actions.forBot(b))} />
              ))}
          </Section>
        ))}
      </div>
    </div>
  );
}

// "Awaken all" as the team's orb: every bot of the workspace circles a golden core, as many as there are bots.
function AwakenAllOrb({ bots }: { bots: WsBot[] }) {
  const n = bots.length;
  // faces small enough to sit apart on the ring and inside the pill (Nat: "อะไร UI อะไรเนี่ย": 5 faces of 20 px on a
  // 60 px ring overlapped and stuck out of the button)
  const ring = 56, face = n <= 3 ? 18 : n <= 6 ? 15 : n <= 10 ? 12 : 10, r = ring / 2 - face / 2 - 1;
  return (
    <a
      href="#/awaken?all=1"
      title={`Awaken all ${n} bots`}
      className="orb-btn group mt-0.5 flex shrink-0 items-center gap-3 rounded-full border border-[color-mix(in_oklab,var(--ginger-fill)_45%,var(--line))] bg-[radial-gradient(120%_140%_at_0%_50%,color-mix(in_oklab,var(--ginger-fill)_18%,transparent),transparent_70%)] py-1.5 pr-5 pl-1.5 transition-shadow duration-300 hover:shadow-[0_0_28px_-6px_var(--ginger-fill)]"
    >
      <span className="relative grid shrink-0 place-items-center" style={{ width: ring, height: ring }}>
        <span className="orb-core absolute size-[16px] rounded-full bg-[radial-gradient(circle_at_40%_35%,#fff6dc,#f6b25a_45%,#c4600e_80%)] shadow-[0_0_18px_4px_color-mix(in_oklab,#f6b25a_60%,transparent)]" />
        <span className="orb-ring absolute inset-0">
          {bots.map((b, i) => {
            const a = (360 / Math.max(n, 1)) * i;
            return (
              <span
                key={b.id}
                className="absolute top-1/2 left-1/2"
                style={{ width: face, height: face, margin: -face / 2, transform: `rotate(${a}deg) translateY(${-r}px) rotate(${-a}deg)` }}
              >
                <span className="orb-face block size-full">
                  <BotAvatar of={b.cwd} size={face} className="drop-shadow-[0_2px_4px_rgba(0,0,0,0.5)]" />
                </span>
              </span>
            );
          })}
        </span>
      </span>
      <span className="flex flex-col leading-tight">
        <span className="text-[14.5px] font-semibold">✦ Awaken all</span>
        <span className="text-[12px] text-faint tabular">{n} {n === 1 ? "bot" : "bots"} together</span>
      </span>
    </a>
  );
}

// One bot as a card: a band in the avatar's own color with the avatar big on it, then who it is.
function WsBotCard({ bot, count, onMenu }: { bot: WsBot; count: number; onMenu: (e: React.MouseEvent) => void }) {
  const tint = useTint(bot.cwd) ?? "var(--ginger-fill)";
  return (
    <a
      href={`#/wbot/${bot.id}`}
      onContextMenu={onMenu}
      style={{ "--tint": tint } as React.CSSProperties}
      className="group flex flex-col overflow-hidden rounded-3xl border border-[color-mix(in_oklab,var(--tint)_28%,var(--line))] bg-bg transition-[box-shadow,translate] duration-200 hover:-translate-y-0.5 hover:shadow-[0_18px_40px_-22px_var(--tint)]"
    >
      <span className="relative grid h-[132px] place-items-center bg-[radial-gradient(120%_90%_at_50%_0%,color-mix(in_oklab,var(--tint)_38%,var(--bg)),color-mix(in_oklab,var(--tint)_16%,var(--bg)))]">
        <BotAvatar of={bot.cwd} size={104} className="drop-shadow-[0_10px_14px_color-mix(in_oklab,var(--tint)_45%,transparent)] transition-transform duration-200 group-hover:scale-105" />
        {bot.chief && (
          <span className="absolute top-3 left-3 flex items-center gap-1 rounded-full bg-bg/85 px-2 py-0.5 text-[11.5px] font-semibold text-ginger">
            <Crown size={11} /> Lead
          </span>
        )}
        {count > 0 && (
          <span className="absolute top-3 right-3 rounded-full bg-bg/85 px-2 py-0.5 text-[11.5px] font-medium text-soft tabular">
            {count} {count === 1 ? "session" : "sessions"}
          </span>
        )}
      </span>
      <span className="flex flex-1 flex-col gap-2 p-5">
        <span className="min-w-0">
          <span className="block truncate text-[17px] leading-tight font-semibold">{bot.name}</span>
          <span className="mt-1 block truncate text-[13px] text-faint">{bot.title}</span>
        </span>
        <span className="line-clamp-2 text-[13px] leading-relaxed text-soft">{bot.soul ?? "No soul text."}</span>
        <GithubLink path={bot.cwd} inCard showMissing className="mt-auto pt-1 font-mono text-[11.5px]" />
        <span className="truncate font-mono text-[11.5px] text-faint">
          {bot.model ?? "default model"}
          {bot.token ? ` · token ${bot.token}` : ""}
          {bot.machine ? ` · ${bot.machine}` : ""}
        </span>
      </span>
    </a>
  );
}

// The team's home in the newer looks, laid out like the Bots page (Home.tsx SiteHome): the team's name and counts, its
// bots as cards and the sessions started here, with the team's own buttons (Team control, Awaken all, New bot)
function SiteWorkspaceHome({ ws, sessions }: { ws: Workspace; sessions: SessionInfo[] | null }) {
  const menu = useMenu();
  const actions = useActions();
  const [q, setQ] = useState("");
  const [team, setTeam] = useState<string | null>(null);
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
        <Plus size={PURPLE ? 16 : 14} strokeWidth={PURPLE ? 2.6 : 2.1} /> New bot
      </a>
    </>
  );
  const empty = sessions && !list.length && (
    <p className="mt-6 text-center text-[14px] text-soft">{sessions.length ? `No session matches “${q}”.` : "No session yet. Open a bot and start one with New chat."}</p>
  );
  if (PURPLE) {
    const shown = ws.bots.filter((b) => (team === null || (b.team ?? ws.name) === team) && match(b));
    return (
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="flex flex-col gap-[18px] px-14 pt-3 pb-14 max-md:px-6">
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div className="flex min-w-0 flex-col gap-3">
              <h2 className="page-title text-[60px] leading-[60px]">{ws.name}</h2>
              <p className="text-[15px] leading-5 font-medium text-soft tabular">{counts}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">{buttons}</div>
          </div>
          {teams.length > 1 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              {[null, ...teams].map((x) => {
                const on = team === x;
                return (
                  <button
                    key={x ?? "(all)"}
                    type="button"
                    onClick={() => setTeam(x)}
                    aria-pressed={on}
                    className={`flex items-center gap-[7px] rounded-[22px] px-[15px] py-2 text-[13px] leading-4 ${on ? "bg-ink font-bold text-bg" : "font-medium text-soft hover:bg-select"}`}
                  >
                    {x ?? "All"}
                    <span className={`font-medium tabular ${on ? "text-[#b9b8cc] dark:text-[#5d6076]" : "text-faint"}`}>{ws.bots.filter((b) => x === null || (b.team ?? ws.name) === x).length}</span>
                  </button>
                );
              })}
            </div>
          )}
          {shown.length > 0 ? (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3.5">{shown.map(card)}</div>
          ) : (
            <p className="py-6 text-[14px] text-soft">{ws.bots.length ? `No bot matches “${q}”.` : "No bot yet. New bot adds one."}</p>
          )}
          <div className="flex flex-col gap-1.5 pt-1">
            <div className="flex items-center gap-3.5">
              <p className="shrink-0 text-[15px] leading-5 font-semibold">
                All sessions <span className="font-medium text-faint tabular">{sessions?.length ?? ""}</span>
              </p>
              <label className="flex h-10 min-w-0 flex-1 items-center gap-2.5 rounded-xl border border-[#dcddeb] bg-field px-3.5 dark:border-line">
                <Search size={16} className="shrink-0 text-faint" />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a bot or a session" className="min-w-0 flex-1 bg-transparent text-[14px] leading-[18px] outline-none placeholder:text-faint" />
              </label>
            </div>
            <div>{rows}</div>
            {empty}
          </div>
        </div>
      </div>
    );
  }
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
  if (PURPLE)
    return (
      <a {...common} className="group flex min-w-0 flex-col gap-3 rounded-2xl border border-line bg-card p-[18px] transition-shadow duration-150 hover:shadow-[0_8px_28px_-18px_rgb(37_36_59/0.35)]">
        <div className="flex items-center gap-3">
          <BotAvatar of={bot.cwd} size={40} />
          <div className="flex min-w-0 flex-1 flex-col items-start gap-[5px]">
            <p className="max-w-full truncate text-[16px] leading-5 font-semibold">{bot.name}</p>
            <Pill tone="rest" label={state} />
          </div>
        </div>
        <p className="truncate font-mono text-[11.5px] leading-[15px] text-soft">{where}</p>
        <p className="truncate text-[13px] leading-4 font-medium text-soft tabular">{stats}</p>
      </a>
    );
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
