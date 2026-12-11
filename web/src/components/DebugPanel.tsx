// Debug panel: what happens behind the page, live from /api/debug (server-sent events).
import { Bug, ChevronRight, Pause, Play, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { apiUrl } from "../lib/host";
import { t } from "../lib/i18n";

type Ev = { seq: number; t: number; session: string | null; kind: string; data: unknown };

const GROUPS = ["turn", "sdk", "claude", "otel", "term", "lock", "herdr", "models", "app"] as const;
const TONE: Record<string, string> = {
  turn: "bg-[#e7f0ff] text-[#2456b3] dark:bg-[#1d2a44] dark:text-[#9cc0ff]",
  sdk: "bg-[#efeaff] text-[#5b3db8] dark:bg-[#2a2244] dark:text-[#c2b1ff]",
  claude: "bg-[#f3f1ee] text-[#5f5a54] dark:bg-[#2a2826] dark:text-[#c9c3bb]",
  term: "bg-[#e8f3ea] text-[#24683a] dark:bg-[#1f3424] dark:text-[#9ad7a8]",
  lock: "bg-ginger-wash text-ginger",
  herdr: "bg-[#fff3d6] text-[#8a6300] dark:bg-[#3a2f14] dark:text-[#f1cf7a]",
  models: "bg-[#e6f6f7] text-[#1f6f78] dark:bg-[#173436] dark:text-[#8fd6dd]",
  otel: "bg-[#fdecef] text-[#a12c4b] dark:bg-[#3a1a22] dark:text-[#f2a2b6]",
  app: "bg-[#eef0f3] text-[#3d4a5c] dark:bg-[#22262c] dark:text-[#b8c3d1]",
};

type Span = { span: string; parent: string | null; name: string; t: number; ms?: number; error?: string; info?: unknown; kids: Span[] };

// call events (start/end) folded into trees: request -> function -> function
function callTrees(events: Ev[]): Span[] {
  const by = new Map<string, Span>();
  const roots: Span[] = [];
  for (const e of events) {
    if (e.kind !== "call") continue;
    const d = e.data as { span: string; parent: string | null; name: string; phase: string; ms?: number; error?: string; info?: unknown };
    if (d.phase === "start") {
      const sp: Span = { span: d.span, parent: d.parent, name: d.name, t: e.t, info: d.info, kids: [] };
      by.set(d.span, sp);
      const p = d.parent ? by.get(d.parent) : undefined;
      if (p) p.kids.push(sp);
      else roots.push(sp);
    } else {
      const sp = by.get(d.span);
      if (sp) Object.assign(sp, { ms: d.ms, error: d.error });
    }
  }
  return roots;
}

function SpanRow({ sp, depth, hideQuick }: { sp: Span; depth: number; hideQuick: boolean }) {
  const [open, setOpen] = useState(false);
  const slow = (sp.ms ?? 0) >= 500;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="flex w-full items-center gap-2 px-3 py-1 text-left hover:bg-side"
        style={{ paddingLeft: 12 + depth * 16 }}
      >
        <span className="shrink-0 text-faint">{depth ? "└" : "▸"}</span>
        <span className={`min-w-0 flex-1 truncate ${sp.error ? "text-danger" : depth ? "text-soft" : "font-semibold text-ink"}`}>{sp.name}</span>
        <span className={`shrink-0 tabular ${sp.ms === undefined ? "text-ginger" : slow ? "font-semibold text-ink" : "text-faint"}`}>
          {sp.ms === undefined ? "running" : `${sp.ms} ms`}
        </span>
      </button>
      {open && (
        <pre className="bg-code px-3 py-1.5 text-[11px] whitespace-pre-wrap" style={{ paddingLeft: 28 + depth * 16 }}>
          {JSON.stringify({ started: time(sp.t), info: sp.info, error: sp.error }, null, 2)}
        </pre>
      )}
      {sp.kids
        .filter((k) => !hideQuick || (k.ms ?? 999) >= 1 || k.kids.length)
        .map((k) => (
          <SpanRow key={k.span} sp={k} depth={depth + 1} hideQuick={hideQuick} />
        ))}
    </>
  );
}

