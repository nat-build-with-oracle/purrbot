// The sidebar's History in every look (Nat 2026-12-08: "make ux menu consistency of each theme"): a heading with
// "All chats", then the sessions, pinned first and then the newest, archived ones left out (the Bots page still lists
// them). Each row is the bot's face, the session's title and, when it has one, its state: a dot when live in herdr,
// "working" or "needs you" in words. Only sizes and colours differ per look.
import { useMemo, useState } from "react";
import { type HistoryFilter, isMine, looksAgent, openedHere, readHistoryFilter, saveHistoryFilter } from "../lib/mine";
import { type HerdrAgent, type Prefs, type SessionInfo } from "../lib/api";
import { useActions, useMenu } from "../components/ContextMenu";
import { BotAvatar } from "../components/identity";
import { DOT, titleOf } from "../lib/lib";
import { LOOK } from "../lib/look";
import { t } from "../lib/i18n";

const P = LOOK === "purple";

export function History({
  sessions,
  error,
  activeId,
  prefs,
  herdr,
  working = [],
  waiting = [],
}: {
  sessions: SessionInfo[] | null;
  error: string | null;
  activeId: string | null;
  prefs: Prefs;
  herdr: HerdrAgent[];
  working?: string[];
  waiting?: string[];
}) {
  const menu = useMenu();
  const actions = useActions();
  // Yours by default (lib/mine.ts): the chats a human started or spoke in, or opened in this browser, plus any that asks
  // you or is pinned. All = every session on the machine, as before (Nat 2026-12-11).
  const [filter, setFilter] = useState<HistoryFilter>(readHistoryFilter);
  const flip = () => {
    const next = filter === "mine" ? "all" : "mine";
    setFilter(next);
    saveHistoryFilter(next);
  };
  const history = useMemo(() => {
    const archived = new Set(prefs.archivedSessions ?? []);
    const opened = openedHere();
    const keep = (s: SessionInfo) => filter === "all" || isMine(s, opened) || waiting.includes(s.sessionId) || prefs.pinnedSessions.includes(s.sessionId);
    const list = (sessions ?? []).filter((s) => !archived.has(s.sessionId) && keep(s));
    const pinned = prefs.pinnedSessions.map((id) => list.find((s) => s.sessionId === id)).filter((s): s is SessionInfo => Boolean(s));
    const rest = list.filter((s) => !prefs.pinnedSessions.includes(s.sessionId)).sort((a, b) => b.lastModified - a.lastModified);
    return [...pinned, ...rest].slice(0, filter === "all" ? 80 : 8);
  }, [sessions, prefs.pinnedSessions, prefs.archivedSessions, filter, waiting]);
  const inHerdr = new Set(herdr.map((a) => a.sessionId));

  return (
    <>
      <div className={`flex shrink-0 items-center justify-between ${P ? "px-1.5 pb-1.5" : "px-2 pb-1.5"}`}>
        <p className={P ? "text-[14px] leading-[18px] font-semibold" : "text-[13px] leading-4 font-medium text-faint"}>{t("History")}</p>
        <button
          type="button"
          onClick={flip}
          aria-pressed={filter === "all"}
          title={filter === "mine" ? t("Show every session on this computer") : t("Show only your chats")}
          className={P ? "hit text-[12.5px] leading-4 font-semibold text-[#5132bb] hover:underline dark:text-ginger" : "hit text-[12.5px] leading-4 text-soft hover:text-ink hover:underline"}
        >
          {filter === "mine" ? t("Yours · show all") : t("All · show yours")}
        </button>
      </div>
      {error && <p className="px-2 py-1 text-[12.5px] text-danger">{t("Could not list sessions: @error", { "@error": error })}</p>}
      {!sessions && !error && <p className="px-2 py-1 text-[12.5px] text-faint">{t("Loading…")}</p>}
      {sessions && !history.length && <p className="px-2 py-1 text-[12.5px] text-faint">{filter === "mine" ? t("None of yours yet.") : t("No sessions yet.")}</p>}
      {history.map((s) => {
        const id = s.sessionId;
        const state = waiting.includes(id) ? "waiting" : working.includes(id) ? "working" : inHerdr.has(id) ? "live" : null;
        return (
          <a
            key={id}
            href={`#/s/${id}`}
            onContextMenu={(e) => menu.open(e, actions.forSession(s))}
            title={s.cwd ? `${titleOf(s)}\n${s.cwd}` : titleOf(s)}
            aria-current={id === activeId ? "page" : undefined}
            className={`flex shrink-0 items-center gap-2.5 rounded-[9px] px-2 row-side row-text-14 leading-[18px] ${id === activeId ? "site-active bg-select text-ink" : "hover:bg-raise"}`}
          >
            <BotAvatar of={s.cwd ?? ""} size={18} />
            <span className="min-w-0 flex-1 truncate">{titleOf(s)}</span>
            {/* a guess for old sessions with no record (lib/mine.ts looksAgent): display only */}
            {filter === "all" && looksAgent(s) && !state && <span className="shrink-0 text-[11.5px] leading-4 text-faint">{t("agent")}</span>}
            {state === "live" && <span title={t("live in herdr")} className={`size-[7px] shrink-0 rounded-full ${DOT.idle}`} />}
            {state === "working" && <span className="shrink-0 text-[12px] leading-4 font-semibold text-ginger">{t("working")}</span>}
            {state === "waiting" && <span className="shrink-0 text-[12px] leading-4 font-semibold text-[#965010] dark:text-[#f0b35a]">{t("needs you")}</span>}
          </a>
        );
      })}
    </>
  );
}
