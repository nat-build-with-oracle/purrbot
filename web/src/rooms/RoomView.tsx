// One open room: polls it, scrolls to the newest message, sends yours; Classic draws it here, the newer looks in
// SiteRoomView.
import { useCallback, useEffect, useRef, useState } from "react";
import { type WsBot } from "../lib/api";
import { markdown } from "../lib/util";
import { type RoomFull } from "./types";
import { SiteRoomView } from "./SiteRoomView";
import { t } from "../lib/i18n";

export const Markdown = ({ text }: { text: string }) => <div className="md [overflow-wrap:anywhere]" dangerouslySetInnerHTML={{ __html: markdown(text, { breaks: true }) }} />;

export const when = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

export function RoomView({ roomId, bots, onChange }: { roomId: string; bots: WsBot[]; onChange: () => void }) {
  const [room, setRoom] = useState<RoomFull | null>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const count = useRef(0);
  const load = useCallback(async () => {
    const r = await fetch(`/api/rooms/${roomId}`);
    if (r.ok) setRoom(await r.json());
    else setError(t("room not found"));
  }, [roomId]);
  useEffect(() => {
    void load();
    const timer = setInterval(load, 2000);
    return () => clearInterval(timer);
  }, [load]);
  useEffect(() => {
    if (room && room.messages.length !== count.current) {
      count.current = room.messages.length;
      end.current?.scrollIntoView({ block: "end" });
    }
  }, [room]);
  const send = async () => {
    const trimmed = text.trim();
    if (!trimmed) return;
    setText("");
    const r = await fetch(`/api/rooms/${roomId}/messages`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: trimmed }) });
    if (!r.ok) setError((await r.json()).error ?? t("HTTP @status", { "@status": r.status }));
    void load();
    onChange();
  };
  if (!room) return <div className="grid flex-1 place-items-center text-soft">{error ?? "…"}</div>;
  const members = room.members.map((m) => bots.find((b) => b.id === m)).filter((b): b is WsBot => Boolean(b));
  const busy = room.busy ? bots.find((b) => b.id === room.busy) : null;
  return <SiteRoomView room={room} members={members} busy={busy} bots={bots} text={text} setText={setText} error={error} send={send} end={end} />;
}
