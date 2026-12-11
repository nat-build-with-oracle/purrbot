// The rooms list and the open room in the newer looks (Purple, the Claude look).
import { MessageSquare, Plus, Users } from "lucide-react";
import { type WsBot } from "../lib/api";
import { go } from "../lib/lib";
import { LOOK } from "../lib/look";
import { type RoomItem } from "./types";
import { NewRoom } from "./NewRoom";
import { RoomView } from "./RoomView";
import { t } from "../lib/i18n";

// The rooms in the newer looks: the list (who is answering, else the last thing said) beside the open room. The
// Claude look puts them straight on the page, Purple inside one card under its top bar.
export function SiteRooms({ rooms, roomId, bots, wsId, making, setMaking, load }: { rooms: RoomItem[]; roomId?: string; bots: WsBot[]; wsId: string; making: boolean; setMaking: (on: boolean) => void; load: () => Promise<void> }) {
  const P = LOOK === "purple";
  const sub = (r: RoomItem) =>
    r.busy
      ? t("@bot is answering…", { "@bot": bots.find((b) => b.id === r.busy)?.name ?? r.busy })
      : r.last
        ? `${r.last.name}: ${r.last.text.replace(/\s+/g, " ").trim()}`
        : `${r.members.length > 1 ? t("@n bots", { "@n": r.members.length }) : t("@n bot", { "@n": r.members.length })} · ${t("no messages yet")}`;
  const empty = rooms.length === 0 && (
    <p className={P ? "px-2 text-[12.5px] leading-[18px] text-soft" : "px-2.5 text-[13px] leading-[19px] text-faint"}>{t("No rooms yet. Make one with one bot (a direct chat) or several (a group).")}</p>
  );
  const rows = rooms.map((r) => {
    const on = r.id === roomId;
    const Icon = r.members.length > 1 ? Users : MessageSquare;
    return (
      <button key={r.id} type="button" onClick={() => go(`/rooms/${r.id}`)} aria-current={on || undefined} className={`flex w-full items-start gap-[11px] rounded-[10px] px-2.5 row-y-10 text-left ${on ? "bg-raise" : "hover:bg-raise/50"}`}>
        <span className={`flex shrink-0 pt-px ${on ? "text-ink/90" : "text-soft"}`}>
          <Icon size={16} strokeWidth={1.5} />
        </span>
        <span className="flex min-w-0 flex-col gap-[3px]">
          <span className={`truncate row-text-14.5 leading-[18px] ${on ? "font-medium text-ink" : "text-ink/90"}`}>{r.name}</span>
          <span className={`line-clamp-2 text-[12.5px] leading-4 [overflow-wrap:anywhere] ${r.busy ? "text-[#2f8a4c] dark:text-[#5fc48a]" : "text-faint"}`}>{sub(r)}</span>
        </span>
      </button>
    );
  });
  const main = making ? (
    <NewRoom bots={bots} wsId={wsId} onDone={(id) => (setMaking(false), void load(), id && go(`/rooms/${id}`))} />
  ) : roomId ? (
    <RoomView key={roomId} roomId={roomId} bots={bots} onChange={load} />
  ) : (
    <div className="grid flex-1 place-items-center text-[14px] text-soft">{t("Pick a room, or make a new one.")}</div>
  );
  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex w-[270px] shrink-0 flex-col gap-0.5 overflow-y-auto border-r border-line px-2.5 py-3.5">
        <div className="flex items-center pt-1 pr-2 pb-3 pl-2.5">
          <h2 className="page-title text-[22px] leading-7">{t("Rooms")}</h2>
          <span className="grow" />
          <button type="button" onClick={() => setMaking(true)} className="flex h-7 items-center gap-[5px] rounded-[7px] border border-select px-2.5 text-[13px] leading-4 hover:bg-raise">
            <Plus size={12} strokeWidth={1.8} /> {t("New")}
          </button>
        </div>
        {empty}
        {rows}
      </div>
      {main}
    </div>
  );
}
