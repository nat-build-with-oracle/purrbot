// Rooms: chats with one bot or a group of bots of the workspace (rooms.ts on the server).
// Nat 2026-12-02: "สร้างแชททั้งแบบเดี่ยวแบบกลุ่มให้มันมาคุยงานกัน". @name picks who answers; a bot that @mentions
// another hands the word on. Polls the room every 2 s while it is open.
// The newer looks follow their Paper designs (Nat 2026-12-06): the Claude look a column of rooms with its own serif
// heading and the room read like a chat on claude.ai (day lines, your words in bubbles, the bots' in serif); Purple the
// list and the room inside one white card, every message with its name and time above it.
import { NeedsWorkspace } from "../workspace/NeedsWorkspace";
import { useLive } from "../lib/data";
import type { BusEventType } from "../lib/bus";
import { useCallback, useEffect, useState } from "react";
import { useWorkspace } from "./workspace";
import { type RoomItem } from "../rooms/types";
import { SiteRooms } from "../rooms/SiteRooms";
import { t } from "../lib/i18n";

const EVENTS: BusEventType[] = ["rooms.changed"];

export function RoomsPage({ roomId }: { roomId?: string }) {
  const { id: wsId, ws } = useWorkspace();
  const [rooms, setRooms] = useState<RoomItem[]>([]);
  const [making, setMaking] = useState(false);
  const load = useCallback(async () => {
    if (!wsId || wsId === "local") return;
    const r = await fetch(`/api/rooms?workspace=${encodeURIComponent(wsId)}`);
    if (r.ok) setRooms(await r.json());
  }, [wsId]);
  // fetched again when the server's bus says it changed (lib/data.ts useLive), on focus, and on a slow safety poll
  useLive(EVENTS, () => void load(), { key: wsId });

  if (!ws || wsId === "local") return <NeedsWorkspace title={t("Rooms belong to a workspace")} what={t("Rooms are chats with a workspace's bots, one to one or as a group.")} />;
  return <SiteRooms rooms={rooms} roomId={roomId} bots={ws.bots} wsId={wsId} making={making} setMaking={setMaking} load={load} />;
}