const time = (t: number) => {
  const d = new Date(t);
  return `${d.toLocaleTimeString(undefined, { hour12: false })}.${String(d.getMilliseconds()).padStart(3, "0")}`;
};

// One line a person can scan; the full event opens below it.
function summary(e: Ev): string {
  const d = e.data as Record<string, unknown> | string;
  if (typeof d === "string") return d;
  if (!d) return "";
  if (e.kind === "sdk.stream_event") return `${d.event}${d.delta ? ` ${d.delta}` : ""}${d.text ? ` “${String(d.text).slice(0, 80)}”` : ""}`;
  if (e.kind === "sdk.system.init") return `model ${d.model} · claude ${d.claude_code_version} · ${(d.tools as unknown[])?.length ?? 0} tools · ${d.permissionMode}`;
  if (e.kind === "sdk.assistant" || e.kind === "sdk.user") {
    const c = ((d.message as { content?: unknown })?.content ?? []) as { type: string; name?: string; text?: string }[];
    return Array.isArray(c) ? c.map((b) => (b.type === "tool_use" ? `tool_use ${b.name}` : b.type === "text" ? `text “${(b.text ?? "").slice(0, 60)}”` : b.type)).join(" · ") : "";
  }
  if (e.kind.startsWith("sdk.result")) return `${d.subtype} · ${d.duration_ms} ms · ${d.num_turns} turns · in ${(d.usage as { input_tokens?: number })?.input_tokens ?? "?"} out ${(d.usage as { output_tokens?: number })?.output_tokens ?? "?"}`;
  if (e.kind === "turn.proof") return `${d.engineName} → ${d.dest} · ${(d.creds as string[])?.join(", ") || "-"} · model ${d.model}`;
  if (e.kind === "turn.start") return `${d.resume ? "resume" : "new"} · ${d.model} · auth ${d.auth} · ${d.claude}`;
  const s = JSON.stringify(d);
  return s.length > 140 ? `${s.slice(0, 140)}…` : s;
}

