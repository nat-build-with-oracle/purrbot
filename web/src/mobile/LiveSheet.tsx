// The Live board as a sheet (Paper M3): what is live on this machine right now, without leaving Today.
// The full board (every machine, peek, talk) stays one tap away on the Live tab.
import { useState } from "react";
import type { SessionInfo } from "../api";
import { Sheet } from "./Sheet";
import { Segmented } from "./Segmented";
import { SessionRow } from "./SessionRow";
import { byUrgency, TONE, toneOf } from "./tone";

type Filter = "all" | "working" | "waiting";

export function LiveSheet({ sessions, working, waiting, machine, onClose }: { sessions: SessionInfo[] | null; working: string[]; waiting: string[]; machine: string | null; onClose: () => void }) {
  const [filter, setFilter] = useState<Filter>("all");
  const sorted = byUrgency(sessions ?? [], working, waiting);
  const live = sorted.filter((s) => toneOf(s.sessionId, working, waiting) !== "idle");
  const recent = sorted.filter((s) => toneOf(s.sessionId, working, waiting) === "idle").slice(0, Math.max(0, 6 - live.length));
  const pool = filter === "all" ? [...live, ...recent] : live.filter((s) => toneOf(s.sessionId, working, waiting) === filter);
  const n = (t: "working" | "waiting") => live.filter((s) => toneOf(s.sessionId, working, waiting) === t).length;
  return (
    <Sheet title="Live board" sub={`${live.length} live · ${machine ?? "this computer"}`} onClose={onClose}>
      <div className="flex flex-col gap-3.5">
        <Segmented
          label="Show"
          value={filter}
          onChange={setFilter}
          options={[
            { id: "all", label: `All ${live.length}` },
            { id: "working", label: `Working ${n("working")}` },
            { id: "waiting", label: `Needs you ${n("waiting")}` },
          ]}
        />
        <div className="flex items-center gap-2 px-1 font-mono text-[12px] leading-4">
          <span className={`size-2 rounded-full ${TONE.idle.dot}`} />
          <span className="font-bold text-ink">{machine ?? "this computer"}</span>
          <span className="text-faint">this machine · {pool.length}</span>
        </div>
        <div className="flex flex-col gap-0.5">
          {pool.map((s) => {
            const tone = toneOf(s.sessionId, working, waiting);
            return (
              <SessionRow
                key={s.sessionId}
                s={s}
                tone={tone}
                size={38}
                action={<span className={`shrink-0 rounded-full px-2.5 py-1 text-[11.5px] leading-[14px] font-bold ${TONE[tone].pill}`}>{TONE[tone].label}</span>}
              />
            );
          })}
          {pool.length === 0 && <p className="px-1 py-2 text-[15px] text-soft">Nothing here right now.</p>}
        </div>
        <a href="#/herdr" onClick={onClose} className="self-center rounded-full bg-raise px-4 py-2.5 text-[14px] leading-[18px] font-semibold text-ink">
          Open the full live board
        </a>
      </div>
    </Sheet>
  );
}
