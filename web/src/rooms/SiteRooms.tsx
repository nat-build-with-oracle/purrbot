// The rooms list and the open room in the newer looks (Purple, the Claude look).
import { MessageSquare, Plus, Users } from "lucide-react";
import { type WsBot } from "../api";
import { go } from "../lib";
import { LOOK } from "../look";
import { type RoomItem } from "./types";
import { NewRoom } from "./NewRoom";
import { RoomView } from "./RoomView";

// The rooms in the newer looks: the list (who is answering, else the last thing said) beside the open room. The
// Claude look puts them straight on the page, Purple inside one card under its top bar.
export function SiteRooms({ rooms, roomId, bots, wsId, making, setMaking, load }: { rooms: RoomItem[]; roomId?: string; bots: WsBot[]; wsId: string; making: boolean; setMaking: (on: boolean) => void; load: () => Promise<void> }) {
  const P = LOOK === "purple";
  const sub = (r: RoomItem) =>
    r.busy
      ? `${bots.find((b) => b.id === r.busy)?.name ?? r.busy} is answering…`
      : r.last
        ? `${r.last.name}: ${r.last.text.replace(/\s+/g, " ").trim()}`
        : `${r.members.length} bot${r.members.length > 1 ? "s" : ""} · ${P ? "nothing said yet" : "no messages yet"}`;
  const empty = rooms.length === 0 && (
    <p className={P ? "px-2 text-[12.5px] leading-[18px] text-soft" : "px-2.5 text-[13px] leading-[19px] text-faint"}>No rooms yet. Make one with one bot (a direct chat) or several (a group).</p>
  );
  const rows = rooms.map((r) => {
    const on = r.id === roomId;
    const Icon = r.members.length > 1 ? Users : MessageSquare;
    if (P)
      return (
        <button key={r.id} type="button" onClick={() => go(`/rooms/${r.id}`)} aria-current={on || undefined} className={`flex w-full items-start gap-2.5 rounded-[10px] px-2.5 py-[9px] text-left ${on ? "bg-select text-ginger" : "hover:bg-select/60"}`}>
          <Icon size={16} strokeWidth={2} className={`shrink-0 ${on ? "" : "text-faint"}`} />
          <span className="flex min-w-0 grow flex-col gap-px">
            <span className={`truncate text-[14px] leading-[18px] font-semibold ${on ? "" : "text-ink"}`}>{r.name}</span>
            <span className={`truncate text-[12px] leading-4 ${on || r.busy ? "text-ginger" : "text-soft"}`}>{sub(r)}</span>
          </span>
        </button>
      );
    return (
      <button key={r.id} type="button" onClick={() => go(`/rooms/${r.id}`)} aria-current={on || undefined} className={`flex w-full items-start gap-[11px] rounded-[10px] p-2.5 text-left ${on ? "bg-raise" : "hover:bg-raise/50"}`}>
        <span className={`flex shrink-0 pt-px ${on ? "text-ink/90" : "text-soft"}`}>
          <Icon size={16} strokeWidth={1.5} />
        </span>
        <span className="flex min-w-0 flex-col gap-[3px]">
          <span className={`truncate text-[14.5px] leading-[18px] ${on ? "font-medium text-ink" : "text-ink/90"}`}>{r.name}</span>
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
    <div className="grid flex-1 place-items-center text-[14px] text-soft">Pick a room, or make a new one.</div>
  );
  if (P)
    return (
      <div className="flex min-h-0 flex-1 flex-col px-14 pt-3 pb-3.5">
        <div className="flex min-h-0 flex-1 overflow-hidden rounded-2xl border border-line bg-card">
          <div className="flex w-[250px] shrink-0 flex-col gap-1 overflow-y-auto border-r border-raise bg-bg/50 px-2.5 py-3.5">
            <div className="flex items-center justify-between pr-1.5 pb-2.5 pl-2">
              <p className="text-[15px] leading-5 font-bold">Rooms</p>
              <button type="button" onClick={() => setMaking(true)} className="flex items-center gap-1.5 rounded-[22px] bg-[#d7f36a] px-[13px] py-2 text-[13px] leading-4 font-bold text-[#263409] hover:bg-[#cbe955]">
                <Plus size={13} strokeWidth={2.6} /> New room
              </button>
            </div>
            {empty}
            {rows}
          </div>
          {main}
        </div>
      </div>
    );
  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex w-[270px] shrink-0 flex-col gap-0.5 overflow-y-auto border-r border-line px-2.5 py-3.5">
        <div className="flex items-center pt-1 pr-2 pb-3 pl-2.5">
          <h2 className="page-title text-[22px] leading-7">Rooms</h2>
          <span className="grow" />
          <button type="button" onClick={() => setMaking(true)} className="flex h-7 items-center gap-[5px] rounded-[7px] border border-select px-2.5 text-[13px] leading-4 hover:bg-raise">
            <Plus size={12} strokeWidth={1.8} /> New
          </button>
        </div>
        {empty}
        {rows}
      </div>
      {main}
    </div>
  );
}
