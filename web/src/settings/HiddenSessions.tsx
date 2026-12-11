// Hidden sessions: how many are hidden from purrbot, and a button that brings them all back .
import { useEffect, useState } from "react";
import { CRow } from "./parts";
import { t } from "../lib/i18n";

// Sessions hidden with "Hide from purrbot" (a right-click on a session): count and bring them all back.
export function HiddenSessions() {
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
  return (
      <CRow label={t("Hidden from purrbot")} note={t("Right-click a session, Hide from purrbot. The session itself stays in Claude Code.")}>
        <span className="flex items-center gap-3">
          <span className="text-[14px] leading-[18px] tabular">{t("@n hidden", { "@n": n ?? "…" })}</span>
          <button type="button" onClick={unhide} disabled={!n} className="flex h-8 items-center rounded-lg border border-select px-3 text-[13px] leading-4 hover:bg-raise disabled:opacity-40">
            {t("Show them again")}
          </button>
        </span>
      </CRow>
    );

}
