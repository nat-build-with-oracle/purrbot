// The team, from its charter (Nat 2026-11-29: "เริ่มจาก Team Charter ... Session บอก Team Member ... เปิดปิดได้ในเว็บ").
// Simple on purpose: one row per member with what it is (role, folder, machine, herdr session, token name) and what it is
// doing now (awake in a herdr pane, or asleep). Three actions, all at session level (worktrees are the user's):
//   Chat   one turn at a time through purrbot; works asleep or awake, nothing is left running
//   Open   wake it in its herdr session (its sleep card when it has one, else claude --resume <newest>)
//   Close  put it to sleep (herdr-sleep: transcript kept, a wake card written)
import { useCallback, useEffect, useState } from "react";
import { GitCommitHorizontal, MessagesSquare, Moon, Power, RefreshCw, SquareTerminal, UserPlus } from "lucide-react";
import { BotAvatar } from "./identity";
import { useWorkspace } from "./workspace";
import { shortPath } from "./util";

type Live = { bot: string; name: string; machine: string; local: boolean; awake: boolean; pane: string | null; status: string | null; session: string | null; herdr: string | null; peer?: string | null; liveSession?: string | null; did?: string };

export function TeamPage() {
  const { id: wsId, ws } = useWorkspace();
  const [live, setLive] = useState<Record<string, Live>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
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
  const chat = (cwd: string, session: string | null, peer?: string | null) => {
    const hash = session ? `#/s/${session}` : `#/new?cwd=${encodeURIComponent(cwd)}`;
    if (peer) window.open(`${peer}/${hash}`, "_blank", "noopener");
    else location.hash = hash;
  };

  if (!ws || wsId === "local")
    return <div className="grid flex-1 place-items-center p-10 text-center text-soft">Pick a team workspace first (Workspaces → Import → Team charter).</div>;
  const rows = ws.bots;
  const awake = rows.filter((b) => live[b.id]?.awake).length;
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-[1080px] px-8 pt-10 pb-16">
        <div className="flex flex-wrap items-end gap-4">
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-medium tracking-wide text-faint uppercase">Team charter</p>
            <h2 className="text-[40px] leading-[1.05] font-bold tracking-[-0.03em]">{ws.name}</h2>
            <p className="mt-2 text-[14.5px] text-soft tabular">
              {rows.length} members · <span className="font-semibold text-[#3f9a5a]">{awake} awake</span> · {rows.length - awake} asleep
              {ws.source.type !== "manual" && <span className="ml-2 font-mono text-[12.5px] text-faint">{shortPath(ws.source.path)}</span>}
            </p>
          </div>
          <button type="button" onClick={() => void load()} className="rounded-lg border border-line p-2 text-soft hover:text-ink" title="Refresh">
            <RefreshCw size={16} />
          </button>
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
        </div>
        {note && <p className="mt-4 rounded-xl border border-line bg-side px-4 py-3 text-[13.5px] text-soft">{note}</p>}

        <div className="mt-8 overflow-hidden rounded-2xl border border-line">
          {rows.map((b, i) => {
            const l = live[b.id];
            return (
              <div key={b.id} className={`flex flex-wrap items-center gap-4 px-5 py-4 ${i ? "border-t border-line" : ""}`}>
                <span className="relative shrink-0">
                  <BotAvatar of={b.cwd} size={42} />
                  <span className={`absolute -right-0.5 -bottom-0.5 size-3.5 rounded-full ring-2 ring-bg ${l?.awake ? (l.status === "working" ? "bg-[#3f9a5a] animate-pulse" : "bg-[#3f9a5a]") : "bg-[#9a948a]"}`} />
                </span>
                <div className="min-w-[220px] flex-1">
                  <p className="text-[15.5px] font-semibold">
                    {b.name} {b.chief && <span className="ml-1 rounded-full bg-ginger-fill/20 px-2 py-0.5 text-[11px] font-semibold text-ginger">lead</span>}
                  </p>
                  <p className="text-[13px] text-soft">{b.title}</p>
                  <p className="mt-0.5 font-mono text-[11.5px] text-faint">
                    {l?.machine ?? b.machine ?? "this machine"} · {l?.awake ? [l.pane ? `${l.herdr ?? ""} ${l.pane}`.trim() : null, l.status].filter(Boolean).join(" · ") : `asleep${b.session ? ` · session ${b.session}` : ""}`}
                    {b.token ? ` · token ${b.token}` : ""}
                  </p>
                  {l?.awake && b.session && l.liveSession && b.session !== l.liveSession && (
                    <p className="mt-0.5 text-[11.5px] text-[#c4600e]" title="The charter names one herdr session, the bot runs in another. Fix the charter or move the bot.">
                      charter says session {b.session} · live in {l.liveSession}
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button type="button" onClick={() => chat(b.cwd, l?.session ?? null, l?.peer)} className="flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-[13px] text-soft hover:text-ink" title="Talk to it now, one turn at a time (works asleep too)">
                    <MessagesSquare size={14} /> Chat
                  </button>
                  {l?.awake && l.session && l.pane && (
                    <button type="button" onClick={() => (l.peer ? window.open(`${l.peer}/#/s/${l.session}?view=terminal`, "_blank", "noopener") : (location.hash = `#/s/${l.session}?view=terminal`))} className="flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-[13px] text-soft hover:text-ink" title={`Watch its herdr pane ${l.pane} live here (the same pane, nothing restarts)`}>
                      <SquareTerminal size={14} /> Watch
                    </button>
                  )}
                  {(l?.awake ? (
                      <button type="button" disabled={!!busy} onClick={() => void act(b.id, `bots/${b.id}/sleep`)} className="flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-[13px] text-soft hover:text-ink disabled:opacity-50" title="Close its herdr pane (transcript kept, wake card written)">
                        <Moon size={14} /> {busy === b.id ? "…" : "Close"}
                      </button>
                    ) : (
                      <button type="button" disabled={!!busy} onClick={() => void act(b.id, `bots/${b.id}/wake`)} className="flex items-center gap-1.5 rounded-lg bg-ginger-fill px-3 py-1.5 text-[13px] font-semibold text-ginger-ink disabled:opacity-50" title="Open it in its herdr session and keep it running">
                        <SquareTerminal size={14} /> {busy === b.id ? "…" : "Open in herdr"}
                      </button>
                    ))}
                  {l?.local === false && <span className="text-[11.5px] text-faint" title="Open / Close go to the purrbot on that machine (PURRBOT_PEERS)">via {l.machine}</span>}
                </div>
              </div>
            );
          })}
        </div>
        {ws.source.type === "charter" && <AddMember wsId={wsId} onDone={setNote} />}
        <AuditList />
        <p className="mt-4 text-[12.5px] text-faint">
          Chat works whether a member is awake or asleep. Open keeps it running in herdr for long work; Close puts it back to sleep, so nothing sits in RAM. Worktrees are yours: this page works per session only.
        </p>
      </div>
    </div>
  );
}

// the audit log (Nat 2026-11-29: "we should have audit log all actions"): who did what, newest first
type AuditRow = { at: string; who: string; from?: string | null; action: string; status?: number; ms?: number; machine?: string };
function AuditList() {
  const [rows, setRows] = useState<AuditRow[]>([]);
  useEffect(() => {
    const load = () => fetch("/api/audit?limit=30").then((r) => (r.ok ? r.json() : [])).then(setRows).catch(() => {});
    load();
    const t = setInterval(load, 10000);
    return () => clearInterval(t);
  }, []);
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

// Charter build (Nat 2026-11-29: "ตอนสร้าง bot ใหม่มันก็ต้องไปอัปเดตใน Charter File ด้วย ... จะได้ migrate ไปมาหรือ commit ได้").
// The new member is committed to the charter on a branch of its own (nothing pushed); push / PR it to make it everyone's.
function AddMember({ wsId, onDone }: { wsId: string; onDone: (s: string) => void }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ name: "", role: "", body: "", machine: "", token: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const submit = async () => {
    setBusy(true);
    setErr(null);
    try {
      const body = Object.fromEntries(Object.entries(f).filter(([, v]) => v.trim()).map(([k, v]) => [k, v.trim()]));
      const r = await fetch(`/api/workspaces/${wsId}/charter/members`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const d = (await r.json()) as { error?: string; branch?: string; commit?: string; worktree?: string; inWorkspace?: boolean };
      if (d.error) return setErr(d.error);
      onDone(`${f.name} added to the charter: commit ${d.commit?.slice(0, 7)} on branch ${d.branch} (not pushed)${d.inWorkspace ? " · in this team now" : ""}`);
      setF({ name: "", role: "", body: "", machine: "", token: "" });
      setOpen(false);
    } finally {
      setBusy(false);
    }
  };
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className="mt-4 flex items-center gap-2 rounded-full border border-line px-4 py-2 text-[14px] font-semibold text-soft hover:text-ink">
        <UserPlus size={15} /> Add a member to the charter
      </button>
    );
  const field = (k: keyof typeof f, label: string, ph: string) => (
    <label className="flex flex-col gap-1 text-[12.5px] text-soft">
      {label}
      <input value={f[k]} onChange={set(k)} placeholder={ph} className="rounded-lg border border-line bg-bg px-3 py-2 font-mono text-[13px] text-ink" />
    </label>
  );
  return (
    <div className="mt-4 rounded-2xl border border-line p-5">
      <p className="text-[15px] font-semibold">Add a member to the charter</p>
      <p className="mt-1 text-[12.5px] text-faint">Written as a git commit on a new branch of the charter repo. Nothing is pushed: push it or open a PR to share it.</p>
      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        {field("name", "Name", "mali-oracle")}
        {field("role", "Role", "barista, answers the shop chat")}
        {field("body", "Folder (body)", "/opt/Code/github.com/org/mali-oracle")}
        {field("machine", "Machine", "m5")}
        {field("token", "Claude token name", "t2")}
      </div>
      {err && <p className="mt-3 text-[13px] text-[#c4600e]">{err}</p>}
      <div className="mt-4 flex gap-2">
        <button type="button" disabled={busy || !f.name.trim()} onClick={() => void submit()} className="flex items-center gap-2 rounded-full bg-ginger-fill px-4 py-2 text-[14px] font-semibold text-ginger-ink disabled:opacity-50">
          <GitCommitHorizontal size={15} /> {busy ? "Committing…" : "Commit to charter"}
        </button>
        <button type="button" onClick={() => setOpen(false)} className="rounded-full border border-line px-4 py-2 text-[14px] text-soft hover:text-ink">
          Cancel
        </button>
      </div>
    </div>
  );
}
