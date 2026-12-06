// The status line under the composer: what really runs this session now.
import { useEffect, useState } from "react";
import { NEW_FRAME } from "../look";
import { PURPLE } from "./look";

// What really runs this session now, like Claude Code's own statusline (Nat 2026-11-29: "can you show current like
// this"): when a herdr pane holds the session, that pane's bottom lines (its model, context, account) — the composer's
// pickers do not apply there, the message is typed into the pane; otherwise the last turn's proof (engine → where, model).
type SessionStatusData =
  | { kind: "pane"; hsession: string; pane: string; status: string; lines: string[] }
  | { kind: "turn"; engine: string | null; dest: string | null; model: string | null; creds: string[]; ctx?: number | null };
export function SessionStatus({ id }: { id: string }) {
  const [st, setSt] = useState<SessionStatusData | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () => fetch(`/api/sessions/${id}/status`).then((r) => (r.ok ? r.json() : null)).then((d) => alive && setSt(d)).catch(() => {});
    load();
    const t = setInterval(load, 5000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [id]);
  if (!st) return null;
  // the newer looks: one quiet line under the box, as the designs have no status panel
  if (NEW_FRAME) {
    const line =
      st.kind === "pane"
        ? `herdr ${st.hsession} ${st.pane} · ${st.lines.find((l) => l.trim())?.replace(/\\~/g, "~").trim() ?? st.status}`
        : st.engine || st.model
          ? `${st.model ?? "?"} · ${st.engine ?? "?"} → ${st.dest ?? "?"}${st.ctx ? ` · ctx ${Math.round(st.ctx / 1000)}k` : ""}`
          : "";
    return line ? (
      <p className={`mx-auto mt-2 truncate text-center font-mono text-[11px] leading-[14px] text-soft ${PURPLE ? "max-w-[820px]" : "max-w-[680px]"}`} title={st.kind === "pane" ? st.lines.join("\n") : "the last turn of this session, as purrbot ran it (Proof)"}>
        {line}
      </p>
    ) : null;
  }
  if (st.kind === "pane")
    return (
      <div className="mx-auto mt-2 max-w-[760px] overflow-x-auto rounded-xl border border-line bg-side px-3 py-2 font-mono text-[11.5px] leading-[1.55] text-soft" title={`herdr ${st.hsession} ${st.pane} · the pane's own status line`}>
        {st.lines.map((l, i) => (
          <div key={i} className="whitespace-pre">{l.replace(/\\~/g, "~")}</div>
        ))}
      </div>
    );
  if (!st.engine && !st.model) return null;
  return (
    <div className="mx-auto mt-2 max-w-[760px] break-words rounded-xl border border-line bg-side px-3 py-1.5 font-mono text-[11.5px] text-soft" title="the last turn of this session, as purrbot ran it (Proof)">
      📡 {id.slice(0, 8)} • {st.model ?? "?"} • {st.engine ?? "?"} → {st.dest ?? "?"} · 🔐 {st.creds.includes("CLAUDE_CODE_OAUTH_TOKEN") ? "Claude token" : st.creds.includes("ANTHROPIC_AUTH_TOKEN") ? "provider key" : st.creds.includes("ANTHROPIC_API_KEY") ? "API key" : "Claude login"}
      {st.ctx ? ` · ctx ${Math.round(st.ctx / 1000)}k` : ""}
    </div>
  );
}
