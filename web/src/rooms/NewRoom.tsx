// Making a room: pick one bot (a direct chat) or several (a group).
import { useState } from "react";
import { Check } from "lucide-react";
import { type WsBot } from "../lib/api";
import { BotAvatar } from "../components/identity";
import { LOOK } from "../lib/look";
import { t } from "../lib/i18n";

export function NewRoom({ bots, wsId, onDone }: { bots: WsBot[]; wsId: string; onDone: (id?: string) => void }) {
  const [pick, setPick] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const make = async () => {
    const r = await fetch("/api/rooms", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ workspace: wsId, members: pick, name }) });
    const d = await r.json();
    if (!r.ok) return setError(d.error ?? t("HTTP @status", { "@status": r.status }));
    onDone(d.id);
  };
  // the designs have no "new room" screen: this one is drawn in each look's own fields, cards and buttons
  const P = LOOK === "purple";
  return (
    <div className={`min-w-0 flex-1 overflow-y-auto ${P ? "px-[26px] py-6" : "px-8 py-9"}`}>
      <div className={`flex flex-col ${P ? "max-w-[620px] gap-4" : "mx-auto max-w-[640px] gap-5"}`}>
        <div className="flex flex-col gap-1.5">
          <h2 className={P ? "text-[17px] leading-[22px] font-bold" : "page-title text-[22px] leading-7"}>{t("New room")}</h2>
          <p className={`text-[13.5px] leading-5 ${P ? "text-soft" : "text-mute"}`}>{t("One bot = a direct chat. Several = a group: everyone answers in turn, or only the ones you @mention.")}</p>
        </div>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t("Room name (optional)")}
          className={
            P
              ? "rounded-xl border border-[#dcddeb] bg-field px-3.5 py-2.5 text-[14px] leading-5 outline-none placeholder:text-faint focus:border-ginger dark:border-line"
              : "h-10 rounded-[10px] border border-select bg-field px-3 text-[14px] outline-none placeholder:text-faint focus:border-faint"
          }
        />
        <div className="grid gap-2 sm:grid-cols-2">
          {bots.map((b) => {
            const on = pick.includes(b.id);
            return (
              <button
                key={b.id}
                type="button"
                aria-pressed={on}
                onClick={() => setPick(on ? pick.filter((x) => x !== b.id) : [...pick, b.id])}
                className={`flex items-center gap-2.5 border px-3 py-2.5 text-left ${P ? `rounded-[14px] ${on ? "border-ginger bg-select" : "border-line bg-card hover:bg-select/60"}` : `rounded-[10px] ${on ? "border-faint bg-raise" : "border-select hover:bg-raise/50"}`}`}
              >
                <BotAvatar of={b.cwd} size={P ? 28 : 24} />
                <span className="min-w-0 flex-1">
                  <span className={`block truncate text-[14px] leading-[18px] ${P ? "font-semibold" : "font-medium"}`}>{b.name}</span>
                  {b.title && <span className={`block truncate text-[12px] leading-4 ${P ? "text-soft" : "text-faint"}`}>{b.title}</span>}
                </span>
                <span className={`grid size-[18px] shrink-0 place-items-center rounded-[5px] border ${on ? "border-ginger-fill bg-ginger-fill text-ginger-ink" : P ? "border-[#dcddeb] dark:border-line" : "border-select"}`}>{on && <Check size={12} strokeWidth={2.6} />}</span>
              </button>
            );
          })}
        </div>
        {error && <p className="text-[13px] leading-[18px] text-danger">{error}</p>}
        <div className="flex gap-2">
          <button
            type="button"
            disabled={!pick.length}
            onClick={() => void make()}
            className={
              P
                ? "rounded-[22px] bg-[#d7f36a] px-4 py-2 text-[13px] leading-4 font-bold text-[#263409] hover:bg-[#cbe955] disabled:opacity-50"
                : "flex h-9 items-center rounded-[9px] bg-ginger-fill px-3.5 text-[14px] font-medium text-ginger-ink hover:bg-ginger-hover disabled:opacity-40"
            }
          >
            {t("Create room (@n)", { "@n": pick.length })}
          </button>
          <button
            type="button"
            onClick={() => onDone()}
            className={P ? "rounded-[22px] border border-[#dcddeb] bg-card px-4 py-2 text-[13px] leading-4 font-bold hover:bg-select dark:border-line" : "flex h-9 items-center rounded-[9px] border border-select px-[13px] text-[14px] hover:bg-raise"}
          >
            {t("Cancel")}
          </button>
        </div>
      </div>
    </div>
  );
}
