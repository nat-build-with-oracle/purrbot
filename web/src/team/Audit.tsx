// The audit log: Classic's list and the newer looks' "Recent actions" panel.
import { useEffect, useState } from "react";
import { type WsBot } from "../api";
import { LOOK } from "../look";

// the audit log (Nat 2026-11-29: "we should have audit log all actions"): who did what, newest first
export type AuditRow = { at: string; who: string; from?: string | null; action: string; status?: number; ms?: number; machine?: string };
export function useAudit(on = true) {
  const [rows, setRows] = useState<AuditRow[]>([]);
  useEffect(() => {
    if (!on) return;
    const load = () => fetch("/api/audit?limit=30").then((r) => (r.ok ? r.json() : [])).then(setRows).catch(() => {});
    load();
    const t = setInterval(load, 10000);
    return () => clearInterval(t);
  }, [on]);
  return rows;
}
export function AuditList() {
  const rows = useAudit();
  if (!rows.length) return null;
  return (
    <div className="mt-8">
      <p className="mb-2 text-[13px] font-semibold text-soft">Recent actions (audit log)</p>
      <div className="overflow-hidden rounded-xl border border-line font-mono text-[11.5px]">
        {rows.map((r, i) => (
          <div key={i} className={`flex gap-3 px-3 py-1.5 ${i ? "border-t border-line" : ""} ${(r.status ?? 200) >= 400 ? "text-[#c4600e]" : "text-soft"}`}>
            <span className="shrink-0 text-faint">{new Date(r.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</span>
            <span className="min-w-0 flex-1 truncate">{r.action}</span>
            <span className="shrink-0 truncate">{r.who}</span>
            <span className="w-10 shrink-0 text-right">{r.status ?? ""}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// one audit line the way the designs write it: "wake demo-shop", "room-in" rather than the request path (the whole
// line, status and machine are in its tooltip)
export function actionLabel(action: string, bots: WsBot[]) {
  const m = action.match(/^POST \/api\/workspaces\/[^/]+\/(?:bots\/([^/]+)\/)?([\w-]+)$/);
  if (!m) return action;
  const bot = m[1] ? (bots.find((b) => b.id === m[1])?.name ?? m[1]) : "";
  return bot ? `${m[2]} ${bot}` : m[2];
}

// The audit log in the newer looks: Purple the "Recent actions" panel beside the charter, the Claude look a box under
// its "Recent actions" link. A failed action (HTTP 400 and up) is in the danger colour, marked "failed".
export function AuditView({ bots }: { bots: WsBot[] }) {
  const P = LOOK === "purple";
  const rows = useAudit();
  const list = rows.length ? (
    rows.map((r, i) => {
      const failed = (r.status ?? 200) >= 400;
      return (
        <div key={i} title={[r.action, r.status, r.machine, r.from].filter(Boolean).join(" · ")} className="flex items-center gap-2.5 px-4 py-[7px]">
          <span className="w-[58px] shrink-0 font-mono text-[11.5px] leading-[15px] text-faint tabular">
            {new Date(r.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" })}
          </span>
          <span className={`min-w-0 flex-1 truncate font-mono text-[11.5px] leading-[15px] ${failed ? "text-danger" : "text-ink"}`}>
            {actionLabel(r.action, bots)}
            {failed ? " · failed" : ""}
          </span>
          <span className={`max-w-[40%] shrink-0 truncate text-[12px] leading-[15px] ${P ? "text-soft" : "text-mute"}`}>{r.who}</span>
        </div>
      );
    })
  ) : (
    <p className="px-4 py-2 text-[12.5px] leading-4 text-faint">Nothing done here yet.</p>
  );
  if (P)
    return (
      <div className="flex w-[330px] shrink-0 flex-col overflow-hidden rounded-2xl border border-line bg-card">
        <div className="flex items-center border-b border-raise px-4 py-3">
          <p className="flex-1 text-[15px] leading-5 font-semibold">Recent actions</p>
          <p className="text-[12px] leading-4 text-faint">audit log</p>
        </div>
        {/* the list scrolls inside the panel and never makes the row taller */}
        <div className="relative min-h-[120px] flex-1">
          <div className="absolute inset-0 overflow-y-auto py-1.5">{list}</div>
        </div>
      </div>
    );
  return (
    <div className="overflow-hidden rounded-[14px] border border-line bg-card">
      <div className="flex items-center border-b border-line px-4 py-2.5">
        <p className="flex-1 text-[14px] leading-[18px] font-medium">Recent actions</p>
        <p className="text-[12px] leading-4 text-faint">audit log</p>
      </div>
      <div className="max-h-[360px] overflow-y-auto py-1.5">{list}</div>
    </div>
  );
}
