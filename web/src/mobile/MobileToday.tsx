// Today, the phone's home (Paper M1, Nat 2026-12-07): who needs you, who is working, open tasks, your bots as a row of cats.
// One card answers "do I have to do anything?"; the Live board opens as a sheet from it.
import { useEffect, useState } from "react";
import { CalendarCheck, Plus, Search, SquareTerminal } from "lucide-react";
import type { SessionInfo } from "../lib/api";
import { apiUrl } from "../lib/host";
import { groupByBot } from "../lib/bots";
import { BotAvatar } from "../components/identity";
import blue from "../assets/cats/blue.jpg";
import seal from "../assets/cats/seal.jpg";
import { LookButton } from "../app/ThemeMenu";
import { SessionRow } from "./SessionRow";
import { TONE, type Tone } from "./tone";
import { t } from "../lib/i18n";

const hello = (h: number) => (h < 5 ? t("Good night") : h < 12 ? t("Good morning") : h < 17 ? t("Good afternoon") : h < 22 ? t("Good evening") : t("Good night"));

export function MobileToday({ sessions, working, waiting, machine, onSearch, onLive }: {
  sessions: SessionInfo[] | null;
  working: string[];
  waiting: string[];
  machine: string | null;
  onSearch: () => void;
  onLive: () => void;
}) {
  const list = sessions ?? [];
  const asks = list.filter((s) => waiting.includes(s.sessionId));
  const busy = list.filter((s) => working.includes(s.sessionId) && !waiting.includes(s.sessionId));
  const bots = groupByBot(list).slice(0, 12);
  const toneOfBot = (ids: string[]): Tone => (ids.some((i) => waiting.includes(i)) ? "waiting" : ids.some((i) => working.includes(i)) ? "working" : "idle");
  const day = new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
  const head = asks.length ? (asks.length === 1 ? t("@n session needs you", { "@n": asks.length }) : t("@n sessions need you", { "@n": asks.length })) : busy.length ? t("Nothing needs you") : t("All quiet");
  const names = [...new Set(busy.map((s) => bots.find((b) => b.sessions.includes(s))?.name ?? t("a bot")))];
  // tasks still to do or running, every workspace (GET /api/tasks), newest first: the "due today" row of Paper M1
  const [open, setOpen] = useState<{ id: string; title: string; status: string }[]>([]);
  useEffect(() => {
    let alive = true;
    fetch(apiUrl("/api/tasks"))
      .then((r) => (r.ok ? r.json() : []))
      .then((all: { id: string; title: string; status: string }[]) => alive && setOpen(all.filter((task) => task.status === "todo" || task.status === "doing")))
      .catch(() => {});
    return () => void (alive = false);
  }, []);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex max-w-[560px] flex-col gap-5 px-4 pt-[calc(env(safe-area-inset-top)+14px)] pb-6">
        <header className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <img src={blue} alt="" className="size-[34px] rounded-[11px] object-cover" />
            <span className="brand-name text-[23px] leading-7 font-bold tracking-[-0.01em]">
              <span className="brand-purr">purr</span>
              <span className="brand-bot text-ginger">bot</span>
            </span>
          </div>
          <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 rounded-full border border-line bg-card p-1">
            <button type="button" aria-label={t("Search")} onClick={onSearch} className="grid size-9 place-items-center rounded-full text-ink active:bg-raise">
              <Search size={19} />
            </button>
            <a href="#/new" aria-label={t("New chat")} className="grid size-9 place-items-center rounded-full text-ink active:bg-raise">
              <Plus size={20} />
            </a>
            {machine && (
              <span className="flex items-center gap-1.5 rounded-full bg-ginger-wash px-3 py-1.5 text-[13px] leading-4 font-bold text-ink">
                <span className={`size-[7px] rounded-full ${TONE.idle.dot}`} />
                {machine}
              </span>
            )}
          </div>
          <LookButton compact />
          </div>
        </header>

        <div className="flex flex-col gap-1">
          <h1 className="text-[32px] leading-[38px] font-black tracking-[-0.025em] text-ink">{hello(new Date().getHours())}</h1>
          <p className="text-[15px] leading-5 text-soft">
            {day} · {bots.length === 1 ? t("@n bot", { "@n": bots.length }) : t("@n bots", { "@n": bots.length })}
          </p>
        </div>

        <section aria-label={t("Right now")} className="relative flex flex-col gap-3.5 rounded-[28px] bg-card p-[18px] shadow-[0_1px_2px_rgb(37_36_59/0.05),0_12px_32px_-16px_rgb(104_66_216/0.28)] dark:border dark:border-line">
          <img src={seal} alt="" className="absolute -top-5 right-5 size-[58px] rotate-[8deg] rounded-[19px] object-cover shadow-[0_6px_16px_-6px_rgb(37_36_59/0.35)] ring-[3px] ring-card" />
          <div className="flex flex-col gap-0.5 pr-16">
            <span className="text-[12px] leading-4 font-bold tracking-[0.08em] text-ginger uppercase">{t("Right now")}</span>
            <span className="text-[21px] leading-[26px] font-bold tracking-[-0.01em] text-ink">{head}</span>
          </div>
          {asks.length > 0 && (
            <div className="flex flex-col gap-1.5">
              {asks.slice(0, 3).map((s) => (
                <SessionRow key={s.sessionId} s={s} tone="waiting" action={<span className="shrink-0 rounded-full bg-ink px-3 py-[7px] text-[13px] leading-4 font-semibold text-bg">{t("Reply")}</span>} />
              ))}
              {asks.length > 3 && <a href="#/chats" className="px-2.5 text-[14px] font-semibold text-ginger">{t("and @n more", { "@n": asks.length - 3 })}</a>}
            </div>
          )}
          {busy.length > 0 && (
            <button type="button" onClick={onLive} className="flex items-center gap-3 rounded-[18px] p-2.5 text-left active:bg-raise">
              <span className="grid size-[42px] shrink-0 place-items-center rounded-[14px] bg-ginger-wash">
                <span className="size-2.5 animate-pulse rounded-full bg-ginger shadow-[0_0_0_5px_color-mix(in_srgb,var(--ginger)_18%,transparent)]" />
              </span>
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="font-mono text-[12px] leading-4 text-ginger">{t("@n working", { "@n": busy.length })}</span>
                <span className="truncate text-[15px] leading-5 font-semibold text-ink">
                  {names.slice(0, 2).join(", ")}
                  {names.length > 2 ? ` +${names.length - 2}` : ""}
                </span>
              </span>
            </button>
          )}
          {open.length > 0 && (
            <a href="#/tasks" className="flex items-center gap-3 rounded-[18px] p-2.5 active:bg-raise">
              <span className="grid size-[42px] shrink-0 place-items-center rounded-[14px] bg-raise text-ink">
                <CalendarCheck size={19} />
              </span>
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="font-mono text-[12px] leading-4 text-soft">
                  {[
                    open.length === 1 ? t("@n task open", { "@n": open.length }) : t("@n tasks open", { "@n": open.length }),
                    open.some((task) => task.status === "doing") ? t("@n running", { "@n": open.filter((task) => task.status === "doing").length }) : "",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
                <span className="truncate text-[15px] leading-5 font-semibold text-ink">{open.slice(0, 2).map((task) => task.title).join(" · ")}</span>
              </span>
            </a>
          )}
          {!asks.length && !busy.length && <p className="px-0.5 text-[15px] leading-[21px] text-soft">{t("Every bot is idle. Start a session, or check the live board.")}</p>}
          <button type="button" onClick={onLive} className="flex items-center justify-center gap-2 self-start rounded-full bg-ink px-4 py-2.5 text-[14px] leading-[18px] font-bold text-bg">
            <SquareTerminal size={16} />
            {t("Open live board")}
          </button>
        </section>

        {bots.length > 0 && (
          <section aria-label={t("Your bots")} className="flex flex-col gap-3">
            <div className="flex items-baseline justify-between">
              <h2 className="text-[18px] leading-6 font-bold text-ink">{t("Your bots")}</h2>
              <a href="#/bots" className="text-[14px] leading-5 font-semibold text-ginger">{t("See all")}</a>
            </div>
            <div className="-mx-4 flex gap-3.5 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
              {bots.map((g) => {
                const tone = toneOfBot(g.sessions.map((s) => s.sessionId));
                return (
                  <a key={g.key} href={`#/bot/${encodeURIComponent(g.key)}`} className="flex w-16 shrink-0 flex-col items-center gap-1.5">
                    <span className={`relative rounded-[20px] ${tone === "waiting" ? "ring-2 ring-[#b7791f] ring-offset-2 ring-offset-bg dark:ring-[#e0a43a]" : ""}`}>
                      <BotAvatar of={g.folder} size={60} />
                      <span className={`absolute -right-1 -bottom-1 size-3.5 rounded-full border-[3px] border-bg ${TONE[tone].dot}`} />
                    </span>
                    <span className="w-full truncate text-center text-[12px] leading-4 font-semibold text-ink">{g.name.replace(/ Oracle$/, "")}</span>
                  </a>
                );
              })}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
