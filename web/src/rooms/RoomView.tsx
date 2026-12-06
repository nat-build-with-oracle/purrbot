// One open room: polls it, scrolls to the newest message, sends yours; Classic draws it here, the newer looks in
// SiteRoomView.
import { useCallback, useEffect, useRef, useState } from "react";
import { Send } from "lucide-react";
import { type WsBot } from "../api";
import { BotAvatar } from "../identity";
import { go } from "../lib";
import { markdown } from "../util";
import { NEW_FRAME } from "../look";
import { type RoomFull } from "./types";
import { SiteRoomView } from "./SiteRoomView";

export const Markdown = ({ text }: { text: string }) => <div className="md [overflow-wrap:anywhere]" dangerouslySetInnerHTML={{ __html: markdown(text, { breaks: true }) }} />;

export const when = (t: number) => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

export function RoomView({ roomId, bots, onChange }: { roomId: string; bots: WsBot[]; onChange: () => void }) {
  const [room, setRoom] = useState<RoomFull | null>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const count = useRef(0);
  const load = useCallback(async () => {
    const r = await fetch(`/api/rooms/${roomId}`);
    if (r.ok) setRoom(await r.json());
    else setError("room not found");
  }, [roomId]);
  useEffect(() => {
    void load();
    const t = setInterval(load, 2000);
    return () => clearInterval(t);
  }, [load]);
  useEffect(() => {
    if (room && room.messages.length !== count.current) {
      count.current = room.messages.length;
      end.current?.scrollIntoView({ block: "end" });
    }
  }, [room]);
  const send = async () => {
    const t = text.trim();
    if (!t) return;
    setText("");
    const r = await fetch(`/api/rooms/${roomId}/messages`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: t }) });
    if (!r.ok) setError((await r.json()).error ?? `HTTP ${r.status}`);
    void load();
    onChange();
  };
  if (!room) return <div className="grid flex-1 place-items-center text-soft">{error ?? "…"}</div>;
  const members = room.members.map((m) => bots.find((b) => b.id === m)).filter((b): b is WsBot => Boolean(b));
  const busy = room.busy ? bots.find((b) => b.id === room.busy) : null;
  if (NEW_FRAME) return <SiteRoomView room={room} members={members} busy={busy} bots={bots} text={text} setText={setText} error={error} send={send} end={end} />;
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <div className="flex items-center gap-2 border-b border-line px-5 py-2.5">
        <span className="truncate text-[15px] font-semibold">{room.name}</span>
        <span className="flex -space-x-1.5">
          {members.map((b) => (
            <span key={b.id} title={b.name} className="rounded-full ring-2 ring-bg">
              <BotAvatar of={b.cwd} size={22} />
            </span>
          ))}
        </span>
        <span className="text-[12px] text-faint">{members.map((b) => b.name).join(", ")}</span>
      </div>
      <div className="flex-1 overflow-y-auto px-5 py-4">
        {room.messages.length === 0 && <p className="text-[13.5px] text-soft">Say something. {members.length > 1 ? "Everyone answers in turn; write @name to ask only that bot." : ""}</p>}
        {room.messages.map((m) => {
          const b = bots.find((x) => x.id === m.from);
          const mine = m.from === "you";
          return (
            <div key={m.id} className={`mb-4 flex gap-2.5 ${mine ? "flex-row-reverse" : ""}`}>
              {b ? <BotAvatar of={b.cwd} size={28} /> : <span className="grid size-7 shrink-0 place-items-center rounded-full bg-raise text-[11px]">you</span>}
              <div className={`max-w-[75%] min-w-0 ${mine ? "text-right" : ""}`}>
                <div className="mb-0.5 text-[12px] text-faint">
                  {mine ? "you" : m.name} · {when(m.at)}
                  {b && room.sessions[b.id] && (
                    <button type="button" className="ml-1.5 hover:underline" onClick={() => go(`/s/${room.sessions[b.id]}`)}>
                      session
                    </button>
                  )}
                </div>
                <div className={`inline-block rounded-2xl px-3.5 py-2 text-left text-[14px] ${mine ? "bg-user" : m.error ? "border border-red-300 text-red-700" : "bg-raise"}`}>
                  {mine ? <span className="whitespace-pre-wrap">{m.text}</span> : <Markdown text={m.text} />}
                </div>
              </div>
            </div>
          );
        })}
        {busy && (
          <div className="mb-4 flex items-center gap-2.5 text-[13px] text-soft">
            <BotAvatar of={busy.cwd} size={28} /> {busy.name} is answering…
          </div>
        )}
        <div ref={end} />
      </div>
      {error && <p className="px-5 text-[13px] text-red-600">{error}</p>}
      <div className="flex items-end gap-2 border-t border-line px-5 py-3">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) (e.preventDefault(), void send());
          }}
          rows={2}
          placeholder={members.length > 1 ? `Message the room · @${members[0].name} to ask one bot` : `Message ${members[0]?.name ?? ""}`}
          className="flex-1 resize-none rounded-xl border border-line bg-bg px-3 py-2 text-[14px]"
        />
        <button type="button" onClick={() => void send()} className="grid size-10 place-items-center rounded-xl bg-ink text-bg disabled:opacity-40" disabled={!text.trim()}>
          <Send size={16} />
        </button>
      </div>
    </div>
  );
}
