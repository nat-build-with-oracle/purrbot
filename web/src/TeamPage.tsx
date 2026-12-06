// The team, from its charter (Nat 2026-11-29: "เริ่มจาก Team Charter ... Session บอก Team Member ... เปิดปิดได้ในเว็บ").
// Simple on purpose: one row per member with what it is (role, folder, machine, herdr session, token name) and what it is
// doing now (awake in a herdr pane, or asleep). Three actions, all at session level (worktrees are the user's):
//   Chat   one turn at a time through purrbot; works asleep or awake, nothing is left running
//   Open   wake it in its herdr session (its sleep card when it has one, else claude --resume <newest>)
//   Close  put it to sleep (herdr-sleep: transcript kept, a wake card written)
import { useCallback, useEffect, useRef, useState } from "react";
import { FileArchive, FileCode, GitCommitHorizontal, MessagesSquare, Moon, Power, RefreshCw, SquareTerminal, UserPlus } from "lucide-react";
import { BotAvatar, useTint } from "./identity";
import { Crown } from "lucide-react";
import { WhereLine } from "./ui";
import { GithubLink } from "./github";
import { showHerdr, type WsBot } from "./api";
import { useWorkspace } from "./workspace";
import { shortPath } from "./util";
import { apiUrl } from "./host";