export function DebugPanel({
  sessionId,
  claudeDebug,
  onClaudeDebug,
  onClose,
}: {
  sessionId: string | null;
  claudeDebug: boolean;
  onClaudeDebug: (v: boolean) => void;
  onClose: () => void;
}) {
  const [events, setEvents] = useState<Ev[]>([]);
  const [paused, setPaused] = useState(false);
  const [hideDeltas, setHideDeltas] = useState(true);
  const [only, setOnly] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<Record<number, boolean>>({});
  const [live, setLive] = useState(false);
  const [tab, setTab] = useState<"events" | "calls">("events");
  const [hideQuick, setHideQuick] = useState(true);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setEvents([]);
    const es = new EventSource(apiUrl(`/api/debug${sessionId ? `?session=${sessionId}` : ""}`));
    es.onopen = () => setLive(true);
    es.onerror = () => setLive(false);
    es.onmessage = (m) => {
      if (pausedRef.current) return;
      const e = JSON.parse(m.data) as Ev;
      setEvents((list) => (list.length > 3000 ? [...list.slice(-2500), e] : [...list, e]));
    };
    return () => es.close();
  }, [sessionId]);

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return events.filter(
      (e) =>
        e.kind !== "call" &&
        !(hideDeltas && e.kind === "sdk.stream_event") &&
        (!only || e.kind.startsWith(`${only}.`)) &&
        (!t || e.kind.includes(t) || JSON.stringify(e.data).toLowerCase().includes(t)),
    ).reverse(); // newest on top
  }, [events, hideDeltas, only, q]);

  const trees = useMemo(() => (tab === "calls" ? callTrees(events) : []), [events, tab]);

  // newest is on top: stay pinned to the top unless the reader has scrolled down into older events
  useEffect(() => {
    const el = box.current;
    if (el && el.scrollTop < 120) el.scrollTop = 0;
  }, [shown]);

  return (
    <aside className="flex w-[400px] shrink-0 flex-col border-l border-line bg-bg">
      <div className="flex h-[60px] shrink-0 items-center gap-2 border-b border-line px-4">
        <Bug size={16} className="text-ginger" />
        <span className="font-semibold">{t("Debug")}</span>
        <span className={`size-2 rounded-full ${live ? "bg-[#4cae6a]" : "bg-danger"}`} title={live ? t("streaming") : t("disconnected")} />
        <span className="truncate text-[12px] text-faint">{sessionId ? t("session @id", { "@id": sessionId.slice(0, 8) }) : t("everything")}</span>
        <span className="ml-auto flex items-center gap-1">
          <IconBtn label={paused ? t("Resume") : t("Pause")} onClick={() => setPaused(!paused)}>
            {paused ? <Play size={14} /> : <Pause size={14} />}
          </IconBtn>
          <IconBtn label={t("Clear")} onClick={() => setEvents([])}>
            <Trash2 size={14} />
          </IconBtn>
          <IconBtn label={t("Close debug")} onClick={onClose}>
            <X size={15} />
          </IconBtn>
        </span>
      </div>
      <ProofCard events={events} />
      <div className="flex gap-1 border-b border-line px-4 pt-2">
        {(["events", "calls"] as const).map((tb) => (
          <button
            key={tb}
            type="button"
            onClick={() => setTab(tb)}
            className={`-mb-px border-b-2 px-2 pb-1.5 text-[12.5px] font-medium ${tab === tb ? "border-ink text-ink" : "border-transparent text-faint hover:text-ink"}`}
          >
            {tb === "events" ? t("Events") : t("Calls")}
          </button>
        ))}
      </div>
      {tab === "calls" ? (
        <>
          <label className="flex items-center gap-2 border-b border-line px-4 py-2 text-[12.5px]">
            <input type="checkbox" checked={hideQuick} onChange={(e) => setHideQuick(e.target.checked)} className="accent-[#e8892b]" />
            {t("Hide calls under 1 ms")}
            <span className="ml-auto text-faint">{t("newest on top · click a call for its inputs")}</span>
          </label>
          <div ref={box} className="min-h-0 flex-1 overflow-y-auto font-mono text-[11.5px]">
            {trees.slice(-150).reverse().map((sp) => (
              <div key={sp.span} className="border-b border-line/70 py-0.5">
                <SpanRow sp={sp} depth={0} hideQuick={hideQuick} />
              </div>
            ))}
            {!trees.length && <p className="p-4 font-sans text-[13px] text-faint">{t("No calls yet.")}</p>}
          </div>
        </>
      ) : (
      <>
      <div className="space-y-2 border-b border-line px-4 py-2.5 text-[12.5px]">
        <label className="flex items-center gap-2" title={t("Passes debug: true to query(); Claude Code's own debug log streams in as claude.stderr")}>
          <input type="checkbox" checked={claudeDebug} onChange={(e) => onClaudeDebug(e.target.checked)} className="accent-[#e8892b]" />
          <span className="font-mono">claude --debug</span>
          <span className="text-faint">{t("on the next chat turn")}</span>
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={hideDeltas} onChange={(e) => setHideDeltas(e.target.checked)} className="accent-[#e8892b]" />
          {t("Hide stream deltas")}
        </label>
        <div className="flex flex-wrap gap-1">
          {[null, ...GROUPS].map((g) => (
            <button
              key={g ?? "all"}
              type="button"
              onClick={() => setOnly(g)}
              className={`rounded-full px-2 py-0.5 text-[11.5px] font-medium ${only === g ? "bg-ink text-bg" : "bg-side text-soft hover:text-ink"}`}
            >
              {g ?? t("all")}
            </button>
          ))}
        </div>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t("Search kinds and payloads")}
          className="w-full rounded-md border border-line bg-bg px-2 py-1 outline-none placeholder:text-faint"
        />
      </div>
      <div ref={box} className="min-h-0 flex-1 overflow-y-auto font-mono text-[11.5px]">
        {shown.map((e) => {
          const g = e.kind.split(".")[0];
          return (
            <div key={e.seq} className="border-b border-line/70">
              <button
                type="button"
                onClick={() => setOpen({ ...open, [e.seq]: !open[e.seq] })}
                className="flex w-full items-start gap-2 px-3 py-1.5 text-left hover:bg-side"
              >
                <span className="shrink-0 text-faint tabular">{time(e.t)}</span>
                <span className={`shrink-0 rounded px-1.5 ${TONE[g] ?? TONE.claude}`}>{e.kind}</span>
                <span className="line-clamp-2 min-w-0 flex-1 break-all text-soft">{summary(e)}</span>
                <ChevronRight size={12} className={`mt-0.5 shrink-0 text-faint ${open[e.seq] ? "rotate-90" : ""}`} />
              </button>
              {open[e.seq] && (
                <pre className="max-h-80 overflow-auto bg-code px-3 py-2 text-[11px] leading-relaxed whitespace-pre-wrap">
                  {JSON.stringify(e.data, null, 2)}
                </pre>
              )}
            </div>
          );
        })}
        {!shown.length && (
          <p className="p-4 font-sans text-[13px] text-faint">
            {t("Nothing yet. Send a message or open the Terminal view; every step shows up here.")}
          </p>
        )}
      </div>
      </>
      )}
      <p className="shrink-0 border-t border-line px-4 py-1.5 text-[11.5px] text-faint tabular">
        {t("@shown shown · @kept kept · env values are never logged, only names", { "@shown": shown.length, "@kept": events.length })}
      </p>
    </aside>
  );
}

