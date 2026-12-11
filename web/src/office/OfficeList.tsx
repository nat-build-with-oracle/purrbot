// Office 3D's list view: the same rooms and cats as plain rows, for reading (and what shows when the browser has no
// WebGL). The most urgent rooms first; inside a room, needs you, working, live, asleep, then the rest, newest first.
// A row opens the session's chat.
import { ago } from "../lib/util";
import { t } from "../lib/i18n";
import { CATS } from "./cats";
import { type Desk, type Filter, type Office, RANK, STATE_WORD, passes } from "./model";
import { type OfficePalette, mix } from "./palette";

export function StatePill({ desk, palette }: { desk: Pick<Desk, "state" | "keep" | "keepState">; palette: OfficePalette }) {
  const c = palette.state[desk.state];
  // a kept sleeper says how it is kept (keep.ts: adhoc, short, longrun)
  const keepWord = desk.keep === "longrun" ? t("long run") : desk.keep === "adhoc" ? t("ad hoc") : desk.keep === "short" ? t("short") : desk.keep;
  const word = desk.state === "sleep" && desk.keep ? [STATE_WORD.sleep, keepWord].join(" · ") : STATE_WORD[desk.state];
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-px text-[11.5px] leading-4 font-semibold"
      style={{ color: palette.dark ? c : mix(c, palette.ink, 0.42), background: `color-mix(in oklab, ${c} ${palette.dark ? 18 : 14}%, transparent)` }}
    >
      {desk.state === "need" ? "!" : desk.state === "sleep" ? "z" : "●"} {word}
    </span>
  );
}

export function CatFace({ desk, size = 36, palette }: { desk: Desk; size?: number; palette: OfficePalette }) {
  const faded = desk.state === "off" ? "opacity-45 grayscale-[45%]" : desk.state === "sleep" ? "opacity-75" : "";
  return (
    <img
      src={CATS[desk.cat].src}
      alt=""
      width={size}
      height={size}
      className={`shrink-0 rounded-[28%] object-cover ${faded}`}
      style={{ width: size, height: size, boxShadow: desk.state === "off" ? undefined : `0 0 0 2px ${palette.state[desk.state]}` }}
    />
  );
}

export function OfficeList({ office, filter, palette, hrefOf, onOpen }: { office: Office; filter: Filter; palette: OfficePalette; hrefOf: (d: Desk) => string | undefined; onOpen: (d: Desk) => void }) {
  const rooms = office.rooms
    .map((r) => ({ r, desks: r.desks.filter((d) => passes(d.state, filter)).sort((a, b) => RANK[a.state] - RANK[b.state] || b.at - a.at) }))
    .filter((x) => x.desks.length > 0 || (filter === "all" && x.r.desks.length === 0))
    .sort((a, b) => RANK[a.r.state] - RANK[b.r.state] || a.r.name.localeCompare(b.r.name));
  if (!rooms.length) return <p className="px-1 py-6 text-[14px] text-soft">{t("Nobody here matches this filter right now.")}</p>;
  return (
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      {rooms.map(({ r, desks }) => (
        <section key={r.key} className="flex min-w-0 flex-col rounded-[16px] border border-line bg-card p-2">
          <header className="flex items-center gap-2 px-2 pt-1 pb-1.5">
            <span className="size-2 shrink-0 rounded-full" style={{ background: r.desks.length ? palette.state[r.state] : palette.line }} />
            <h3 className="min-w-0 flex-1 truncate text-[14px] leading-5 font-semibold text-ink">{r.name}</h3>
            <span className="shrink-0 text-[12px] leading-4 text-faint tabular">
              {r.desks.length === 0 ? t("no sessions yet") : t("@n live · @m here", { "@n": r.counts.live, "@m": r.desks.length })}
            </span>
          </header>
          <ul className="flex flex-col">
            {desks.map((d) => (
              <li key={d.id}>
                <a
                  href={hrefOf(d)}
                  onClick={(e) => (e.preventDefault(), onOpen(d))}
                  className="flex items-center gap-3 rounded-[12px] px-2 py-1.5 hover:bg-raise focus-visible:bg-raise"
                >
                  <CatFace desk={d} palette={palette} />
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="truncate text-[14px] leading-5 font-semibold text-ink">{d.title}</span>
                    <span className="flex min-w-0 items-center gap-1.5 text-[12px] leading-4 text-faint">
                      <StatePill desk={d} palette={palette} />
                      <span className="truncate tabular">
                        {ago(d.at)}
                        {d.pane ? ` · ${t("pane @id", { "@id": d.pane })}` : ""}
                      </span>
                    </span>
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