type Live = { git?: boolean; branch?: string | null; worktree?: string | null; ws?: string | null; bot: string; name: string; machine: string; local: boolean; awake: boolean; pane: string | null; status: string | null; session: string | null; herdr: string | null; peer?: string | null; liveSession?: string | null; did?: string };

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
    return <div className="grid flex-1 place-items-center p-10 text-center text-soft">Pick a team workspace first (Workspaces → Import → Team charter).</div>;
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
type Prefill = { name: string; body: string; machine: string };
function AddMember({ wsId, onDone, prefill }: { wsId: string; onDone: (s: string) => void; prefill?: Prefill | null }) {
  const [open, setOpen] = useState(Boolean(prefill));
  const [f, setF] = useState({ name: prefill?.name ?? "", role: "", body: prefill?.body ?? "", machine: prefill?.machine ?? "", token: "" });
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
        {field("name", "Name", "demo-shop-oracle")}
        {field("role", "Role", "answers the shop chat")}
        {field("body", "Folder (body)", "~/Code/github.com/org/demo-shop-oracle")}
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

// One member as a card, the same look as the Bots page (Nat 2026-11-29: "UI อันนี้มันดีนะ แต่ของเราทำไมไม่ดี"):
// a band in the avatar's color with the avatar big on it and its state, who it is, then the three actions.
function MemberCard({ b, l, busy, act, chat }: {
  b: WsBot;
  l: Live | undefined;
  busy: string | null;
  act: (what: string, path: string) => Promise<void>;
  chat: (cwd: string, session: string | null, peer?: string | null) => Promise<void>;
}) {
  const tint = useTint(b.cwd) ?? "var(--ginger-fill)";
  const awake = Boolean(l?.awake);
  const drift = awake && b.session && l?.liveSession && b.session !== l.liveSession;
  return (
    <div
      style={{ "--tint": tint } as React.CSSProperties}
      className={`flex flex-col overflow-hidden rounded-3xl border border-[color-mix(in_oklab,var(--tint)_28%,var(--line))] bg-bg ${awake ? "" : "[&_.member-face]:opacity-60 [&_.member-face]:grayscale-[0.5]"}`}
    >
      <a href={`#/wbot/${b.id}`} className="group relative grid h-[132px] place-items-center bg-[radial-gradient(120%_90%_at_50%_0%,color-mix(in_oklab,var(--tint)_38%,var(--bg)),color-mix(in_oklab,var(--tint)_16%,var(--bg)))]">
        <BotAvatar of={b.cwd} size={104} className="member-face drop-shadow-[0_10px_14px_color-mix(in_oklab,var(--tint)_45%,transparent)] transition duration-200 group-hover:scale-105" />
        {b.chief && (
          <span className="absolute top-3 left-3 flex items-center gap-1 rounded-full bg-bg/85 px-2 py-0.5 text-[11.5px] font-semibold text-ginger">
            <Crown size={11} /> Lead
          </span>
        )}
        <span
          onClick={(e) => {
            // "needs you" is a button: answer the trust question in one click
            if (awake && !l?.session && l?.pane) {
              e.preventDefault();
              e.stopPropagation();
              void act(b.id, `bots/${b.id}/trust`);
            }
          }}
          title={awake && !l?.session && l?.pane ? "Click: answer Claude Code's 'trust this folder?' with Yes" : undefined}
          className={`absolute top-3 right-3 flex items-center gap-1.5 rounded-full bg-bg/85 px-2 py-0.5 text-[11.5px] font-medium text-soft ${awake && !l?.session && l?.pane ? "cursor-pointer ring-1 ring-[#d98a1c] hover:bg-bg" : ""}`}
        >
          <span className={`size-2 rounded-full ${awake ? (l?.status === "working" ? "animate-pulse bg-[#3f9a5a]" : l?.status === "needs you" || l?.status === "blocked" ? "bg-[#d98a1c]" : "bg-[#3f9a5a]") : "bg-[#9a948a]"}`} />
          {awake ? (l?.status === "working" ? "working" : l?.status === "needs you" || l?.status === "blocked" ? "needs you" : "awake") : "asleep"}
        </span>
      </a>
      <div className="flex flex-1 flex-col gap-1.5 p-5">
        <p className="truncate text-[17px] leading-tight font-semibold">{b.name}</p>
        <p className="truncate text-[13px] text-faint">{b.title}</p>
        <GithubLink path={b.cwd} showMissing className="font-mono text-[11.5px]" />
        <p className="mt-1 truncate font-mono text-[11.5px] text-faint" title="machine · herdr session · Claude token">
          {l?.machine ?? b.machine ?? "this machine"}
          {awake && l?.pane ? ` · ${`${l.herdr ?? ""} ${l.pane}`.trim()}` : b.session ? ` · session ${b.session}` : ""}
          {b.token ? ` · ${b.token}` : ""}
        </p>
        {l?.local && <WhereLine w={l} />}
        {awake && !l?.session && l?.pane && (
          <p className="flex flex-wrap items-center gap-2 text-[11.5px] text-[#b86e0a]" title="claude started but has no session yet: it is waiting at a first-run prompt (trust this folder?)">
            waiting at a prompt in herdr pane {l.pane}
            <button type="button" disabled={!!busy} onClick={() => void act(b.id, `bots/${b.id}/trust`)} className="rounded-md border border-[#b86e0a]/40 px-2 py-0.5 font-semibold hover:bg-[#b86e0a]/10 disabled:opacity-50" title="Answer Claude Code's 'trust this folder?' with Yes (only if that is the question on screen)">
              Trust folder
            </button>
          </p>
        )}
        {drift && (
          <p className="text-[11.5px] text-[#c4600e]" title="The charter names one herdr session, the bot runs in another. Fix the charter or move the bot.">
            charter says {b.session}, live in {l?.liveSession}
          </p>
        )}
        <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-3">
          <button type="button" onClick={() => void chat(b.cwd, l?.session ?? null, l?.peer)} className="flex items-center gap-1.5 rounded-lg border border-line px-2.5 py-1.5 text-[12.5px] text-soft hover:text-ink" title="Talk to it now, one turn at a time (works asleep too)">
            <MessagesSquare size={13} /> Chat
          </button>
          {awake && l?.session && l.pane && (
            <button type="button" onClick={() => (l.peer ? window.open(`${l.peer}/#/s/${l.session}?view=terminal`, "_blank", "noopener") : (location.hash = `#/s/${l.session}?view=terminal`))} className="flex items-center gap-1.5 rounded-lg border border-line px-2.5 py-1.5 text-[12.5px] text-soft hover:text-ink" title={`Watch its herdr pane ${l.pane} live here (the same pane, nothing restarts)`}>
              <SquareTerminal size={13} /> Watch
            </button>
          )}
          {awake ? (
            <button type="button" disabled={!!busy} onClick={() => void act(b.id, `bots/${b.id}/sleep`)} className="flex items-center gap-1.5 rounded-lg border border-line px-2.5 py-1.5 text-[12.5px] text-soft hover:text-ink disabled:opacity-50" title="Close its herdr pane (transcript kept, wake card written)">
              <Moon size={13} /> {busy === b.id ? "…" : "Close"}
            </button>
          ) : (
            <button type="button" disabled={!!busy} onClick={() => void act(b.id, `bots/${b.id}/wake`)} className="flex items-center gap-1.5 rounded-lg bg-ginger-fill px-2.5 py-1.5 text-[12.5px] font-semibold text-ginger-ink disabled:opacity-50" title="Open it in its herdr session and keep it running">
              <Power size={13} /> {busy === b.id ? "…" : "Open"}
            </button>
          )}
          {l?.local === false && <span className="text-[11px] text-faint" title="Open / Close go to the purrbot on that machine">via {l.machine}</span>}
        </div>
      </div>
    </div>
  );
}

// The charter's herdr session on every machine (white laris-co, m5 laris-co ...) can hold agents that are not members:
// the team repo itself, a worktree, a bot started by hand (Nat 2026-11-29: "แอด White laris-co เข้ามาในอันนี้ได้ไหม ...
// มันน่าจะจอยกันได้"). They are shown here, so the session and the charter join up: add one to the charter, or leave it.
type MAgent = { pane: string; cwd: string; status?: string | null; session?: string | null };
type Machine = { name?: string; label?: string; agents?: MAgent[] };
function AlsoHere({ session, memberDirs, onAdd }: { session: string | null; memberDirs: string[]; onAdd: (p: Prefill) => void }) {
  const [rows, setRows] = useState<{ machine: string; a: MAgent }[]>([]);
  useEffect(() => {
    if (!session) return;
    const load = () =>
      fetch("/api/machines")
        .then((r) => (r.ok ? r.json() : []))
        .then((ms: Machine[]) => {
          const seen = new Set<string>();
          const out: { machine: string; a: MAgent }[] = [];
          for (const m of ms) {
            const label = m.name ?? m.label ?? "";
            // "white-laris-co" is white's laris-co session; "white__m5-laris-co" is m5's seen through white: skip relays
            if (label.includes("__") || !label.endsWith(`-${session}`)) continue;
            const machine = label.slice(0, -(session.length + 1));
            for (const a of m.agents ?? []) {
              const k = `${machine}:${a.pane}`;
              if (seen.has(k) || memberDirs.some((d) => a.cwd === d || a.cwd.startsWith(`${d}/`))) continue;
              seen.add(k);
              out.push({ machine, a });
            }
          }
          setRows(out);
        })
        .catch(() => {});
    load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, [session, memberDirs.join("|")]);
  if (!session || !rows.length) return null;
  return (
    <div className="mt-8">
      <p className="text-[13px] font-semibold text-soft">Also running in herdr session {session}, not in the charter</p>
      <p className="mt-0.5 text-[12px] text-faint">The team repo, worktrees, bots started by hand. Add one to the charter to make it a member, or leave it as it is.</p>
      <div className="mt-3 overflow-hidden rounded-xl border border-line">
        {rows.map(({ machine, a }, i) => {
          const name = a.cwd.split("/").filter(Boolean).pop() ?? a.cwd;
          const worktree = /\/wt\/|worktree/.test(a.cwd);
          return (
            <div key={`${machine}:${a.pane}`} className={`flex items-center gap-3 px-4 py-2.5 ${i ? "border-t border-line" : ""}`}>
              <BotAvatar of={a.cwd} size={26} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[14px] font-medium">{name}{worktree && <span className="ml-2 text-[11.5px] font-normal text-faint">worktree</span>}</p>
                <p className="truncate font-mono text-[11.5px] text-faint">{machine} · {a.pane} · {a.status ?? "?"} · {a.cwd}</p>
              </div>
              {!worktree && (
                <button type="button" onClick={() => onAdd({ name: name.toLowerCase().replace(/[^a-z0-9-]/g, "-"), body: a.cwd, machine })} className="flex shrink-0 items-center gap-1.5 rounded-lg border border-line px-2.5 py-1.5 text-[12.5px] text-soft hover:text-ink">
                  <UserPlus size={13} /> Add to charter
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// text, or (a team file that is not text, like an OpenBot import .zip) its kind, size and a download link
type CharterFile = { path: string; text?: string; kind?: string; size?: number; download?: string };
const bytes = (n = 0) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);

// The charter as it is (Nat 2026-11-29: "it should have team charter file display yaml?"): the team file and each
// member's config.yaml, read-only, straight from the charter repo with its HEAD commit. Edits go through git (or Add member).
export function CharterFiles({ wsId, defaultOpen = false, mark }: { wsId: string; defaultOpen?: boolean; mark?: string }) {
  const [d, setD] = useState<{ repo: string; head: string; files: CharterFile[] } | null>(null);
  const [open, setOpen] = useState(defaultOpen);
  const box = useRef<HTMLDivElement>(null);
  // the YAML button in the Team header opens it and scrolls here
  useEffect(() => {
    const on = () => {
      setOpen(true);
      setTimeout(() => box.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
    };
    addEventListener("purrbot-team-yaml", on);
    return () => removeEventListener("purrbot-team-yaml", on);
  }, []);
  const [sel, setSel] = useState(0);
  // on a bot page: the tab of that member's own file when it has one
  useEffect(() => {
    if (!d || !mark) return;
    const i = d.files.findIndex((f) => f.path.includes(mark));
    if (i >= 0) setSel(i);
  }, [d, mark]);
  useEffect(() => {
    if (!open) return;
    fetch(`/api/workspaces/${wsId}/charter`).then((r) => (r.ok ? r.json() : null)).then(setD).catch(() => {});
  }, [wsId, open]);
  return (
    <div className="mt-8 scroll-mt-6" ref={box}>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex items-center gap-2 rounded-full border border-line px-4 py-2 text-[14px] font-semibold text-soft hover:text-ink">
        <FileCode size={15} /> {open ? "Hide team file (YAML)" : "Show team file (YAML)"}
      </button>
      {open && d && (
        <div className="mt-2 overflow-hidden rounded-xl border border-line">
          <p className="border-b border-line bg-side px-3 py-1.5 font-mono text-[11.5px] text-faint">
            {d.repo} · {d.head}
          </p>
          <div className="flex flex-wrap gap-1 border-b border-line px-2 py-1.5">
            {d.files.map((f, i) => (
              <button key={f.path} type="button" onClick={() => setSel(i)} className={`rounded-md px-2 py-0.5 font-mono text-[11.5px] ${i === sel ? "bg-ink text-bg" : "text-soft hover:text-ink"}`}>
                {f.path}
              </button>
            ))}
          </div>
          {d.files[sel]?.download ? (
            <div className="flex flex-wrap items-center gap-3 px-4 py-4 text-[13px] text-soft">
              <FileArchive size={16} className="text-faint" />
              <span>
                {d.files[sel].kind} file · {bytes(d.files[sel].size)}
              </span>
              <a href={apiUrl(d.files[sel].download!)} download className="rounded-lg border border-line px-2.5 py-1 text-[12.5px] text-ink hover:bg-raise">
                Download
              </a>
              <span className="text-[12px] text-faint">Not text, so it is not shown here.</span>
            </div>
          ) : (
            <pre className="max-h-[420px] overflow-auto px-4 py-3 font-mono text-[12px] leading-[1.55] text-soft">{d.files[sel]?.text ?? ""}</pre>
          )}
        </div>
      )}
    </div>
  );
}

// The one line to open this team in herdr yourself (Nat 2026-11-29: "command herdr?"): `herdr --session <s>` here,
// `herdr --remote <ssh host> --session <s>` for members on another machine (host from herdr's saved machine list).
function HerdrCommands({ rows, live }: { rows: WsBot[]; live: Record<string, Live> }) {
  const [hosts, setHosts] = useState<Record<string, string>>({});
  const [copied, setCopied] = useState<string | null>(null);
  const [note, setNote] = useState<Record<string, string>>({});
  const say = (c: string, t: string) => (setNote((n) => ({ ...n, [c]: t })), setTimeout(() => setNote((n) => { const m = { ...n }; delete m[c]; return m; }), 3000));
  // "herdr --session X" -> X; a "--remote" command is not local
  const local = (c: string) => c.match(/^herdr --session (\S+)$/)?.[1];
  useEffect(() => {
    fetch("/api/machines")
      .then((r) => (r.ok ? r.json() : []))
      .then((ms: { label: string; host: string }[]) => {
        const h: Record<string, string> = {};
        for (const m of ms) if (m.host && m.host.includes("@")) h[m.host.split("@")[1].split(".")[0].toLowerCase()] = m.host;
        setHosts(h);
      })
      .catch(() => {});
  }, []);
  const cmds = new Set<string>();
  for (const b of rows) {
    const l = live[b.id];
    const session = (l?.local ? l?.herdr : l?.liveSession) || b.session;
    if (!session) continue;
    const machine = (l?.machine ?? b.machine ?? "").toLowerCase();
    const remote = l?.local === false ? hosts[machine.split(".")[0]] : null;
    cmds.add(remote ? `herdr --remote ${remote} --session ${session}` : `herdr --session ${session}`);
  }
  if (!cmds.size)
    return <p className="mt-3 text-[12.5px] text-faint">No herdr session in this team file: add <span className="font-mono">session: &lt;name&gt;</span> to it, then Open puts members there.</p>;
  return (
    <div className="mt-3 flex flex-wrap gap-2">
      {[...cmds].map((c) => (
        <span key={c} className="flex items-center overflow-hidden rounded-lg border border-line bg-side font-mono text-[12.5px] text-soft">
          {/* a local session opens in a WezTerm window with one click; a remote one (--remote) can only be copied */}
          {local(c) ? (
            <button
              type="button"
              onClick={() => void showHerdr(local(c)!).then((r) => say(c, r.how === "failed" ? "could not open WezTerm" : r.how === "opened" ? "window opened ✓" : "window raised ✓")).catch(() => say(c, "could not open WezTerm"))}
              title="Open this team's herdr session in a WezTerm window on this computer"
              className="px-3 py-1.5 hover:text-ink"
            >
              {note[c] ?? `↗ ${c}`}
            </button>
          ) : (
            <span className="px-3 py-1.5">$ {c}</span>
          )}
          <button
            type="button"
            onClick={() => void navigator.clipboard.writeText(c).then(() => (setCopied(c), setTimeout(() => setCopied(null), 1500)))}
            title="Copy the command to paste in a terminal yourself"
            className="border-l border-line px-2.5 py-1.5 hover:text-ink"
          >
            {copied === c ? "copied ✓" : "copy"}
          </button>
        </span>
      ))}
    </div>
  );
}
