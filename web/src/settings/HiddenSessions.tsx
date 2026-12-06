// Hidden sessions: how many are hidden from purrbot, and a button that brings them all back (one look each).
import { useEffect, useState } from "react";
import { Row, Group, CRow, PMore, pBtn } from "./parts";

// Sessions hidden with "Hide from purrbot" (a right-click on a session): count and bring them all back.
export function HiddenSessions({ variant = "classic" }: { variant?: "classic" | "purple" | "claude" }) {
  const [n, setN] = useState<number | null>(null);
  const load = () => fetch("/api/prefs").then((r) => r.json()).then((p) => setN((p.hiddenSessions ?? []).length));
  useEffect(() => {
    load();
  }, []);
  const unhide = async () => {
    const p = await fetch("/api/prefs").then((r) => r.json());
    await fetch("/api/prefs", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...p, hiddenSessions: [] }) });
    load();
  };
  if (variant === "purple")
    return (
      <div title="Right-click a session, Hide from purrbot. The session itself stays in Claude Code.">
        <PMore
          title="Hidden sessions"
          note={`${n ?? "…"} hidden · they stay in Claude Code`}
          action={
            <button type="button" onClick={unhide} disabled={!n} className={pBtn}>
              Show again
            </button>
          }
        />
      </div>
    );
  if (variant === "claude")
    return (
      <CRow label="Hidden from purrbot" note="Right-click a session, Hide from purrbot. The session itself stays in Claude Code.">
        <span className="flex items-center gap-3">
          <span className="text-[14px] leading-[18px] tabular">{n ?? "…"} hidden</span>
          <button type="button" onClick={unhide} disabled={!n} className="flex h-8 items-center rounded-lg border border-select px-3 text-[13px] leading-4 hover:bg-raise disabled:opacity-40">
            Show them again
          </button>
        </span>
      </CRow>
    );
  return (
    <Group title="Hidden sessions">
      <Row label="Hidden from purrbot" note="Right-click a session, Hide from purrbot. The session itself stays in Claude Code.">
        <div className="flex items-center gap-3">
          <span className="text-[13.5px] tabular">{n ?? "…"} hidden</span>
          <button type="button" onClick={unhide} disabled={!n} className="rounded-full border border-line px-3 py-1 text-[13px] font-medium hover:bg-side disabled:opacity-40">
            Show them again
          </button>
        </div>
      </Row>
    </Group>
  );
}
