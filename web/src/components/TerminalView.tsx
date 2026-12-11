// Terminal view: the real `claude --resume <id>` for this session, rendered by ghostty-web
// (Ghostty's VT parser in WASM, the web sibling of the libghostty Heeler uses on iOS).
import { FitAddon, init, Terminal } from "ghostty-web";
import { Power, RotateCcw, TerminalSquare } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { report } from "../lib/telemetry";
import { t } from "../lib/i18n";
import { wsUrl } from "../lib/host";
import { LOOK, NEW_FRAME } from "../lib/look";

// the Claude look (c · 05 Terminal): the terminal sits in a rounded card under the top bar, with a quieter bar
const CLAUDE = NEW_FRAME && LOOK !== "purple";

type Status =
  | { s: "connecting" }
  | { s: "live"; fresh: boolean; command: string }
  | { s: "exited"; code: number }
  | { s: "takenover" }
  | { s: "closed"; reason: string };

// Claude Code's first-run question for a folder it has never opened interactively. Chat (the Agent SDK)
// does not ask it, so a bot folder used only from Chat asks it the first time Terminal opens there.
// We read the screen text and ask the same question in our own card; the answer is typed into the TUI.
type Ask = { kind: "trust"; folder: string; yesFirst: boolean };
// The TUI draws gaps with cursor moves, not spaces: turn "cursor forward N" into spaces, drop other escapes,
// then match with all whitespace removed so layout never breaks the match.
const strip = (t: string) =>
  t
    .replace(/\x1b\[(\d*)C/g, (_m, n) => " ".repeat(Math.min(Number(n || 1), 200)))
    .replace(/\x1b\[[0-9;?]*[ -\/]*[@-~]/g, "\n")
    .replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g, "")
    .replace(/\x1b[()][A-Za-z0-9]/g, "");
const flat = (t: string) => t.replace(/\s+/g, "");
function askIn(screen: string): Ask | null {
  const f = flat(screen);
  const yes = f.lastIndexOf("Yes,Itrustthisfolder");
  if (yes < 0 || !f.slice(yes).includes("Entertoconfirm")) return null;
  const no = f.lastIndexOf("No,exit", yes);
  const m = screen.match(/Accessing workspace:[\s]*([^\n]+(?:\n\s*\/[^\n]+)?)/g)?.pop();
  const folder = (m ?? "").replace(/Accessing workspace:/, "").replace(/\s+/g, " ").trim();
  return { kind: "trust", folder, yesFirst: no < 0 };
}

let ready: Promise<void> | null = null;
const ghostty = () => (ready ??= init());

const THEMES = {
  dark: { background: "#121110", foreground: "#e8e6e3", cursor: "#e8892b", selectionBackground: "#5a3a1e" },
  light: { background: "#171513", foreground: "#ebe8e4", cursor: "#e8892b", selectionBackground: "#5a3a1e" },
  claude: { background: "#0f0f0f", foreground: "#ececec", cursor: "#ececec", selectionBackground: "#3a3a3a" },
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
  const [ask, setAsk] = useState<Ask | null>(null);
  const answered = useRef(false);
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
        theme: CLAUDE ? THEMES.claude : dark ? THEMES.dark : THEMES.light,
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
      const ws = new WebSocket(wsUrl(`/api/term?${q}`));
      ws.binaryType = "arraybuffer";
      sock.current = ws;
      setStatus({ s: "connecting" });
      const dec = new TextDecoder();
      let screen = "";
      // a burst of output (herdr attach flushing on Detach, a long tool result) arrives as hundreds of chunks: looking for a
      // question and setting React state on every chunk froze the page (Nat 2026-11-29: "when detach it freezed").
      // Look once per frame, and only touch state when the answer changes.
      let looking = false;
      let lastAsk = "";
      const look = () => {
        looking = false;
        if (disposed) return;
        const a = askIn(screen);
        const key = a ? JSON.stringify(a) : "";
        if (key === lastAsk) return;
        lastAsk = key;
        setAsk((cur) => (a ? (answered.current ? cur : a) : null));
        if (!a) answered.current = false;
      };
      ws.onmessage = (e) => {
        if (typeof e.data !== "string") {
          const bytes = new Uint8Array(e.data);
          term?.write(bytes);
          screen = (screen + strip(dec.decode(bytes, { stream: true }))).slice(-6000);
          if (!looking) {
            looking = true;
            requestAnimationFrame(look);
          }
          return;
        }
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
  const answer = (trust: boolean) => {
    const ws = sock.current;
    if (!ask || ws?.readyState !== WebSocket.OPEN) return;
    answered.current = true;
    // the TUI starts on its first option; move to the chosen one, then Enter
    const down = trust !== ask.yesFirst;
    ws.send(JSON.stringify({ type: "input", data: down ? "\x1b[B" : "" }));
    setTimeout(() => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify({ type: "input", data: "\r" })), 80);
    report("term.ask", { kind: ask.kind, trust }, sessionId);
    setAsk(null);
  };

  const command = status.s === "live" ? status.command : pane ? `herdr agent attach ${pane}` : sessionId ? `claude --resume ${sessionId}` : "claude";
  const bar = (
    <div className={CLAUDE ? "flex h-10 shrink-0 items-center gap-2.5 border-b border-[#222] bg-[#141414] pr-2 pl-3.5" : "flex h-10 shrink-0 items-center gap-3 border-b border-white/10 px-4 text-[13px] text-[#b9b4ad]"}>
      <TerminalSquare size={15} className={CLAUDE ? "shrink-0 text-[#9a9a9a]" : "text-[#e8892b]"} />
      {/* the Claude look shows a session id as its first 8 characters, as everywhere else in that look */}
      <span className={CLAUDE ? "truncate font-mono text-[12.5px] leading-4 text-[#b3b3b3]" : "truncate font-mono text-[12px]"} title={CLAUDE ? command : undefined}>
        {CLAUDE ? command.replace(/\b([0-9a-f]{8})-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/g, "$1") : command}
      </span>
      <span className={`ml-auto flex items-center ${CLAUDE ? "gap-2.5" : "gap-2"}`}>
        <StatusPill status={status} />
        {status.s === "live" && (
          <button
            type="button"
            onClick={end}
            className={CLAUDE ? "flex items-center gap-1.5 rounded-lg border border-[#333] px-2.5 py-[5px] text-[13px] leading-4 text-[#d6d6d6] hover:bg-white/5" : "flex items-center gap-1.5 rounded-md px-2 py-1 text-[12px] text-[#d8d3cc] hover:bg-white/10"}
          >
            <Power size={13} /> {pane ? t("Detach") : t("End")}
          </button>
        )}
        {pane && status.s === "exited" && !takeover && (
          <button
            type="button"
            onClick={() => setTakeover(true)}
            title={t("herdr gives the terminal to one viewer at a time; take it from the other one")}
            className={CLAUDE ? "rounded-lg border border-[#333] px-2.5 py-[5px] text-[13px] leading-4 text-[#f0b35a] hover:bg-white/5" : "rounded-md px-2 py-1 text-[12px] text-[#f3c48e] hover:bg-white/10"}
          >
            {t("Take over")}
          </button>
        )}
        {status.s !== "live" && status.s !== "connecting" && (
          <button
            type="button"
            onClick={() => setGeneration((g) => g + 1)}
            className={CLAUDE ? "flex items-center gap-1.5 rounded-lg bg-[#ededed] px-2.5 py-[5px] text-[13px] leading-4 font-medium text-black hover:bg-white" : "flex items-center gap-1.5 rounded-md bg-[#e8892b] px-2.5 py-1 text-[12px] font-medium text-[#1c1107] hover:bg-ginger-hover"}
          >
            <RotateCcw size={13} /> {status.s === "takenover" ? t("Take back") : t("Reconnect")}
          </button>
        )}
      </span>
    </div>
  );
  const screen = (
      <div className="relative min-h-0 flex-1">
        <div ref={host} className={`absolute inset-0 overflow-hidden ${CLAUDE ? "px-[18px] pt-3.5 pb-3" : "px-3 pt-2"}`} />
        {ask && (
          <div className="absolute inset-0 grid place-items-center bg-[#121110]/70 backdrop-blur-[2px]">
            <div className="w-[min(440px,90%)] animate-[pop_160ms_ease-out] rounded-3xl border border-white/10 bg-[#1d1b19] p-6 text-[#e8e6e3] shadow-[0_24px_60px_-20px_rgb(0_0_0/0.7)]">
              <p className="text-[12px] font-semibold tracking-[0.04em] text-[#e8892b] uppercase">{t("Claude Code asks")}</p>
              <p className="mt-2 text-[18px] leading-snug font-semibold">{t("Trust this folder?")}</p>
              <p className="mt-2 font-mono text-[12px] break-all text-[#b9b4ad]">{ask.folder || cwd}</p>
              <p className="mt-3 text-[13px] leading-relaxed text-[#b9b4ad]">
                {t("First time the terminal opens here. Claude Code will be able to read, edit and run files in it. Chat sessions do not ask this.")}
              </p>
              <div className="mt-5 flex justify-end gap-2">
                <button type="button" onClick={() => answer(false)} className="rounded-full px-4 py-2 text-[13.5px] text-[#d8d3cc] hover:bg-white/10">
                  {t("No, exit")}
                </button>
                <button type="button" autoFocus onClick={() => answer(true)} className="rounded-full bg-[#e8892b] px-4 py-2 text-[13.5px] font-semibold text-[#1c1107] hover:bg-ginger-hover">
                  {t("Yes, trust it")}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
  );
  return CLAUDE ? (
    <div className="flex min-h-0 flex-1 flex-col px-5 pt-1">
      <div className="flex min-h-0 flex-1 flex-col overflow-clip rounded-xl border border-[#262626] bg-[#0f0f0f]">
        {bar}
        {screen}
      </div>
    </div>
  ) : (
    <div className="flex min-h-0 flex-1 flex-col bg-term">
      {bar}
      {screen}
    </div>
  );
}

function StatusPill({ status }: { status: Status }) {
  const map: Record<Status["s"], [string, string]> = {
    connecting: [t("Connecting"), "bg-white/10 text-[#d8d3cc]"],
    live: [t("Live"), "bg-[#2f4a2a] text-[#a6e39a]"],
    exited: [t("Exited"), "bg-white/10 text-[#d8d3cc]"],
    takenover: [t("Open in another tab"), "bg-[#4a3520] text-[#f3c48e]"],
    closed: [t("Disconnected"), "bg-[#4a2624] text-[#f5aaa3]"],
  };
  const [label, cls] = map[status.s];
  const extra = status.s === "exited" ? ` · ${t("code @n", { "@n": status.code })}` : status.s === "live" && status.fresh ? ` · ${t("started")}` : "";
  if (CLAUDE) {
    // c · 05: a soft pill with a small square dot; "started" (a new claude, not an attach) moves to the tooltip
    const tone = { connecting: "#9a9a9a", live: "#5fc48a", exited: "#9a9a9a", takenover: "#f0b35a", closed: "#f07a72" }[status.s];
    return (
      <span title={label + extra} className="flex items-center gap-1.5 rounded-full px-2.5 py-[3px] text-[12.5px] leading-4 font-medium tabular" style={{ color: tone, backgroundColor: `${tone}1a` }}>
        <span className="size-[7px] shrink-0 rounded-sm" style={{ backgroundColor: tone }} />
        {status.s === "exited" ? label + extra : label}
      </span>
    );
  }
  return <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium tabular ${cls}`}>{label + extra}</span>;
}
