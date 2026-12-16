// The status line under the composer: what really runs this session now.
import { useRef, useState } from "react";
import { useLive } from "../lib/data";
import type { BusEventType } from "../lib/bus";
import { ChevronUp, ShieldOff } from "lucide-react";
import { t } from "../lib/i18n";
import { DOT, TONE } from "../lib/lib";
import { modelName, paneFacts, paneTone } from "./statusFacts";

// What really runs this session now, like Claude Code's own statusline (Nat 2026-11-29: "can you show current like
// this"): when a herdr pane holds the session, that pane's bottom lines (its model, context, account) — the composer's
// pickers do not apply there, the message is typed into the pane; otherwise the last turn's proof (engine → where, model).
type SessionStatusData =
  | { kind: "pane"; hsession: string; pane: string; status: string; lines: string[] }
  | { kind: "turn"; engine: string | null; dest: string | null; model: string | null; creds: string[]; ctx?: number | null };
const EVENTS: BusEventType[] = ["sessions.changed", "agents.changed", "turn.ended"];

export function SessionStatus({ id }: { id: string }) {
  const [st, setSt] = useState<SessionStatusData | null>(null);
  const shown = useRef(id);
  shown.current = id;
  // again when this session's transcript is written, a pane moves or a turn ends (bus), on focus and a slow safety poll
  useLive(
    EVENTS,
    () => {
      const want = id;
      void fetch(`/api/sessions/${want}/status`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => shown.current === want && setSt(d))
        .catch(() => {});
    },
    { key: id, match: (e) => e.type === "agents.changed" || ("ids" in e && e.ids.includes(id)) || ("id" in e && e.id === id) },
  );
  if (!st) return null;
  return <ClassicStatus st={st} id={id} />;
}

const WORD = { need: t("needs you"), work: t("working"), idle: t("live, idle") } as const;
const sep = <span className="shrink-0 text-line" aria-hidden>·</span>;

// Every look (2026-12-07, Nat: "bring status line in"): the status line as one row of facts under the composer: the pane's
// state, the pane, the model, how full the context is, the plan's usage, the branch, a permission mode worth seeing.
// Before, the pane's six raw lines sat in a grey box under every session. Details opens them as they are.
function ClassicStatus({ st, id }: { st: SessionStatusData; id: string }) {
  const [open, setOpen] = useState(false);
  if (st.kind === "turn" && !st.engine && !st.model) return null;
  const f = st.kind === "pane" ? paneFacts(st.lines) : {};
  const model = st.kind === "pane" ? f.model : modelName(st.model);
  const ctx = st.kind === "pane" ? f.ctxPct : undefined;
  const tone = st.kind === "pane" ? paneTone(st.status) : null;
  const creds = st.kind === "turn" ? (st.creds.includes("CLAUDE_CODE_OAUTH_TOKEN") ? t("Claude token") : st.creds.includes("ANTHROPIC_AUTH_TOKEN") ? t("provider key") : st.creds.includes("ANTHROPIC_API_KEY") ? t("API key") : t("Claude login")) : null;
  const raw =
    st.kind === "pane"
      ? st.lines.map((l) => l.replace(/\\~/g, "~"))
      : [`📡 ${id.slice(0, 8)} • ${st.model ?? "?"} • ${st.engine ?? "?"} → ${st.dest ?? "?"} · 🔐 ${creds}${st.ctx ? ` · ${t("ctx")} ${Math.round(st.ctx / 1000)}k` : ""}`];
  return (
    <div className="relative mx-auto mt-2 flex max-w-[760px] justify-center">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        title={st.kind === "pane" ? t("herdr @session @pane: the pane's status line. Click for every line.", { "@session": st.hsession, "@pane": st.pane }) : t("The last turn of this session, as purrbot ran it. Click for the whole line.")}
        className="flex min-w-0 max-w-full items-center gap-2 overflow-hidden rounded-full px-2.5 py-1 text-[12px] leading-4 whitespace-nowrap text-soft hover:bg-side"
      >
        {tone && (
          <span className={`flex shrink-0 items-center gap-1.5 font-medium ${TONE[tone]}`}>
            <span className={`size-1.5 rounded-full ${DOT[tone]}`} />
            {WORD[tone]}
          </span>
        )}
        {st.kind === "pane" && (
          <>
            {sep}
            <span className="shrink-0 @max-2xl:hidden">
              {t("herdr @session ›", { "@session": st.hsession ?? "" })} <span className="font-mono text-[11.5px]">{st.pane}</span>
            </span>
            <span className="@max-2xl:hidden">{sep}</span>
          </>
        )}
        {model && (
          <span className="shrink-0 font-medium text-ink">
            {model}
            {f.effort && <span className="font-normal text-faint"> · {f.effort}</span>}
          </span>
        )}
        {st.kind === "turn" && (
          <>
            {sep}
            <span className="min-w-0 truncate">
              {st.engine ?? "?"} → {st.dest ?? "?"}
            </span>
            {sep}
            <span className="shrink-0 @max-xl:hidden">{creds}</span>
            {st.ctx ? (
              <>
                {sep}
                <span className="shrink-0 tabular">{t("ctx")} {Math.round(st.ctx / 1000)}k</span>
              </>
            ) : null}
          </>
        )}
        {ctx !== undefined && (
          <>
            {sep}
            <span className="flex shrink-0 items-center gap-1.5 tabular" title={f.ctxText ? t("context @ctx", { "@ctx": f.ctxText }) : undefined}>
              {t("ctx")}
              <span className="relative h-1.5 w-9 overflow-hidden rounded-full bg-raise">
                <span className={`absolute inset-y-0 left-0 rounded-full ${ctx >= 80 ? "bg-[#b7791f] dark:bg-[#e0a43a]" : "bg-soft"}`} style={{ width: `${ctx}%` }} />
              </span>
              <span className={ctx >= 80 ? TONE.need : ""}>{ctx}%</span>
            </span>
          </>
        )}
        {f.limitPct !== undefined && (
          <span className="flex shrink-0 items-center gap-2 tabular @max-xl:hidden" title={t("the plan's usage, and the time until it resets")}>
            {sep}
            {t("limit")} {f.limitPct}%{f.limitReset && <span className="text-faint">· {f.limitReset}</span>}
          </span>
        )}
        {f.branch && (
          <span className="flex min-w-0 items-center gap-2 @max-xl:hidden">
            {sep}
            <span className="truncate font-mono text-[11.5px]">{f.branch}</span>
          </span>
        )}
        {f.mode && (
          <span className={`flex shrink-0 items-center gap-1 @max-lg:hidden ${f.mode === "bypass permissions" ? TONE.need : ""}`} title={t("@mode on: set in the pane (shift+tab there)", { "@mode": f.mode })}>
            {sep}
            {f.mode === "bypass permissions" && <ShieldOff size={12} />}
            {f.mode === "bypass permissions" ? t("bypass") : f.mode}
          </span>
        )}
        <ChevronUp size={13} className={`shrink-0 text-faint transition-transform ${open ? "" : "rotate-180"}`} aria-hidden />
      </button>
      {open && (
        <div className="absolute bottom-full left-0 z-20 mb-2 w-full overflow-x-auto rounded-xl border border-line bg-bg px-3 py-2 font-mono text-[11.5px] leading-[1.55] text-soft shadow-[0_10px_30px_-12px_rgb(0_0_0/0.3)]">
          {raw.map((l, i) => (
            <div key={i} className="whitespace-pre">
              {l}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
