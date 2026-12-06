// The Live board (the newer looks' herdr page, their Paper designs): a card for every live agent, grouped or in one grid,
// the ones that are not live under it, and the full herdr tree folded at the end.
import { ChevronRight, Monitor, RefreshCw, RotateCw } from "lucide-react";
import { type WsBot } from "../api";
import { copyText } from "../util";
import { go } from "../lib";
import { LOOK } from "../look";
import { backend, hosted } from "../host";
import { type Agent, type Space, type Sess, type MapData, cmdOf, toneOf, RANK, type Live } from "./model";
import { LiveCard } from "./LiveCard";

// the Live board's view of the page: herdr's answer, the page's state and handlers, the Classic tree to fold in
export type BoardProps = {
  data: MapData | null;
  error: string | null;
  loading: boolean;
  note: Record<string, string>;
  showStopped: boolean;
  setShowStopped: (v: boolean) => void;
  only: string | null;
  setOnly: (v: string | null) => void;
  allCards: boolean;
  setAllCards: (v: boolean) => void;
  tree: boolean;
  setTree: (v: boolean) => void;
  load: (fresh: boolean) => Promise<void>;
  say: (k: string, v: string) => void;
  openIn: (key: string, hs: string, workspace?: string, pane?: string) => Promise<void>;
  where: { bot: WsBot; at: { s: Sess; w: Space; a: Agent }[] }[];
  botOf: (a: Agent) => WsBot | undefined;
  sessions: Sess[];
  live: Sess[];
  stopped: Sess[];
  down: Sess[];
  machines: string[];
  machineBlock: (m: string) => React.ReactNode;
};

