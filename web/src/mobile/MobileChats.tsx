// Chats (Paper M1 tab, T1 list): every session, the ones that ask you first, then working, then by last activity.
import { useState } from "react";
import { Search } from "lucide-react";
import type { SessionInfo } from "../api";
import { LookButton } from "../app/ThemeMenu";
import { SessionRow } from "./SessionRow";
import { Segmented } from "./Segmented";
import { byUrgency, TONE, toneOf } from "./tone";

type Filter = "all" | "waiting" | "working";

export function MobileChats({ sessions, working, waiting, onSearch }: { sessions: SessionInfo[] | null; working: string[]; waiting: string[]; onSearch: () => void }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [more, setMore] = useState(false);
  const all = byUrgency(sessions ?? [], working, waiting);
  const count = (f: Filter) => (f === "all" ? all.length : all.filter((s) => toneOf(s.sessionId, working, waiting) === f).length);
  const shown = filter === "all" ? all : all.filter((s) => toneOf(s.sessionId, working, waiting) === filter);
  const cap = more ? shown.length : 60;
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex max-w-[640px] flex-col gap-3.5 px-4 pt-[calc(env(safe-area-inset-top)+14px)] pb-6">
        <header className="flex items-center justify-between">
          <h1 className="text-[30px] leading-9 font-black tracking-[-0.025em] text-ink">Chats</h1>
          <div className="flex items-center gap-2">
            <button type="button" aria-label="Search" onClick={onSearch} className="grid size-10 place-items-center rounded-full border border-line bg-card text-ink">
              <Search size={19} />
            </button>
            <LookButton compact />
          </div>
        </header>
        <Segmented
          label="Show"
          value={filter}
          onChange={setFilter}
          options={[
            { id: "all", label: `All ${count("all")}` },
            { id: "waiting", label: `Needs you ${count("waiting")}` },
            { id: "working", label: `Working ${count("working")}` },
          ]}
        />
        {sessions === null && <p className="px-1 text-[15px] text-soft">Reading the sessions on this computer…</p>}
        {sessions !== null && shown.length === 0 && (
          <p className="px-1 text-[15px] text-soft">{filter === "waiting" ? "Nothing asks you right now." : filter === "working" ? "No bot is working right now." : "No sessions yet."}</p>
        )}
        <div className="flex flex-col gap-1">
          {shown.slice(0, cap).map((s) => {
            const tone = toneOf(s.sessionId, working, waiting);
            return <SessionRow key={s.sessionId} s={s} tone={tone} action={tone !== "idle" ? <span className={`size-2.5 shrink-0 rounded-full ${TONE[tone].dot}`} aria-hidden /> : undefined} />;
          })}
        </div>
        {shown.length > cap && (
          <button type="button" onClick={() => setMore(true)} className="self-center rounded-full bg-raise px-4 py-2 text-[14px] font-semibold text-ink">
            Show {shown.length - cap} more
          </button>
        )}
      </div>
    </div>
  );
}
