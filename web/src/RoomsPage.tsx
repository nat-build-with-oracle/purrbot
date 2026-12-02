// Rooms: chats with one bot or a group of bots of the workspace (rooms.ts on the server).
// Nat 2026-12-02: "สร้างแชททั้งแบบเดี่ยวแบบกลุ่มให้มันมาคุยงานกัน". @name picks who answers; a bot that @mentions
// another hands the word on. Polls the room every 2 s while it is open.
import { useCallback, useEffect, useRef, useState } from "react";
import { MessagesSquare, Plus, Send, Users } from "lucide-react";
import type { WsBot } from "./api";
import { BotAvatar } from "./identity";
import { useWorkspace } from "./workspace";
import { go } from "./lib";
import { markdown } from "./util";

const Markdown = ({ text }: { text: string }) => <div className="md [overflow-wrap:anywhere]" dangerouslySetInnerHTML={{ __html: markdown(text, { breaks: true }) }} />;

type Msg = { id: string; at: number; from: string; name: string; text: string; error?: boolean };
type RoomFull = { id: string; name: string; workspace: string; members: string[]; messages: Msg[]; busy: string | null; sessions: Record<string, string> };
type RoomItem = Omit<RoomFull, "messages"> & { count: number; last: Msg | null };

const when = (t: number) => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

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

  if (!ws || wsId === "local") return <div className="grid flex-1 place-items-center text-soft">Rooms belong to a workspace: pick one with bots first.</div>;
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

function NewRoom({ bots, wsId, onDone }: { bots: WsBot[]; wsId: string; onDone: (id?: string) => void }) {
  const [pick, setPick] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const make = async () => {
    const r = await fetch("/api/rooms", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ workspace: wsId, members: pick, name }) });
    const d = await r.json();
    if (!r.ok) return setError(d.error ?? `HTTP ${r.status}`);
    onDone(d.id);
  };
  return (
    <div className="flex-1 overflow-y-auto px-6 py-6">
      <h2 className="mb-1 text-[17px] font-semibold">New room</h2>
      <p className="mb-4 text-[13px] text-soft">One bot = a direct chat. Several = a group: everyone answers in turn, or only the ones you @mention.</p>
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Room name (optional)" className="mb-3 w-full max-w-md rounded-lg border border-line bg-bg px-3 py-2 text-[14px]" />
      <div className="mb-4 grid max-w-2xl gap-1.5 sm:grid-cols-2">
        {bots.map((b) => {
          const on = pick.includes(b.id);
          return (
            <button key={b.id} type="button" onClick={() => setPick(on ? pick.filter((x) => x !== b.id) : [...pick, b.id])} className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-left ${on ? "border-ginger bg-raise" : "border-line hover:bg-raise"}`}>
              <BotAvatar of={b.cwd} size={24} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13.5px] font-medium">{b.name}</span>
                {b.title && <span className="block truncate text-[12px] text-faint">{b.title}</span>}
              </span>
              <input type="checkbox" readOnly checked={on} />
            </button>
          );
        })}
      </div>
      {error && <p className="mb-3 text-[13px] text-red-600">{error}</p>}
      <div className="flex gap-2">
        <button type="button" disabled={!pick.length} onClick={() => void make()} className="rounded-lg bg-ink px-4 py-2 text-[13.5px] text-bg disabled:opacity-40">
          Create room ({pick.length})
        </button>
        <button type="button" onClick={() => onDone()} className="rounded-lg border border-line px-4 py-2 text-[13.5px] hover:bg-raise">
          Cancel
        </button>
      </div>
    </div>
  );
}

function RoomView({ roomId, bots, onChange }: { roomId: string; bots: WsBot[]; onChange: () => void }) {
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
