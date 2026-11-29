// ⌘K (Ctrl+K): go anywhere, do anything, from any page (Nat 2026-11-29: "add cmd + k"). The fleet's ⌘K is a palette
// (arra-oracle-v3 #25 "Command bar + ⌘K palette", herdr's goto picker), so this is one too: type to filter pages,
// workspaces, bots, recent sessions and team actions; ↑/↓ to move, Enter to run, Esc to close. ⌘J stays the send bar.
import { Bot, Command, LayoutGrid, MessagesSquare, Moon, Plus, Power, Search, Settings, SquareTerminal, Users } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { SessionInfo } from "./api";
import { BotAvatar } from "./identity";
import { titleOf } from "./lib";
import { useWorkspace } from "./workspace";

type Item = { id: string; group: string; label: string; sub?: string; icon: React.ReactNode; run: () => void | Promise<void>; keys?: string };

export function CommandPalette({ sessions, onClose, onSendBar, onNote }: {
  sessions: SessionInfo[] | null;
  onClose: () => void;
  onSendBar: () => void;
  onNote: (s: string) => void;
}) {
  const { id: wsId, ws, list, switchTo } = useWorkspace();
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    input.current?.focus();
  }, []);

  const go = (hash: string) => () => {
    location.hash = hash;
  };
  // a team action posts to the same routes the team page uses, then says what happened
  const post = (path: string, what: string) => async () => {
    onNote(`${what}…`);
    const r = await fetch(`/api/workspaces/${wsId}/${path}`, { method: "POST" }).catch(() => null);
    const d = r ? ((await r.json().catch(() => ({}))) as { did?: string; error?: string } | { did?: string; name?: string }[]) : { error: "no answer" };
    onNote(Array.isArray(d) ? `${what}: ${d.length} members` : `${what}: ${d.did ?? d.error ?? "done"}`);
  };

  const items = useMemo<Item[]>(() => {
    const out: Item[] = [
      { id: "p:home", group: "Go to", label: "Home", icon: <LayoutGrid size={15} />, run: go("#/") },
      { id: "p:new", group: "Go to", label: "New session", icon: <Plus size={15} />, run: go("#/new") },
      { id: "p:newbot", group: "Go to", label: "New bot", icon: <Bot size={15} />, run: go("#/newbot") },
      { id: "p:ws", group: "Go to", label: "Workspaces", icon: <LayoutGrid size={15} />, run: go("#/workspaces") },
      { id: "p:settings", group: "Go to", label: "Settings", icon: <Settings size={15} />, run: go("#/settings") },
    ];
    if (ws?.source.type === "charter") out.splice(1, 0, { id: "p:team", group: "Go to", label: "Team control", sub: ws.name, icon: <Users size={15} />, run: go("#/team") });
    if (ws && ws.bots.length) out.push({ id: "a:send", group: "Do", label: "Send a line to a bot", sub: "send bar", keys: "⌘J", icon: <Command size={15} />, run: onSendBar });
    if (ws?.source.type === "charter") {
      out.push({ id: "a:wakeall", group: "Do", label: "Wake all members", sub: ws.name, icon: <Power size={15} />, run: post("wake-all", "Wake all") });
      out.push({ id: "a:sleepall", group: "Do", label: "Sleep all members", sub: "keeps the team list", icon: <Moon size={15} />, run: post("sleep-all", "Sleep all") });
      for (const b of ws.bots) {
        out.push({ id: `a:open:${b.id}`, group: "Do", label: `Open ${b.name}`, sub: "in herdr, keeps running", icon: <SquareTerminal size={15} />, run: post(`bots/${b.id}/wake`, `Open ${b.name}`) });
        out.push({ id: `a:close:${b.id}`, group: "Do", label: `Close ${b.name}`, sub: "to sleep, transcript kept", icon: <Moon size={15} />, run: post(`bots/${b.id}/sleep`, `Close ${b.name}`) });
      }
    }
    for (const b of ws?.bots ?? [])
      out.push({ id: `b:${b.id}`, group: "Bots", label: b.name, sub: b.title, icon: <BotAvatar of={b.cwd} size={18} />, run: go(`#/wbot/${b.id}`) });
    for (const w of list)
      if (w.id !== wsId) out.push({ id: `w:${w.id}`, group: "Switch workspace", label: w.name, sub: w.kind === "local" ? "this computer" : `${w.bots} bots`, icon: <Users size={15} />, run: () => switchTo(w.id) });
    for (const s of [...(sessions ?? [])].sort((a, b) => b.lastModified - a.lastModified).slice(0, 40))
      out.push({ id: `s:${s.sessionId}`, group: "Sessions", label: titleOf(s), sub: s.cwd?.split("/").pop(), icon: <MessagesSquare size={15} />, run: go(`#/s/${s.sessionId}`) });
    return out;
  }, [ws, wsId, list, sessions]);

  // every typed word must appear somewhere in the label, sub or group (case-blind); Thai works since it is substring
  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const hit = (i: Item) => words.every((w) => `${i.label} ${i.sub ?? ""} ${i.group}`.toLowerCase().includes(w));
    const r = words.length ? items.filter(hit) : items.filter((i) => !i.id.startsWith("a:open:") && !i.id.startsWith("a:close:"));
    return r.slice(0, 60);
  }, [q, items]);
  useEffect(() => {
    setSel(0);
  }, [q]);
  useEffect(() => {
    listRef.current?.querySelector(`[data-i="${sel}"]`)?.scrollIntoView({ block: "nearest" });
  }, [sel]);

  const run = (i: Item | undefined) => {
    if (!i) return;
    onClose();
    void i.run();
  };
  const key = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") return e.preventDefault(), onClose();
    if (e.key === "ArrowDown") return e.preventDefault(), setSel((s) => Math.min(s + 1, shown.length - 1));
    if (e.key === "ArrowUp") return e.preventDefault(), setSel((s) => Math.max(s - 1, 0));
    if (e.key === "Enter") return e.preventDefault(), run(shown[sel]);
  };

  let last = "";
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/35 pt-[12vh]" onMouseDown={onClose}>
      <div className="w-[min(640px,92vw)] overflow-hidden rounded-2xl border border-line bg-bg shadow-[0_30px_80px_-20px_rgba(0,0,0,0.5)]" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3 border-b border-line px-4 py-3">
          <Search size={17} className="text-faint" />
          <input
            ref={input}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={key}
            placeholder="Go to a page, bot, session, or type an action (open thor, sleep all)…"
            className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-faint"
          />
          <kbd className="rounded border border-line px-1.5 py-0.5 font-mono text-[11px] text-faint">esc</kbd>
        </div>
        <div ref={listRef} className="max-h-[56vh] overflow-y-auto py-1.5">
          {shown.length === 0 && <p className="px-4 py-6 text-center text-[13.5px] text-faint">Nothing matches “{q}”.</p>}
          {shown.map((i, n) => {
            const head = i.group !== last ? ((last = i.group), i.group) : null;
            return (
              <div key={i.id}>
                {head && <p className="px-4 pt-2.5 pb-1 text-[11px] font-semibold tracking-wide text-faint uppercase">{head}</p>}
                <button
                  type="button"
                  data-i={n}
                  onMouseMove={() => setSel(n)}
                  onClick={() => run(i)}
                  className={`flex w-full items-center gap-3 px-4 py-2 text-left ${n === sel ? "bg-side" : ""}`}
                >
                  <span className="grid w-5 shrink-0 place-items-center text-soft">{i.icon}</span>
                  <span className="min-w-0 flex-1 truncate text-[14px]">{i.label}</span>
                  {i.sub && <span className="max-w-[40%] shrink-0 truncate text-[12.5px] text-faint">{i.sub}</span>}
                  {i.keys && <kbd className="shrink-0 rounded border border-line px-1.5 py-0.5 font-mono text-[11px] text-faint">{i.keys}</kbd>}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
