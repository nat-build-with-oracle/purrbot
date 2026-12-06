// One room drawn in the newer looks, with its day lines, times and @mention helpers.
import { ArrowUp } from "lucide-react";
import { type WsBot } from "../api";
import { BotAvatar } from "../identity";
import { go } from "../lib";
import { markdown } from "../util";
import { LOOK } from "../look";
import { type RoomFull } from "./types";

// 24-hour clock, as the designs write it (09:12, 14:01)
export const clock = (t: number) => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

// "Today", "Yesterday", a weekday within the week, else the date
export function dayLabel(t: number) {
  const d = new Date(t);
  const now = new Date();
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((start(now) - start(d)) / 86400000);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return d.toLocaleDateString([], { weekday: "long" });
  return d.toLocaleDateString([], d.getFullYear() === now.getFullYear() ? { day: "numeric", month: "short" } : { day: "numeric", month: "short", year: "numeric" });
}

export const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// the words the server reads as a mention (rooms.ts mentions(): @id, @name or @alias of a member, any case)
export function mentionRe(members: WsBot[]) {
  const words = [...new Set(members.flatMap((b) => [b.id, b.name, ...(b.aliases ?? [])]).filter(Boolean))].sort((a, b) => b.length - a.length);
  return words.length ? new RegExp(`(@(?:${words.map(escapeRe).join("|")}))(?![\\w-])`, "gi") : null;
}
// the members a message of yours asks, in the order named (the same rule as the server's)
export function asked(text: string, members: WsBot[]) {
  const low = text.toLowerCase();
  const at = (b: WsBot) => Math.min(...[b.id, b.name, ...(b.aliases ?? [])].filter(Boolean).map((n) => low.indexOf(`@${n.toLowerCase()}`)).map((i) => (i < 0 ? Infinity : i)));
  return members
    .map((b) => ({ b, i: at(b) }))
    .filter((x) => x.i < Infinity)
    .sort((x, y) => x.i - y.i)
    .map((x) => x.b.name);
}
export const andList = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

// plain text with each @mention set apart
export function Mentions({ text, re, className }: { text: string; re: RegExp | null; className: string }) {
  if (!re) return <>{text}</>;
  return <>{text.split(re).map((part, i) => (i % 2 ? <span key={i} className={className}>{part}</span> : part))}</>;
}
// the same for a bot's answer, already markdown HTML: only text outside tags and code is touched
export function markMentions(html: string, re: RegExp | null, className: string) {
  if (!re) return html;
  let code = 0;
  return html
    .split(/(<[^>]+>)/)
    .map((part) => {
      if (part.startsWith("<")) {
        if (/^<(code|pre)\b/i.test(part)) code++;
        else if (/^<\/(code|pre)>/i.test(part)) code = Math.max(0, code - 1);
        return part;
      }
      return code ? part : part.replace(re, `<span class="${className}">$1</span>`);
    })
    .join("");
}

