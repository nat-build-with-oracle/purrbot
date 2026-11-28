// Terminal view: the real `claude --resume <id>` for this session, rendered by ghostty-web
// (Ghostty's VT parser in WASM, the web sibling of the libghostty Heeler uses on iOS).
import { FitAddon, init, Terminal } from "ghostty-web";
import { Power, RotateCcw, TerminalSquare } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { report } from "./telemetry";

type Status =
  | { s: "connecting" }
  | { s: "live"; fresh: boolean; command: string }
  | { s: "exited"; code: number }
  | { s: "takenover" }
  | { s: "closed"; reason: string };

let ready: Promise<void> | null = null;
const ghostty = () => (ready ??= init());

const THEMES = {
  dark: { background: "#121110", foreground: "#e8e6e3", cursor: "#e8892b", selectionBackground: "#5a3a1e" },
  light: { background: "#171513", foreground: "#ebe8e4", cursor: "#e8892b", selectionBackground: "#5a3a1e" },
};

export function TerminalView({
  sessionId,
  cwd,
  dark,
  inject,
  onInjected,
  pane,
  auth,
  model,
  args,
  workspace,
  bot,
}: {
  sessionId: string | null;
  cwd: string;
  dark: boolean;
  pane?: string | null; // live in herdr: attach to that pane instead of starting a new claude
  auth?: string;
  model?: string; // applied when a new claude starts here; an attached or running one keeps its own
  args?: string;
  workspace?: string; // a team-workspace bot: its soul and model go to the new claude
  bot?: string;
  inject: string | null; // text from the composer, sent once (Heeler's Composer -> Send)
  onInjected: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const sock = useRef<WebSocket | null>(null);
  const [status, setStatus] = useState<Status>({ s: "connecting" });
  const [generation, setGeneration] = useState(0);
  const [takeover, setTakeover] = useState(false);

  useEffect(() => {
    let disposed = false;
    let term: Terminal | null = null;
    let fit: FitAddon | null = null;
    (async () => {
      await ghostty();
      if (disposed || !host.current) return;
      term = new Terminal({
        fontSize: 13,
        fontFamily: 'ui-monospace, "SF Mono", Menlo, monospace',
        cursorBlink: true,
        theme: dark ? THEMES.dark : THEMES.light,
      });
      fit = new FitAddon();
      term.loadAddon(fit);
      term.open(host.current);
      fit.fit();
      fit.observeResize();
      const q = new URLSearchParams({ cwd, cols: String(term.cols), rows: String(term.rows) });
      if (sessionId) q.set("session", sessionId);
      if (pane) q.set("pane", pane);
      if (pane && takeover) q.set("takeover", "1");
      if (localStorage.getItem("purrbot-claude-debug") === "1") q.set("debug", "1");
      if (auth) q.set("auth", auth);
      if (model) q.set("model", model);
      if (args) q.set("args", args);
      if (workspace && bot) {
        q.set("workspace", workspace);
        q.set("bot", bot);
      }
      const proto = location.protocol === "https:" ? "wss" : "ws";
      const ws = new WebSocket(`${proto}://${location.host}/api/term?${q}`);
      ws.binaryType = "arraybuffer";
      sock.current = ws;
      setStatus({ s: "connecting" });
      ws.onmessage = (e) => {
        if (typeof e.data !== "string") return void term?.write(new Uint8Array(e.data));
        const m = JSON.parse(e.data);
        report(`ws.${m.type}`, m, sessionId);
        if (m.type === "attached") setStatus({ s: "live", fresh: m.fresh, command: String(m.command) });
        else if (m.type === "exit") setStatus({ s: "exited", code: m.code });
        else if (m.type === "takenover") setStatus({ s: "takenover" });
      };
      ws.onclose = (e) => {
        report("ws.close", { code: e.code, reason: e.reason }, sessionId);
        setStatus((cur) => (cur.s === "live" || cur.s === "connecting" ? { s: "closed", reason: e.reason || "disconnected" } : cur));
      };
      term.onData((data) => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify({ type: "input", data })));
      term.onResize(({ cols, rows }) => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify({ type: "resize", cols, rows })));
      term.focus();
    })();
    return () => {
      disposed = true;
      // leaving the Terminal view ends this claude (or detaches from the herdr pane), so Chat is the
      // only writer again; a page reload instead reattaches within the server's 30 s grace
      const ws = sock.current;
      if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "end" }));
      ws?.close();
      sock.current = null;
      fit?.dispose();
      term?.dispose();
    };
  }, [sessionId, cwd, generation, pane, takeover]); // theme, credentials, model: read once when this terminal starts

  useEffect(() => {
    if (!inject) return;
    const ws = sock.current;
    if (ws?.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: "input", data: inject }));
      // a separate Enter after a short pause, so the TUI treats the text as typed, not pasted
      setTimeout(() => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify({ type: "input", data: "\r" })), 60);
    }
    onInjected();
  }, [inject, onInjected]);

  const end = () => sock.current?.send(JSON.stringify({ type: "end" }));

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-term">
      <div className="flex h-10 shrink-0 items-center gap-3 border-b border-white/10 px-4 text-[13px] text-[#b9b4ad]">
        <TerminalSquare size={15} className="text-[#e8892b]" />
        <span className="truncate font-mono text-[12px]">
          {status.s === "live" ? status.command : pane ? `herdr agent attach ${pane}` : sessionId ? `claude --resume ${sessionId}` : "claude"}
        </span>
        <span className="ml-auto flex items-center gap-2">
          <StatusPill status={status} />
          {status.s === "live" && (
            <button
              type="button"
              onClick={end}
              className="flex items-center gap-1.5 rounded-md px-2 py-1 text-[12px] text-[#d8d3cc] hover:bg-white/10"
            >
              <Power size={13} /> {pane ? "Detach" : "End"}
            </button>
          )}
          {pane && status.s === "exited" && !takeover && (
            <button
              type="button"
              onClick={() => setTakeover(true)}
              title="herdr gives the terminal to one viewer at a time; take it from the other one"
              className="rounded-md px-2 py-1 text-[12px] text-[#f3c48e] hover:bg-white/10"
            >
              Take over
            </button>
          )}
          {status.s !== "live" && status.s !== "connecting" && (
            <button
              type="button"
              onClick={() => setGeneration((g) => g + 1)}
              className="flex items-center gap-1.5 rounded-md bg-[#e8892b] px-2.5 py-1 text-[12px] font-medium text-[#1c1107] hover:bg-[#f09a45]"
            >
              <RotateCcw size={13} /> {status.s === "takenover" ? "Take back" : "Reconnect"}
            </button>
          )}
        </span>
      </div>
      <div ref={host} className="min-h-0 flex-1 overflow-hidden px-3 pt-2" />
    </div>
  );
}

function StatusPill({ status }: { status: Status }) {
  const map: Record<Status["s"], [string, string]> = {
    connecting: ["Connecting", "bg-white/10 text-[#d8d3cc]"],
    live: ["Live", "bg-[#2f4a2a] text-[#a6e39a]"],
    exited: ["Exited", "bg-white/10 text-[#d8d3cc]"],
    takenover: ["Open in another tab", "bg-[#4a3520] text-[#f3c48e]"],
    closed: ["Disconnected", "bg-[#4a2624] text-[#f5aaa3]"],
  };
  const [label, cls] = map[status.s];
  const extra = status.s === "exited" ? ` · code ${status.code}` : status.s === "live" && status.fresh ? " · started" : "";
  return <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium tabular ${cls}`}>{label + extra}</span>;
}