export function LiveBoard({ data, error, loading, note, showStopped, setShowStopped, only, setOnly, allCards, setAllCards, tree, setTree, load, say, openIn, where, botOf, sessions, live, stopped, down, machines, machineBlock }: BoardProps) {
  const P = LOOK === "purple";
  const ageS = data ? Math.max(0, Math.round((Date.now() - data.cachedAt) / 1000)) : 0;
  // every agent alive in a herdr pane, the ones waiting for you first, then working, then resting
  const cards: Live[] = [];
  for (const s of live) for (const w of s.workspaces) for (const a of w.agents) cards.push({ s, w, a, bot: botOf(a) });
  cards.sort((x, y) => RANK[toneOf(x.a.status)] - RANK[toneOf(y.a.status)]);
  const working = cards.filter((c) => c.a.status === "working").length;
  const need = cards.filter((c) => c.a.status === "blocked").length;
  // this machine first, machines that did not answer last, the rest by name
  const isDown = (m: string) => down.some((d) => d.machine === m);
  const allMachines = [...new Set(sessions.map((s) => s.machine))].sort((a, b) => (a === data?.machine ? -1 : b === data?.machine ? 1 : isDown(a) !== isDown(b) ? (isDown(a) ? 1 : -1) : a.localeCompare(b)));
  const pick = only && allMachines.includes(only) ? only : null;
  const mine = (m: string) => !pick || m === pick;
  const shown = cards.filter((c) => mine(c.s.machine));
  // what is not live: bots of this workspace in no pane, stopped herdr sessions here, remote machines that did not answer
  // (only once herdr has answered: before that every bot would look asleep)
  const offAll = data
    ? [
        ...where.filter((x) => !x.at.length).map(({ bot }) => ({ kind: "bot" as const, key: `bot:${bot.id}`, machine: bot.machine || data.machine, bot })),
        ...stopped.map((s) => ({ kind: "stopped" as const, key: `hs:${s.name}`, machine: s.machine, s })),
        ...down.map((s) => ({ kind: "down" as const, key: `down:${s.via}`, machine: s.machine, s })),
      ]
    : [];
  const off = offAll.filter((o) => mine(o.machine));
  const OFF_CAP = P ? 2 : 5;
  const offShown = showStopped ? off : off.slice(0, OFF_CAP);
  const CAP = 6;
  const local = !hosted || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(new URL(backend() || location.origin).hostname);
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
  const facts = data ? `${plural(allMachines.length, "machine")} · ${offAll.length} stopped · read ${ageS} s ago` : "reading herdr…";
  const needs = need > 0 && <span className="text-[#b7791f] dark:text-[#f0b35a]">{need === 1 ? "1 needs you" : `${need} need you`} · </span>;
  const card = (c: Live) => {
    const key = `${c.s.via ?? c.s.name}:${c.a.pane}`;
    return (
      <LiveCard
        key={key}
        c={c}
        note={note[key] ?? ""}
        onPane={() => void openIn(key, c.s.name, c.w.id, c.a.pane)}
        onCopy={() => (void copyText(cmdOf(c.s)), say(key, "copied"))}
      />
    );
  };
  // more cards than fit: a dashed bar that shows them all (Purple's design; the Claude look borrows it)
  const moreBar = (hidden: number) =>
    hidden > 0 && (
      <button
        type="button"
        onClick={() => setAllCards(!allCards)}
        className={`col-span-full flex h-[34px] items-center justify-center gap-2 rounded-xl border border-dashed text-[13px] leading-4 ${P ? "border-[#dcddeb] text-soft hover:border-ginger/40 dark:border-line" : "border-select text-mute hover:text-ink"}`}
      >
        {allCards ? (
          <span className={P ? "font-bold text-[#5132bb] dark:text-ginger" : "font-medium text-ink"}>Show fewer</span>
        ) : (
          <>
            {plural(hidden, "more live card")}
            <span className={P ? "font-bold text-[#5132bb] dark:text-ginger" : "font-medium text-ink"}>Show all</span>
          </>
        )}
      </button>
    );
  const empty = data && !shown.length && (
    <p className={`text-[14px] leading-5 ${P ? "text-soft" : "text-mute"}`}>{cards.length ? `No agent is live on ${pick} right now.` : "No agent is running in herdr right now."}</p>
  );
  const errorBox = error && <p className="rounded-xl border border-danger/30 bg-danger/10 px-3.5 py-2.5 text-[13px] leading-[18px] text-danger">Could not read herdr: {error}</p>;
  const stoppedNote = "Asleep bots, stopped herdr sessions and machines that do not answer.";
  const offRow = (o: (typeof off)[number]) => {
    const isDown = o.kind === "down";
    const name =
      o.kind === "bot" ? (
        <button type="button" title="Open this bot" onClick={() => go(`/wbot/${o.bot.id}`)} className="truncate text-left hover:underline">
          {o.bot.name}
        </button>
      ) : (
        <span className="truncate">{o.kind === "down" ? o.machine : o.s.name}</span>
      );
    const meta =
      o.kind === "bot" ? `${o.machine} · asleep, not in any herdr pane` : o.kind === "stopped" ? `${o.machine} · herdr session stopped` : `machine not answering · checked ${ageS} s ago`;
    const tip = o.kind === "down" ? [o.s.name, o.s.error, o.s.host].filter(Boolean).join(" · ") : undefined;
    return P ? (
      <div key={o.key} className="flex items-center gap-3 border-b border-select px-4 py-[9px] last:border-b-0">
        <span className={`size-2 shrink-0 rounded-full border-[1.5px] ${isDown ? "border-dashed border-danger" : "border-[#9a9bad]"}`} />
        <span className="flex w-[170px] min-w-0 shrink-0 text-[14px] leading-[18px] font-semibold">{name}</span>
        <span title={tip} className={`min-w-0 grow truncate font-mono text-[11.5px] leading-[15px] ${isDown ? "text-danger" : "text-soft"}`}>
          {meta}
        </span>
        {isDown && (
          <button type="button" disabled={loading} onClick={() => void load(true)} className="shrink-0 rounded-[9px] border border-[#dcddeb] px-3 py-[5px] text-[12.5px] leading-4 font-semibold hover:border-ginger/40 disabled:opacity-50 dark:border-line">
            Try again
          </button>
        )}
      </div>
    ) : (
      <div key={o.key} className="flex items-center gap-3 border-b border-line py-2.5 pr-3 pl-4 last:border-b-0">
        <span className="flex w-2.5 shrink-0 justify-center">
          <span className={`size-2 rounded-full border-[1.5px] ${isDown ? "border-dashed border-danger" : "border-faint"}`} />
        </span>
        <span className="flex w-[170px] min-w-0 shrink-0 text-[14px] leading-[18px] font-medium">{name}</span>
        <span title={tip} className={`min-w-0 grow truncate text-[13px] leading-4 ${isDown ? "text-danger" : "text-faint"}`}>
          {meta}
        </span>
        {isDown && (
          <button type="button" disabled={loading} onClick={() => void load(true)} className="h-7 shrink-0 rounded-[7px] border border-select px-3 text-[13px] leading-4 hover:bg-raise disabled:opacity-50">
            Try again
          </button>
        )}
      </div>
    );
  };
  const showAllOff = off.length > OFF_CAP && (
    <button type="button" onClick={() => setShowStopped(!showStopped)} className={P ? "text-[13px] leading-4 font-bold text-[#5132bb] hover:underline dark:text-ginger" : "text-[13px] leading-4 text-soft hover:text-ink"}>
      {showStopped ? "Show fewer" : P ? "Show all" : `Show all ${off.length}`}
    </button>
  );
  // the full herdr tree, folded: copy a session's command, open a session, workspace or pane in WezTerm
  const treeBlock = live.length > 0 && (
    <section className="flex flex-col gap-3">
      <button type="button" aria-expanded={tree} onClick={() => setTree(!tree)} className={`flex items-center gap-1.5 self-start text-[13px] leading-4 hover:text-ink ${P ? "font-bold text-soft" : "text-soft"}`}>
        <ChevronRight size={14} className={`shrink-0 transition-transform ${tree ? "rotate-90" : ""}`} />
        herdr sessions · {live.length} running{stopped.length ? `, ${stopped.length} stopped` : ""}
        <span className="font-normal text-faint">· copy a command, open one in WezTerm</span>
      </button>
      {tree && <div>{machines.map(machineBlock)}</div>}
    </section>
  );

  // Purple (lilac), its Paper design: "HERDR SESSIONS", a heavy "N live, N working.", Refresh and the machine pills on the
  // right, one grid of cards, then the stopped list.
  if (P)
    return (
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="flex flex-col gap-[18px] px-14 pt-3 pb-14 max-[700px]:px-5">
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div className="flex min-w-0 flex-col gap-2.5">
              <p className="text-[11.5px] leading-[14px] font-bold tracking-[0.08em] text-faint uppercase">herdr sessions</p>
              <h2 className="page-title text-[56px] leading-[58px] max-[700px]:text-[40px] max-[700px]:leading-[44px]">
                {data ? (
                  <>
                    {cards.length} live, <span className="text-ginger">{working} working.</span>
                  </>
                ) : (
                  "Live board"
                )}
              </h2>
              <p className="text-[14px] leading-5 text-soft tabular">
                {needs}
                {facts}
              </p>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-3">
              <button
                type="button"
                onClick={() => void load(true)}
                disabled={loading}
                className="flex items-center gap-[7px] rounded-[22px] border border-[#dcddeb] bg-card px-3.5 py-2 text-[13px] leading-4 font-bold hover:border-ginger/40 dark:border-line"
              >
                <RefreshCw size={14} strokeWidth={2} className={loading ? "animate-spin" : ""} /> Refresh
              </button>
              {allMachines.length > 1 && (
                <div role="tablist" aria-label="Machine" className="flex flex-wrap justify-end gap-1.5">
                  {[null, ...allMachines].map((m) => (
                    <button
                      key={m ?? "all"}
                      type="button"
                      role="tab"
                      aria-selected={pick === m}
                      onClick={() => setOnly(m)}
                      className={`rounded-[22px] text-[13px] leading-4 font-bold ${pick === m ? "bg-ink px-3.5 py-[7px] text-bg" : "border border-[#dcddeb] bg-card px-[13px] py-1.5 hover:border-ginger/40 dark:border-line"}`}
                    >
                      {m ?? "All"}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
          {errorBox}
          {empty}
          {shown.length > 0 && (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3.5">
              {(allCards ? shown : shown.slice(0, CAP)).map(card)}
              {moreBar(shown.length - CAP)}
            </div>
          )}
          {off.length > 0 && (
            <div className="flex flex-col gap-2.5">
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                <div className="flex items-center gap-2.5">
                  <h3 className="text-[15px] leading-5 font-bold">Stopped · {off.length}</h3>
                  {showAllOff}
                </div>
                <p className="text-[12.5px] leading-4 text-soft">{stoppedNote}</p>
              </div>
              <div className="flex flex-col rounded-2xl border border-line bg-card">{offShown.map(offRow)}</div>
            </div>
          )}
          {treeBlock}
        </div>
      </div>
    );

  // The Claude look (flame) and Build with Oracle, its Paper design (c · 10): "N live, N working" in the serif, the machine
  // switch and a round refresh, the cards under each machine, then the stopped list.
  const groups = (pick ? [pick] : allMachines).map((m) => ({ m, cards: shown.filter((c) => c.s.machine === m) })).filter((g) => g.cards.length);
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex max-w-[944px] flex-col gap-[22px] px-8 pt-9 pb-12">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <h2 className="page-title text-[34px] leading-10">{data ? `${cards.length} live, ${working} working` : "Live board"}</h2>
            <p className="text-[14px] leading-[18px] text-mute tabular">
              {needs}
              {facts}
            </p>
          </div>
          {allMachines.length > 1 && (
            <div role="tablist" aria-label="Machine" className="flex max-w-full gap-0.5 overflow-x-auto rounded-[10px] bg-raise/60 p-[3px]">
              {[null, ...allMachines].map((m) => (
                <button
                  key={m ?? "all"}
                  type="button"
                  role="tab"
                  aria-selected={pick === m}
                  onClick={() => setOnly(m)}
                  className={`shrink-0 rounded-lg px-[11px] py-[5px] text-[13px] leading-4 ${pick === m ? "bg-card font-medium text-ink dark:bg-select" : "text-soft hover:text-ink"}`}
                >
                  {m ?? "All"}
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            title="Read herdr again"
            aria-label="Refresh"
            onClick={() => void load(true)}
            disabled={loading}
            className="grid size-[34px] shrink-0 place-items-center rounded-[9px] border border-select hover:bg-raise"
          >
            <RotateCw size={15} strokeWidth={1.6} className={loading ? "animate-spin" : ""} />
          </button>
        </div>
        {errorBox}
        {empty}
        {groups.map(({ m, cards: list }) => (
          <section key={m} className="flex flex-col gap-2.5">
            <div className="flex items-center gap-2">
              <Monitor size={15} strokeWidth={1.6} className="shrink-0 text-soft" />
              <h3 className="text-[14px] leading-[18px] font-medium">{m}</h3>
              <span className="text-[13px] leading-4 text-faint">
                {m === data?.machine ? `${local ? "this computer" : "purrbot runs here"} · ` : ""}
                {list.length} live
              </span>
            </div>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-3">
              {(allCards ? list : list.slice(0, CAP)).map(card)}
              {moreBar(list.length - CAP)}
            </div>
          </section>
        ))}
        {off.length > 0 && (
          <section className="flex flex-col gap-2.5">
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
              <h3 className="text-[14px] leading-[18px] font-medium">Stopped · {off.length}</h3>
              <p className="min-w-0 flex-1 text-[13px] leading-4 text-faint">{stoppedNote}</p>
              {showAllOff}
            </div>
            <div className="flex flex-col overflow-hidden rounded-[14px] border border-raise">{offShown.map(offRow)}</div>
          </section>
        )}
        {treeBlock}
      </div>
    </div>
  );
}