// One room in the newer looks. The same state as Classic's RoomView (it passes it in); only the drawing differs.
export function SiteRoomView({ room, members, busy, bots, text, setText, error, send, end }: {
  room: RoomFull;
  members: WsBot[];
  busy: WsBot | null | undefined;
  bots: WsBot[];
  text: string;
  setText: (t: string) => void;
  error: string | null;
  send: () => Promise<void>;
  end: React.RefObject<HTMLDivElement | null>;
}) {
  const P = LOOK === "purple";
  const group = members.length > 1;
  const re = mentionRe(members);
  const mark = P ? "font-semibold text-ginger" : "font-semibold text-ink";
  const face = (b: WsBot | undefined, name: string, size: number) =>
    b ? (
      <BotAvatar of={b.cwd} size={size} />
    ) : (
      <span style={{ width: size, height: size }} className="grid shrink-0 place-items-center rounded-[28%] bg-raise text-[10px] text-faint uppercase">
        {name.slice(0, 1)}
      </span>
    );
  const session = (b: WsBot | undefined) =>
    b && room.sessions[b.id] ? (
      <>
        {" · "}
        <button type="button" onClick={() => go(`/s/${room.sessions[b.id]}`)} title="Open this bot's session in the room" className={P ? "font-semibold text-[#5132bb] hover:underline dark:text-ginger" : "hover:text-ink hover:underline"}>
          session
        </button>
      </>
    ) : null;
  const dayLine = (label: string, key: string) =>
    P ? (
      <p key={key} className="text-center text-[12px] leading-4 text-faint">
        {label}
      </p>
    ) : (
      <div key={key} className="flex items-center gap-3">
        <span className="h-px grow bg-raise" />
        <span className="text-[12px] leading-4 text-faint">{label}</span>
        <span className="h-px grow bg-raise" />
      </div>
    );

  // the day lines between messages; Purple opens with the day the room was made
  const items: React.ReactNode[] = [];
  let day = "";
  if (P && room.createdAt) {
    day = dayLabel(room.createdAt);
    items.push(dayLine(`${day} · room made with ${members.length} bot${members.length === 1 ? "" : "s"}`, "made"));
  }
  for (const m of room.messages) {
    const label = dayLabel(m.at);
    if (label !== day) items.push(dayLine(label, `day-${m.id}`));
    day = label;
    const b = bots.find((x) => x.id === m.from);
    if (m.from === "you") {
      const who = group ? asked(m.text, members) : [];
      const only = who.length && who.length < members.length ? ` · only ${andList(who)} answer${who.length === 1 ? "s" : ""}` : "";
      items.push(
        P ? (
          <div key={m.id} className="flex flex-col items-end gap-1">
            <p className="text-[12px] leading-4 text-faint">you · {clock(m.at)}</p>
            <div className="max-w-[80%] rounded-[18px] bg-user px-4 py-2.5 text-[15px] leading-[23px] whitespace-pre-wrap text-ink [overflow-wrap:anywhere]">
              <Mentions text={m.text} re={re} className={mark} />
            </div>
          </div>
        ) : (
          <div key={m.id} className="flex flex-col items-end gap-1.5">
            <div className="max-w-[85%] rounded-[18px] bg-user px-4 py-2.5 text-[15.5px] leading-[23px] whitespace-pre-wrap text-ink [overflow-wrap:anywhere]">
              <Mentions text={m.text} re={re} className={mark} />
            </div>
            <p className="pr-1.5 text-[12px] leading-4 text-faint">
              You · {clock(m.at)}
              {only}
            </p>
          </div>
        ),
      );
      continue;
    }
    const html = { __html: markMentions(markdown(m.text, { breaks: true }), re, mark) };
    items.push(
      P ? (
        <div key={m.id} className="flex items-start gap-3">
          {face(b, m.name, 28)}
          <div className="flex min-w-0 flex-col gap-1">
            <p className="text-[12px] leading-4 text-faint">
              {m.name} · {clock(m.at)}
              {session(b)}
            </p>
            <div className={`md text-[15px]! leading-[23px]! [overflow-wrap:anywhere] ${m.error ? "text-danger" : "text-ink"}`} dangerouslySetInnerHTML={html} />
          </div>
        </div>
      ) : (
        <div key={m.id} className="flex flex-col gap-2">
          <div className="flex min-w-0 items-center gap-2">
            {face(b, m.name, 22)}
            <span className="truncate text-[13.5px] leading-4 font-medium text-ink/90">{m.name}</span>
            <span className="shrink-0 text-[12.5px] leading-4 text-faint">
              {clock(m.at)}
              {session(b)}
            </span>
          </div>
          <div className={`md text-[17.5px]! leading-7! [overflow-wrap:anywhere] ${m.error ? "text-danger" : "text-ink"}`} dangerouslySetInnerHTML={html} />
        </div>
      ),
    );
  }
  const answering =
    busy &&
    (P ? (
      <div className="flex items-center gap-3">
        <BotAvatar of={busy.cwd} size={28} />
        <span className="flex animate-pulse items-center gap-1 rounded-[14px] bg-bg px-3 py-[9px]" aria-hidden="true">
          <span className="size-1.5 rounded-[3px] bg-ginger" />
          <span className="size-1.5 rounded-[3px] bg-ginger/60" />
          <span className="size-1.5 rounded-[3px] bg-ginger/30" />
        </span>
        <span className="text-[13px] leading-4 text-soft">{busy.name} is answering…</span>
      </div>
    ) : (
      <div className="flex items-center gap-2">
        <BotAvatar of={busy.cwd} size={22} />
        <span className="text-[13.5px] leading-4 font-medium text-ink/90">{busy.name}</span>
        <span className="text-[13.5px] leading-4 text-mute">is answering</span>
        <span className="flex animate-pulse gap-1 pl-0.5" aria-hidden="true">
          <span className="size-[5px] rounded-[3px] bg-mute" />
          <span className="size-[5px] rounded-[3px] bg-mute/65" />
          <span className="size-[5px] rounded-[3px] bg-mute/40" />
        </span>
      </div>
    ));
  const hello = room.messages.length === 0 && (
    <p className={`text-center text-[13.5px] leading-5 ${P ? "text-soft" : "text-faint"}`}>Say something. {group ? "Everyone answers in turn; write @name to ask only that bot." : ""}</p>
  );
  const input = (
    <textarea
      value={text}
      onChange={(e) => setText(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) (e.preventDefault(), void send());
      }}
      rows={1}
      placeholder={group ? `Message the room · @${members[0].name} to ask one bot` : `Message ${members[0]?.name ?? ""}`}
      className={`max-h-[200px] min-w-0 resize-none bg-transparent text-ink outline-none placeholder:text-faint [field-sizing:content] ${P ? "text-[15px] leading-[22px]" : "flex-1 py-[5px] text-[16px] leading-5"}`}
    />
  );
  const can = Boolean(text.trim());
  const names = members.map((b) => b.name).join(", ");
  const how = group ? "Everyone answers in turn" : "Direct chat";

  if (P)
    return (
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex shrink-0 items-center gap-3 border-b border-raise px-[22px] py-3.5">
          <p className="max-w-[45%] shrink-0 truncate text-[17px] leading-[22px] font-bold">{room.name}</p>
          <span className="flex shrink-0 items-center gap-[3px]">
            {members.map((b) => (
              <span key={b.id} title={b.name} className="flex">
                <BotAvatar of={b.cwd} size={22} />
              </span>
            ))}
          </span>
          <span className="min-w-0 grow truncate text-[12.5px] leading-4 text-soft">{names}</span>
          <span className="shrink-0 text-[12px] leading-4 text-faint">{how}</span>
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-[18px] overflow-y-auto px-[26px] py-[18px]">
          {items}
          {hello}
          {answering}
          <div ref={end} />
        </div>
        <div className="flex shrink-0 flex-col gap-2 px-[22px] pb-[18px]">
          {error && <p className="text-[13px] leading-[18px] text-danger">{error}</p>}
          <div className="flex flex-col gap-3.5 rounded-[18px] border border-[#dcddeb] bg-card pt-3.5 pr-3.5 pb-3 pl-[18px] focus-within:border-ginger/60 dark:border-line">
            {input}
            <div className="flex items-center justify-between gap-3">
              <p className="text-[12px] leading-4 text-faint">Enter to send · Shift + Enter for a new line</p>
              <button type="button" onClick={() => void send()} disabled={!can} aria-label="Send" className={`grid size-[34px] shrink-0 place-items-center rounded-full transition-colors ${can ? "bg-ginger-fill text-ginger-ink hover:bg-ginger-hover" : "bg-[#e1e0eb] text-[#66677b] dark:bg-raise dark:text-faint"}`}>
                <ArrowUp size={16} strokeWidth={2.2} />
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <div className="flex h-14 shrink-0 items-center gap-3 border-b border-line px-[22px]">
        <p className="max-w-[45%] shrink-0 truncate text-[16px] leading-5 font-medium">{room.name}</p>
        <span className="flex shrink-0 items-center">
          {members.map((b) => (
            <span key={b.id} title={b.name} className="flex">
              <BotAvatar of={b.cwd} size={24} />
            </span>
          ))}
        </span>
        <span className="min-w-0 truncate text-[13px] leading-4 text-mute">{names}</span>
        <span className="grow" />
        <span className="shrink-0 text-[12.5px] leading-4 text-faint">{how}</span>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-6 pt-[22px]">
        <div className="mx-auto flex w-full max-w-[640px] flex-col gap-[22px]">
          {items}
          {hello}
          {answering}
        </div>
        {/* the space under the last message is part of what scrolls into view */}
        <div ref={end} className="h-6" />
      </div>
      <div className="flex shrink-0 flex-col items-center gap-2.5 px-6 pt-2.5 pb-4">
        {error && <p className="w-full max-w-[640px] text-[13px] leading-[18px] text-danger">{error}</p>}
        <div className="flex w-full max-w-[640px] items-end gap-3 rounded-[18px] border border-select bg-raise py-[15px] pr-3 pl-[18px]">
          {input}
          <button type="button" onClick={() => void send()} disabled={!can} aria-label="Send" className={`grid size-[30px] shrink-0 place-items-center rounded-[9px] transition-colors ${can ? "bg-ginger-fill text-ginger-ink hover:bg-ginger-hover" : "bg-select text-mute"}`}>
            <ArrowUp size={15} strokeWidth={1.7} />
          </button>
        </div>
        <p className="text-center text-[12.5px] leading-4 text-faint">{group ? "Write @name to ask only that bot. A bot that @mentions another passes the word on." : "Enter to send · Shift + Enter for a new line"}</p>
      </div>
    </div>
  );
}
