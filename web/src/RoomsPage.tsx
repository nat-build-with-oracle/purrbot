// Rooms: chats with one bot or a group of bots of the workspace (rooms.ts on the server).
// Nat 2026-12-02: "สร้างแชททั้งแบบเดี่ยวแบบกลุ่มให้มันมาคุยงานกัน". @name picks who answers; a bot that @mentions
// another hands the word on. Polls the room every 2 s while it is open.
// The newer looks follow their Paper designs (Nat 2026-12-06): the Claude look a column of rooms with its own serif
// heading and the room read like a chat on claude.ai (day lines, your words in bubbles, the bots' in serif); Purple the
// list and the room inside one white card, every message with its name and time above it.
import { NeedsWorkspace } from "./workspace/NeedsWorkspace";
import { useCallback, useEffect, useState } from "react";
import { MessagesSquare, Plus, Users } from "lucide-react";
import { useWorkspace } from "./workspace";
import { go } from "./lib";
import { NEW_FRAME } from "./look";
import { type RoomItem } from "./rooms/types";
import { SiteRooms } from "./rooms/SiteRooms";
import { NewRoom } from "./rooms/NewRoom";
import { RoomView } from "./rooms/RoomView";

export function RoomsPage({ roomId }: { roomId?: string }) {
  const { id: wsId, ws } = useWorkspace();
  const [rooms, setRooms] = useState<RoomItem[]>([]);
  const [making, setMaking] = useState(false);
  const load = useCallback(async () => {
    if (!wsId || wsId === "local") return;
    const r = await fetch(`/api/rooms?workspace=${encodeURIComponent(wsId)}`);
    if (r.ok) setRooms(await r.json());
  }, [wsId]);
  useEffect(() => {
    void load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [load]);

  if (!ws || wsId === "local") return <NeedsWorkspace title="Rooms belong to a workspace" what="Rooms are chats with a workspace's bots, one to one or as a group." />;
  if (NEW_FRAME) return <SiteRooms rooms={rooms} roomId={roomId} bots={ws.bots} wsId={wsId} making={making} setMaking={setMaking} load={load} />;
  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex w-[260px] shrink-0 flex-col border-r border-line">
        <div className="flex items-center gap-2 px-3 py-3">
          <span className="flex-1 text-[13px] font-semibold text-faint uppercase">Rooms</span>
          <button type="button" className="flex items-center gap-1 rounded-lg border border-line px-2 py-1 text-[12.5px] hover:bg-raise" onClick={() => setMaking(true)}>
            <Plus size={13} /> New
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-2 pb-3">
          {rooms.length === 0 && <p className="px-2 text-[13px] text-faint">No rooms yet. Make one with one bot (a direct chat) or several (a group).</p>}
          {rooms.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => go(`/rooms/${r.id}`)}
              className={`mb-0.5 flex w-full items-start gap-2 rounded-lg px-2 py-2 text-left hover:bg-raise ${r.id === roomId ? "bg-raise" : ""}`}
            >
              <span className="mt-0.5 text-faint">{r.members.length > 1 ? <Users size={15} /> : <MessagesSquare size={15} />}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13.5px] font-medium">{r.name}</span>
                <span className="block truncate text-[12px] text-faint">{r.busy ? `${ws.bots.find((b) => b.id === r.busy)?.name ?? r.busy} is answering…` : r.last ? `${r.last.name}: ${r.last.text}` : `${r.members.length} bot${r.members.length > 1 ? "s" : ""}`}</span>
              </span>
            </button>
          ))}
        </div>
      </div>
      {making ? (
        <NewRoom bots={ws.bots} wsId={wsId} onDone={(id) => (setMaking(false), void load(), id && go(`/rooms/${id}`))} />
      ) : roomId ? (
        <RoomView key={roomId} roomId={roomId} bots={ws.bots} onChange={load} />
      ) : (
        <div className="grid flex-1 place-items-center text-[14px] text-soft">Pick a room, or make a new one.</div>
      )}
    </div>
  );
}

