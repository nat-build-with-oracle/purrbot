// Home (Nat 2026-12-11: "too much, too messy"): what needs you, then your own chats, then a quiet way to everything
// else. It answers "do I have to do anything, and where was I?"; the full views (every bot, every chat on the machine)
// are one link away and unchanged. New chat lives in the sidebar, once.
import { useMemo } from "react";
import { setData, useData } from "../lib/data";
import type { BusEventType } from "../lib/bus";
import { type HerdrAgent, type SessionInfo, answerApproval, getWaitingInfo } from "../lib/api";
import { needsYou, titleOf } from "../lib/lib";
import { isMine, openedHere } from "../lib/mine";
import { t } from "../lib/i18n";
import { SiteSessionRow } from "./Home";

type Waiting = Awaited<ReturnType<typeof getWaitingInfo>>[number];
const YOURS = 5;
const ASK_EVENTS: BusEventType[] = ["approvals.changed"];

export function CalmHome({ sessions, error, herdr }: { sessions: SessionInfo[] | null; error: string | null; herdr: HerdrAgent[] }) {
  // the permission cards waiting (the bell shows the same); again when the bus says a card came or went
  const { data: asks = [] } = useData<Waiting[]>("approvals", getWaitingInfo, { on: ASK_EVENTS });
  const setAsks = (f: (l: Waiting[]) => Waiting[]) => setData("approvals", f(asks));
  const answer = (id: string, allow: boolean) => answerApproval(id, allow).then(() => setAsks((l) => l.filter((a) => a.id !== id)), (e) => alert((e as Error).message));
  // herdr panes stopped at a question (blocked) whose session is not already a card above
  const blocked = herdr.filter((a) => needsYou(a) && !asks.some((x) => x.session === a.sessionId));
  const byId = useMemo(() => new Map((sessions ?? []).map((s) => [s.sessionId, s])), [sessions]);
  const yours = useMemo(() => {
    const opened = openedHere();
    return (sessions ?? []).filter((s) => isMine(s, opened)).slice(0, YOURS);
  }, [sessions]);
  const need = asks.length + blocked.length;

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex max-w-[760px] flex-col gap-8 px-8 pt-12 pb-16 max-sm:px-4 max-sm:pt-6">
        <header className="flex flex-col gap-1.5">
          <h2 className="page-title text-[30px] leading-9">{need ? (need === 1 ? t("1 thing needs you") : t("@n things need you", { "@n": need })) : t("Nothing needs you")}</h2>
          <p className="text-[14px] leading-[18px] text-mute">{t("Your chats are below. Everything else is under All.")}</p>
        </header>

        {need > 0 && (
          <section aria-label={t("Needs your OK")} className="flex flex-col gap-2">
            <h3 className="text-[14px] leading-[18px] font-medium">{t("Needs your OK")}</h3>
            {asks.map((a) => {
              const s = a.session ? byId.get(a.session) : undefined;
              return (
                <div key={a.id} className="flex items-center gap-3 rounded-xl border border-[#ecd9b8] bg-card px-4 py-3 dark:border-[#3b3326]">
                  <a href={a.session ? `#/s/${a.session}` : "#/"} className="min-w-0 flex-1 hover:underline">
                    <span className="block truncate text-[14.5px] leading-[18px]">{t("Use @tool?", { "@tool": a.tool })}</span>
                    <span className="block truncate text-[13px] leading-4 text-mute">{s ? titleOf(s) : (a.cwd ?? "")}</span>
                  </a>
                  <button type="button" onClick={() => answer(a.id, false)} className="shrink-0 rounded-lg border border-line px-3 py-1.5 text-[13.5px] hover:bg-raise">
                    {t("Deny")}
                  </button>
                  <button type="button" onClick={() => answer(a.id, true)} className="shrink-0 rounded-lg bg-ginger-fill px-3 py-1.5 text-[13.5px] font-medium text-ginger-ink hover:bg-ginger-hover">
                    {t("Allow")}
                  </button>
                </div>
              );
            })}
            {blocked.map((a) => (
              <a key={a.pane} href={a.sessionId ? `#/s/${a.sessionId}` : "#/herdr"} className="flex items-center gap-3 rounded-xl border border-[#ecd9b8] bg-card px-4 py-3 hover:bg-raise/50 dark:border-[#3b3326]">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14.5px] leading-[18px]">{t("A pane is waiting for an answer")}</span>
                  <span className="block truncate text-[13px] leading-4 text-mute">{(a.sessionId && byId.get(a.sessionId) && titleOf(byId.get(a.sessionId)!)) || a.title || a.pane}</span>
                </span>
              </a>
            ))}
          </section>
        )}

        <section aria-label={t("Your chats")} className="flex flex-col">
          <h3 className="pb-2 text-[14px] leading-[18px] font-medium">{t("Your chats")}</h3>
          {error && <p className="text-danger">{t("Could not list sessions: @error", { "@error": error })}</p>}
          {!sessions && !error && <p className="text-mute">{t("Loading…")}</p>}
          {sessions && !yours.length && <p className="text-[14px] leading-5 text-mute">{t("No chats of yours yet. Start one with New chat in the sidebar.")}</p>}
          <div>
            {yours.map((s, i) => (
              <SiteSessionRow key={s.sessionId} s={s} agent={herdr.find((a) => a.sessionId === s.sessionId)} last={i === yours.length - 1} />
            ))}
          </div>
        </section>

        <p className="text-[13.5px] leading-5 text-mute">
          {t("All:")}{" "}
          <a href="#/chats" className="hover:text-ink hover:underline">
            {t("every chat on this computer")}
          </a>
          {" · "}
          <a href="#/bots" className="hover:text-ink hover:underline">
            {t("every bot")}
          </a>
        </p>
      </div>
    </div>
  );
}