function IconBtn({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="grid size-7 place-items-center rounded-md text-soft hover:bg-side hover:text-ink">
      {children}
    </button>
  );
}

// The proof of the newest turn, on top (Nat 2026-11-29): engine, the process it started, where it went, which
// credential (names only) and the model that answered. Every turn is kept on the Proof page.
function ProofCard({ events }: { events: Ev[] }) {
  const last = [...events].reverse().find((e) => e.kind === "turn.proof");
  const d = (last?.data ?? null) as null | { engineName: string; process: string | null; dest: string; creds: string[]; model: string | null; viaP: boolean; sdkStdio: boolean | null };
  return (
    <div className="border-b border-line bg-[color-mix(in_oklab,var(--ginger-fill)_6%,var(--bg))] px-4 py-3 text-[12.5px]">
      <div className="flex items-center gap-2">
        <span className="font-semibold">{t("Proof · last turn")}</span>
        <a href="#/proof" className="ml-auto text-[12px] font-medium text-ginger hover:underline">{t("Proof page →")}</a>
      </div>
      {!d ? (
        <p className="mt-1 text-faint">{t("Send a message: the next turn shows what really ran here.")}</p>
      ) : (
        <dl className="mt-1.5 grid grid-cols-[76px_1fr] gap-x-2 gap-y-0.5">
          <dt className="text-faint">{t("engine")}</dt>
          <dd className="font-semibold">{d.engineName}{d.process ? (d.viaP ? ` · ${t("has -p")}` : d.sdkStdio ? ` · ${t("SDK stdio, no -p")}` : "") : ""}</dd>
          <dt className="text-faint">{t("goes to")}</dt>
          <dd>{d.dest}</dd>
          <dt className="text-faint">{t("credential")}</dt>
          <dd>{d.creds.join(", ") || t("none in env")}</dd>
          <dt className="text-faint">{t("model")}</dt>
          <dd className="font-semibold">{d.model ?? "?"}</dd>
          <dt className="text-faint">{t("process")}</dt>
          <dd className="truncate font-mono text-[11px] text-soft" title={d.process ?? ""}>{d.process ?? t("not found")}</dd>
        </dl>
      )}
    </div>
  );
}
