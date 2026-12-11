// The Live board as a sheet (Paper M3): what is live on this machine right now, without leaving Today.
// The full board (every machine, peek, talk) stays one tap away on the Live tab.
import { useState } from "react";
import type { HerdrAgent, SessionInfo } from "../lib/api";
import { Sheet } from "./Sheet";
import { Segmented } from "./Segmented";
import { SessionRow } from "./SessionRow";
import { liveRows, TONE, toneOfState } from "./tone";
import { t } from "../lib/i18n";

type Filter = "all" | "working" | "waiting";

export function LiveSheet({ sessions, working, waiting, herdr, machine, onClose }: { sessions: SessionInfo[] | null; working: string[]; waiting: string[]; herdr: HerdrAgent[]; machine: string | null; onClose: () => void }) {
  const [filter, setFilter] = useState<Filter>("all");
  const { live, recent } = liveRows(sessions ?? [], working, waiting, herdr);
  const pool = filter === "all" ? [...live, ...recent] : live.filter((r) => r.state === (filter === "working" ? "work" : "need"));
  const n = (state: "work" | "need") => live.filter((r) => r.state === state).length;
  return (
    <Sheet title={t("Live board")} sub={t("@n live · @machine", { "@n": live.length, "@machine": machine ?? t("this computer") })} onClose={onClose}>
      <div className="flex flex-col gap-3.5">
        <Segmented
          label={t("Show")}
          value={filter}
          onChange={setFilter}
          options={[
            { id: "all", label: t("All @n", { "@n": live.length }) },
            { id: "working", label: t("Working @n", { "@n": n("work") }) },
            { id: "waiting", label: t("Needs you @n", { "@n": n("need") }) },
          ]}
        />
        <div className="flex items-center gap-2 px-1 font-mono text-[12px] leading-4">
          <span className={`size-2 rounded-full ${TONE.idle.dot}`} />
          <span className="font-bold text-ink">{machine ?? t("this computer")}</span>
          <span className="text-faint">{t("this machine · @n", { "@n": pool.length })}</span>
        </div>
        <div className="flex flex-col gap-0.5">
          {pool.map(({ s, state, word }) => {
            const tone = toneOfState(state);
            // a session that is not live gets a quiet pill: green is for what is open right now
            const pill = state === "off" ? "bg-raise text-faint" : TONE[tone].pill;
            return (
              <SessionRow
                key={s.sessionId}
                s={s}
                tone={tone}
                size={38}
                action={<span className={`shrink-0 rounded-full px-2.5 py-1 text-[11.5px] leading-[14px] font-bold ${pill}`}>{word}</span>}
              />
            );
          })}
          {pool.length === 0 && <p className="px-1 py-2 text-[15px] text-soft">{t("Nothing here right now.")}</p>}
        </div>
        <a href="#/herdr" onClick={onClose} className="self-center rounded-full bg-raise px-4 py-2.5 text-[14px] leading-[18px] font-semibold text-ink">
          {t("Open the full live board")}
        </a>
      </div>
    </Sheet>
  );
}
