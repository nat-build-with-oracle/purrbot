// The team, from its charter (Nat 2026-11-29: "เริ่มจาก Team Charter ... Session บอก Team Member ... เปิดปิดได้ในเว็บ").
// Simple on purpose: one row per member with what it is (role, folder, machine, herdr session, token name) and what it is
// doing now (awake in a herdr pane, or asleep). Three actions, all at session level (worktrees are the user's):
//   Chat   one turn at a time through purrbot; works asleep or awake, nothing is left running
//   Open   wake it in its herdr session (its sleep card when it has one, else claude --resume <newest>)
//   Close  put it to sleep (herdr-sleep: transcript kept, a wake card written)
// The newer looks follow their Paper designs (Nat 2026-12-06): Purple a heavy "N of M awake." heading, four cards a row,
// then the charter and the audit log as two panels; the Claude look a serif heading, three cards a row on a short band,
// and the charter and the audit log behind two quiet links at the foot.
import { NeedsWorkspace } from "./workspace/NeedsWorkspace";
import { useCallback, useEffect, useState } from "react";
import { FileCode, Moon, Power, RefreshCw } from "lucide-react";
import { GithubLink } from "./github";
import { useWorkspace } from "./workspace";
import { shortPath } from "./util";
import { NEW_FRAME } from "./look";
import { hasSleep, type Live, type Prefill } from "./team/shared";
import { SiteTeam } from "./team/SiteTeam";
import { AuditList } from "./team/Audit";
import { AddMember, AlsoHere, MemberCard } from "./team/Members";
import { CharterFiles } from "./team/Charter";
import { HerdrCommands } from "./team/Herdr";

export { CharterFiles } from "./team/Charter";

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
  useEffect(() => {
    void load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [load]);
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
    return <NeedsWorkspace title="Team works on a workspace" what="Team shows a workspace's bots, who is awake, and wakes or sleeps them." />;
  if (NEW_FRAME)
    return <SiteTeam ws={ws} wsId={wsId} live={live} busy={busy} note={note} act={act} chat={chat} load={load} prefill={prefill} setPrefill={setPrefill} onAdded={(n) => (setNote(n), reloadWs())} />;
  const rows = ws.bots;
  const awake = rows.filter((b) => live[b.id]?.awake).length;
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-[1080px] px-8 pt-10 pb-16">
        <div className="flex flex-wrap items-end gap-4">
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-medium tracking-wide text-faint uppercase">Team charter</p>
            <h2 className="page-title text-[40px] leading-[1.05] font-bold tracking-[-0.03em]">{ws.name}</h2>
            <p className="mt-2 text-[14.5px] text-soft tabular">
              {rows.length} {rows.length === 1 ? "member" : "members"} · <span className="font-semibold text-[#3f9a5a]">{awake} awake</span> · {rows.length - awake} asleep
            </p>
            {ws.source.type !== "manual" && <p className="mt-0.5 truncate font-mono text-[12.5px] text-faint">{shortPath(ws.source.path)}</p>}
            {/* the charter's own repo on GitHub (a team file outside git says "local only"); a hand-made workspace has none */}
            {ws.source.type === "charter" ? (
              <GithubLink path={ws.source.path} showMissing className="mt-1 font-mono text-[12.5px]" />
            ) : ws.source.type === "manual" ? (
              <p className="mt-1 text-[12.5px] text-faint">Made by hand: no charter repo. A team charter in git (Workspaces → Import → Team charter) gives it one.</p>
            ) : null}
          </div>
          <button type="button" onClick={() => void load()} className="rounded-lg border border-line p-2 text-soft hover:text-ink" title="Refresh">
            <RefreshCw size={16} />
          </button>
          {hasSleep(ws.bots) && (
            <button type="button" disabled={!!busy} onClick={() => void act("start", "start")} title="Wake the long-run members (the team file's sleep: longrun); ad hoc and short ones wake per message" className="flex items-center gap-2 rounded-full border border-line px-4 py-2 text-[14px] font-semibold text-soft hover:text-ink disabled:opacity-50">
              <Power size={15} /> {busy === "start" ? "Starting…" : "Start team"}
            </button>
          )}
          <button type="button" disabled={!!busy} onClick={() => void act("wake-all", "wake-all")} className="flex items-center gap-2 rounded-full bg-ginger-fill px-4 py-2 text-[14px] font-semibold text-ginger-ink disabled:opacity-50">
            <Power size={15} /> {busy === "wake-all" ? "Waking…" : "Wake all"}
          </button>
          <button type="button" disabled={!!busy} onClick={() => void act("room-in", "room-in")} className="rounded-full border border-line px-4 py-2 text-[14px] font-semibold text-soft hover:text-ink disabled:opacity-50" title="Show the awake members side by side in one herdr space (herdr-room); nothing restarts">
            {busy === "room-in" ? "Opening…" : "Open as room"}
          </button>
          <button type="button" disabled={!!busy} onClick={() => void act("room-out", "room-out")} className="rounded-full border border-line px-4 py-2 text-[14px] text-soft hover:text-ink disabled:opacity-50" title="Each back to a space of its own">
            {busy === "room-out" ? "…" : "Back to own spaces"}
          </button>
          <button type="button" disabled={!!busy} onClick={() => void act("sleep-all", "sleep-all")} className="flex items-center gap-2 rounded-full border border-line px-4 py-2 text-[14px] font-semibold text-soft hover:text-ink disabled:opacity-50">
            <Moon size={15} /> {busy === "sleep-all" ? "Closing…" : "Sleep all"}
          </button>
          {ws.source.type !== "manual" && (
            <button type="button" onClick={() => dispatchEvent(new Event("purrbot-team-yaml"))} className="flex items-center gap-2 rounded-full border border-line px-4 py-2 text-[14px] font-semibold text-soft hover:text-ink" title="Open the team file (YAML) this page reads">
              <FileCode size={15} /> YAML
            </button>
          )}
        </div>
        <HerdrCommands rows={rows} live={live} />
        {note && <p className="mt-4 rounded-xl border border-line bg-side px-4 py-3 text-[13.5px] text-soft">{note}</p>}

        <div className="mt-8 grid grid-cols-[repeat(auto-fill,minmax(232px,1fr))] gap-4">
          {rows.map((b) => (
            <MemberCard key={b.id} b={b} l={live[b.id]} busy={busy} act={act} chat={chat} />
          ))}
        </div>
        <AlsoHere session={rows.map((b) => b.session).find(Boolean) ?? null} memberDirs={rows.map((b) => b.cwd)} onAdd={(x) => setPrefill(x)} />
        {ws.source.type === "charter" && <AddMember key={prefill?.body ?? "new"} wsId={wsId} onDone={(n) => (setNote(n), reloadWs())} prefill={prefill} />}
        {ws.source.type !== "manual" && <CharterFiles wsId={wsId} />}
        <AuditList />
        <p className="mt-4 text-[12.5px] text-faint">
          Chat works whether a member is awake or asleep. Open keeps it running in herdr for long work; Close puts it back to sleep, so nothing sits in RAM. Worktrees are yours: this page works per session only.
        </p>
      </div>
    </div>
  );
}
