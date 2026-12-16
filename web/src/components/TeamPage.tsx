// The team, from its charter (Nat 2026-11-29: "เริ่มจาก Team Charter ... Session บอก Team Member ... เปิดปิดได้ในเว็บ").
// Simple on purpose: one row per member with what it is (role, folder, machine, herdr session, token name) and what it is
// doing now (awake in a herdr pane, or asleep). Three actions, all at session level (worktrees are the user's):
//   Chat   one turn at a time through purrbot; works asleep or awake, nothing is left running
//   Open   wake it in its herdr session (its sleep card when it has one, else claude --resume <newest>)
//   Close  put it to sleep (herdr-sleep: transcript kept, a wake card written)
// The newer looks follow their Paper designs (Nat 2026-12-06): Purple a heavy "N of M awake." heading, four cards a row,
// then the charter and the audit log as two panels; the Claude look a serif heading, three cards a row on a short band,
// and the charter and the audit log behind two quiet links at the foot.
import { NeedsWorkspace } from "../workspace/NeedsWorkspace";
import { useLive } from "../lib/data";
import type { BusEventType } from "../lib/bus";
import { useCallback, useEffect, useState } from "react";
import { useWorkspace } from "./workspace";
import { type Live, type Prefill } from "../team/shared";
import { SiteTeam } from "../team/SiteTeam";
import { t } from "../lib/i18n";

export { CharterFiles } from "../team/Charter";

const EVENTS: BusEventType[] = ["agents.changed", "working.changed"];

export function TeamPage() {
  const { id: wsId, ws, reload: reloadWs } = useWorkspace();
  const [live, setLive] = useState<Record<string, Live>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [prefill, setPrefill] = useState<Prefill | null>(null);
  const load = useCallback(async () => {
    if (!ws || wsId === "local") return;
    const r = await fetch(`/api/workspaces/${wsId}/live`);
    if (r.ok) setLive(Object.fromEntries(((await r.json()) as Live[]).map((x) => [x.bot, x])));
  }, [wsId, ws]);
  // fetched again when the server's bus says it changed (lib/data.ts useLive), on focus, and on a slow safety poll
  useLive(EVENTS, () => void load(), { key: wsId });
  const act = async (what: string, path: string) => {
    setBusy(what);
    setNote(null);
    try {
      const r = await fetch(`/api/workspaces/${wsId}/${path}`, { method: "POST" });
      const d = (await r.json()) as Live | Live[] | { error: string };
      const rows = Array.isArray(d) ? d : "error" in d ? [] : [d];
      setNote("error" in d ? d.error : rows.map((x) => `${x.name ?? (x as unknown as { session?: string }).session ?? ""}: ${x.did}`).join(" · "));
    } finally {
      setBusy(null);
      void load();
    }
  };
  // chat: the member's newest session in its folder, else a new one there (one turn per message, nothing kept running)
  // a member on another machine: its own purrbot (the turn runs there, in the live bot's session)
  const chat = async (cwd: string, session: string | null, peer?: string | null) => {
    // asleep: continue its newest conversation in that folder (it keeps the thread), a new one only when there is none
    if (!session && !peer) {
      const r = await fetch(`/api/sessions?dir=${encodeURIComponent(cwd)}&limit=1`).catch(() => null);
      const s = r?.ok ? ((await r.json()) as { sessionId: string }[])[0]?.sessionId : undefined;
      if (s) session = s;
    }
    const hash = session ? `#/s/${session}` : `#/new?cwd=${encodeURIComponent(cwd)}`;
    if (peer) window.open(`${peer}/${hash}`, "_blank", "noopener");
    else location.hash = hash;
  };

  if (!ws || wsId === "local")
    return <NeedsWorkspace title={t("Team works on a workspace")} what={t("Team shows a workspace's bots, who is awake, and wakes or sleeps them.")} />;
  return <SiteTeam ws={ws} wsId={wsId} live={live} busy={busy} note={note} act={act} chat={chat} load={load} prefill={prefill} setPrefill={setPrefill} onAdded={(n) => (setNote(n), reloadWs())} />;
}
