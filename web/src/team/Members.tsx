// Adding a member to the charter (Classic and newer-look forms), Classic's member card, and the agents in the
// team's herdr session that are not members yet.
import { useEffect, useState } from "react";
import { useLive } from "../lib/data";
import type { BusEventType } from "../lib/bus";
import { Crown, GitCommitHorizontal, MessagesSquare, Moon, Power, SquareTerminal, UserPlus } from "lucide-react";
import { BotAvatar, useTint } from "../components/identity";
import { WhereLine } from "../components/ui";
import { GithubLink } from "../components/github";
import { type WsBot } from "../lib/api";
import { LOOK } from "../lib/look";
import { type Live, type Prefill, SleepChip } from "./shared";
import { t } from "../lib/i18n";

// Charter build (Nat 2026-11-29: "ตอนสร้าง bot ใหม่มันก็ต้องไปอัปเดตใน Charter File ด้วย ... จะได้ migrate ไปมาหรือ commit ได้").
// The new member is committed to the charter on a branch of its own (nothing pushed); push / PR it to make it everyone's.

export function useMemberForm(wsId: string, prefill: Prefill | null | undefined, onDone: (s: string) => void) {
  const [f, setF] = useState({ name: prefill?.name ?? "", role: "", body: prefill?.body ?? "", machine: prefill?.machine ?? "", token: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  // true when the member is committed
  const submit = async () => {
    setBusy(true);
    setErr(null);
    try {
      const body = Object.fromEntries(Object.entries(f).filter(([, v]) => v.trim()).map(([k, v]) => [k, v.trim()]));
      const r = await fetch(`/api/workspaces/${wsId}/charter/members`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const d = (await r.json()) as { error?: string; branch?: string; commit?: string; worktree?: string; inWorkspace?: boolean };
      if (d.error) {
        setErr(d.error);
        return false;
      }
      onDone(
        t("@name added to the charter: commit @commit on branch @branch (not pushed)", {
          "@name": f.name,
          "@commit": d.commit?.slice(0, 7) ?? "",
          "@branch": d.branch ?? "",
        }) + (d.inWorkspace ? ` · ${t("in this team now")}` : ""),
      );
      setF({ name: "", role: "", body: "", machine: "", token: "" });
      return true;
    } finally {
      setBusy(false);
    }
  };
  return { f, set, busy, err, submit };
}

export function AddMember({ wsId, onDone, prefill }: { wsId: string; onDone: (s: string) => void; prefill?: Prefill | null }) {
  const [open, setOpen] = useState(Boolean(prefill));
  const { f, set, busy, err, submit } = useMemberForm(wsId, prefill, onDone);
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className="mt-4 flex items-center gap-2 rounded-full border border-line px-4 py-2 text-[14px] font-semibold text-soft hover:text-ink">
        <UserPlus size={15} /> {t("Add a member to the charter")}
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
      <p className="text-[15px] font-semibold">{t("Add a member to the charter")}</p>
      <p className="mt-1 text-[12.5px] text-faint">{t("Written as a git commit on a new branch of the charter repo. Nothing is pushed: push it or open a PR to share it.")}</p>
      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        {field("name", t("Name"), "demo-shop-oracle")}
        {field("role", t("Role"), t("answers the shop chat"))}
        {field("body", t("Folder (body)"), "~/Code/github.com/org/demo-shop-oracle")}
        {field("machine", t("Machine"), "m5")}
        {field("token", t("Claude token name"), "t2")}
      </div>
      {err && <p className="mt-3 text-[13px] text-[#c4600e]">{err}</p>}
      <div className="mt-4 flex gap-2">
        <button type="button" disabled={busy || !f.name.trim()} onClick={() => void submit().then((ok) => ok && setOpen(false))} className="flex items-center gap-2 rounded-full bg-ginger-fill px-4 py-2 text-[14px] font-semibold text-ginger-ink disabled:opacity-50">
          <GitCommitHorizontal size={15} /> {busy ? t("Committing…") : t("Commit to charter")}
        </button>
        <button type="button" onClick={() => setOpen(false)} className="rounded-full border border-line px-4 py-2 text-[14px] text-soft hover:text-ink">
          {t("Cancel")}
        </button>
      </div>
    </div>
  );
}

// Add a member in the newer looks: the same commit as Classic's form, in the look's fields and buttons. The Claude
// look shows it as a card under the grid, Purple inside the Charter panel.
export function MemberForm({ wsId, prefill, onDone, onCancel }: { wsId: string; prefill: Prefill | null; onDone: (s: string) => void; onCancel: () => void }) {
  const P = LOOK === "purple";
  const { f, set, busy, err, submit } = useMemberForm(wsId, prefill, onDone);
  const input = P
    ? "rounded-xl border border-[#dcddeb] bg-field px-3 py-2 font-mono text-[13px] text-ink outline-none focus:border-ginger dark:border-line"
    : "h-9 rounded-[9px] border border-select bg-field px-3 font-mono text-[13px] text-ink outline-none focus:border-faint";
  const field = (k: keyof typeof f, label: string, ph: string) => (
    <label className={`flex flex-col gap-1 text-[12.5px] leading-4 ${P ? "font-medium text-soft" : "text-mute"}`}>
      {label}
      <input value={f[k]} onChange={set(k)} placeholder={ph} className={input} />
    </label>
  );
  return (
    <div className={P ? "" : "rounded-[14px] border border-line bg-card p-5"}>
      <p className={`text-[15px] leading-5 ${P ? "font-semibold" : "font-medium"}`}>{t("Add a member to the charter")}</p>
      <p className="mt-1 text-[12.5px] leading-[18px] text-faint">{t("Written as a git commit on a new branch of the charter repo. Nothing is pushed: push it or open a PR to share it.")}</p>
      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        {field("name", t("Name"), "demo-shop-oracle")}
        {field("role", t("Role"), t("answers the shop chat"))}
        {field("body", t("Folder (body)"), "~/Code/github.com/org/demo-shop-oracle")}
        {field("machine", t("Machine"), "m5")}
        {field("token", t("Claude token name"), "t2")}
      </div>
      {err && <p className="mt-3 text-[13px] text-danger">{err}</p>}
      <div className="mt-4 flex gap-2">
        <button
          type="button"
          disabled={busy || !f.name.trim()}
          onClick={() => void submit()}
          className={
            P
              ? "flex items-center gap-2 rounded-[22px] bg-[#d7f36a] px-4 py-2 text-[13px] leading-4 font-bold text-[#263409] hover:bg-[#cbe955] disabled:opacity-50"
              : "flex h-9 items-center sp-gap-7 rounded-[9px] bg-ginger-fill px-3.5 text-[14px] leading-[18px] font-medium text-ginger-ink hover:bg-ginger-hover disabled:opacity-50"
          }
        >
          <GitCommitHorizontal size={15} /> {busy ? t("Committing…") : t("Commit to charter")}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className={
            P
              ? "rounded-[22px] border border-[#dcddeb] bg-card px-4 py-2 text-[13px] leading-4 font-bold hover:bg-select dark:border-line"
              : "flex h-9 items-center rounded-[9px] border border-select sp-px-13 text-[14px] leading-[18px] hover:bg-raise"
          }
        >
          {t("Cancel")}
        </button>
      </div>
    </div>
  );
}

// One member as a card, the same look as the Bots page (Nat 2026-11-29: "UI อันนี้มันดีนะ แต่ของเราทำไมไม่ดี"):
// a band in the avatar's color with the avatar big on it and its state, who it is, then the three actions.
export function MemberCard({ b, l, busy, act, chat }: {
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
            <Crown size={11} /> {t("Lead")}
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
          title={awake && !l?.session && l?.pane ? t("Click: answer Claude Code's 'trust this folder?' with Yes") : undefined}
          className={`absolute top-3 right-3 flex items-center gap-1.5 rounded-full bg-bg/85 px-2 py-0.5 text-[11.5px] font-medium text-soft ${awake && !l?.session && l?.pane ? "cursor-pointer ring-1 ring-[#d98a1c] hover:bg-bg" : ""}`}
        >
          <span className={`size-2 rounded-full ${awake ? (l?.status === "working" ? "animate-pulse bg-[#3f9a5a]" : l?.status === "needs you" || l?.status === "blocked" ? "bg-[#d98a1c]" : "bg-[#3f9a5a]") : "bg-[#9a948a]"}`} />
          {awake ? (l?.status === "working" ? t("working") : l?.status === "needs you" || l?.status === "blocked" ? t("needs you") : t("awake")) : t("asleep")}
        </span>
      </a>
      <div className="flex flex-1 flex-col gap-1.5 p-5">
        <p className="truncate text-[17px] leading-tight font-semibold">{b.name}</p>
        <p className="truncate text-[13px] text-faint">{b.title}</p>
        <GithubLink path={b.cwd} showMissing className="font-mono text-[11.5px]" />
        <p className="mt-1 truncate font-mono text-[11.5px] text-faint" title={t("machine · herdr session · Claude token")}>
          {l?.machine ?? b.machine ?? t("this machine")}
          {awake && l?.pane ? ` · ${`${l.herdr ?? ""} ${l.pane}`.trim()}` : b.session ? ` · ${t("session")} ${b.session}` : ""}
          {b.token ? ` · ${b.token}` : ""}
        </p>
        {(b.sleep || l?.sleep) && (
          <p className="mt-0.5"><SleepChip sleep={l?.sleep ?? b.sleep} keep={l?.keep} /></p>
        )}
        {l?.local && <WhereLine w={l} />}
        {awake && !l?.session && l?.pane && (
          <p className="flex flex-wrap items-center gap-2 text-[11.5px] text-[#b86e0a]" title={t("claude started but has no session yet: it is waiting at a first-run prompt (trust this folder?)")}>
            {t("waiting at a prompt in herdr pane @pane", { "@pane": l.pane })}
            <button type="button" disabled={!!busy} onClick={() => void act(b.id, `bots/${b.id}/trust`)} className="rounded-md border border-[#b86e0a]/40 px-2 py-0.5 font-semibold hover:bg-[#b86e0a]/10 disabled:opacity-50" title={t("Answer Claude Code's 'trust this folder?' with Yes (only if that is the question on screen)")}>
              {t("Trust folder")}
            </button>
          </p>
        )}
        {drift && (
          <p className="text-[11.5px] text-[#c4600e]" title={t("The charter names one herdr session, the bot runs in another. Fix the charter or move the bot.")}>
            {t("charter says @session, live in @live", { "@session": b.session ?? "", "@live": l?.liveSession ?? "" })}
          </p>
        )}
        <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-3">
          <button type="button" onClick={() => void chat(b.cwd, l?.session ?? null, l?.peer)} className="flex items-center gap-1.5 rounded-lg border border-line px-2.5 py-1.5 text-[12.5px] text-soft hover:text-ink" title={t("Talk to it now, one turn at a time (works asleep too)")}>
            <MessagesSquare size={13} /> {t("Chat")}
          </button>
          {awake && l?.session && l.pane && (
            <button type="button" onClick={() => (l.peer ? window.open(`${l.peer}/#/s/${l.session}?view=terminal`, "_blank", "noopener") : (location.hash = `#/s/${l.session}?view=terminal`))} className="flex items-center gap-1.5 rounded-lg border border-line px-2.5 py-1.5 text-[12.5px] text-soft hover:text-ink" title={t("Watch its herdr pane @pane live here (the same pane, nothing restarts)", { "@pane": l?.pane ?? "" })}>
              <SquareTerminal size={13} /> {t("Watch")}
            </button>
          )}
          {awake ? (
            <button type="button" disabled={!!busy} onClick={() => void act(b.id, `bots/${b.id}/sleep`)} className="flex items-center gap-1.5 rounded-lg border border-line px-2.5 py-1.5 text-[12.5px] text-soft hover:text-ink disabled:opacity-50" title={t("Close its herdr pane (transcript kept, wake card written)")}>
              <Moon size={13} /> {busy === b.id ? "…" : t("Close")}
            </button>
          ) : (
            <button type="button" disabled={!!busy} onClick={() => void act(b.id, `bots/${b.id}/wake`)} className="flex items-center gap-1.5 rounded-lg bg-ginger-fill px-2.5 py-1.5 text-[12.5px] font-semibold text-ginger-ink disabled:opacity-50" title={t("Open it in its herdr session and keep it running")}>
              <Power size={13} /> {busy === b.id ? "…" : t("Open")}
            </button>
          )}
          {l?.local === false && <span className="text-[11px] text-faint" title={t("Open / Close go to the purrbot on that machine")}>{t("via")} {l.machine}</span>}
        </div>
      </div>
    </div>
  );
}

// The charter's herdr session on every machine (white laris-co, m5 laris-co ...) can hold agents that are not members:
// the team repo itself, a worktree, a bot started by hand (Nat 2026-11-29: "แอด White laris-co เข้ามาในอันนี้ได้ไหม ...
// มันน่าจะจอยกันได้"). They are shown here, so the session and the charter join up: add one to the charter, or leave it.
export type MAgent = { pane: string; cwd: string; status?: string | null; session?: string | null };
export type Machine = import("../../../server/models/plugins").PluginMachine;
const EVENTS: BusEventType[] = ["agents.changed"];
export function AlsoHere({ session, memberDirs, onAdd }: { session: string | null; memberDirs: string[]; onAdd: (p: Prefill) => void }) {
  const [rows, setRows] = useState<{ machine: string; a: MAgent }[]>([]);
  // other machines' panes: no bus reaches them, so this one keeps a slow look (60 s) plus this machine's agents.changed
  useLive(
    EVENTS,
    () =>
      void       fetch("/api/machines")
        .then((r) => (r.ok ? r.json() : []))
        .then((ms: Machine[]) => {
          const seen = new Set<string>();
          const out: { machine: string; a: MAgent }[] = [];
          for (const m of ms) {
            const label = m.label;
            // "white-laris-co" is white's laris-co session; "white__m5-laris-co" is m5's seen through white: skip relays
            if (label.includes("__") || !label.endsWith(`-${session}`)) continue;
            const machine = label.slice(0, -((session ?? "").length + 1));
            for (const a of m.agents ?? []) {
              const k = `${machine}:${a.pane}`;
              if (seen.has(k) || memberDirs.some((d) => a.cwd === d || a.cwd.startsWith(`${d}/`))) continue;
              seen.add(k);
              out.push({ machine, a });
            }
          }
          setRows(out);
        })
        .catch(() => {}),
    { enabled: Boolean(session), key: `${session}|${memberDirs.join("|")}` },
  );
  if (!session || !rows.length) return null;
  return (
    <div className="mt-8">
      <p className="text-[13px] font-semibold text-soft">{t("Also running in herdr session @session, not in the charter", { "@session": session })}</p>
      <p className="mt-0.5 text-[12px] text-faint">{t("The team repo, worktrees, bots started by hand. Add one to the charter to make it a member, or leave it as it is.")}</p>
      <div className="mt-3 overflow-hidden rounded-xl border border-line">
        {rows.map(({ machine, a }, i) => {
          const name = a.cwd.split("/").filter(Boolean).pop() ?? a.cwd;
          const worktree = /\/wt\/|worktree/.test(a.cwd);
          return (
            <div key={`${machine}:${a.pane}`} className={`flex items-center gap-3 px-4 row-y-10 ${i ? "border-t border-line" : ""}`}>
              <BotAvatar of={a.cwd} size={26} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[14px] font-medium">{name}{worktree && <span className="ml-2 text-[11.5px] font-normal text-faint">{t("worktree")}</span>}</p>
                <p className="truncate font-mono text-[11.5px] text-faint">{machine} · {a.pane} · {a.status ?? "?"} · {a.cwd}</p>
              </div>
              {!worktree && (
                <button type="button" onClick={() => onAdd({ name: name.toLowerCase().replace(/[^a-z0-9-]/g, "-"), body: a.cwd, machine })} className="flex shrink-0 items-center gap-1.5 rounded-lg border border-line px-2.5 py-1.5 text-[12.5px] text-soft hover:text-ink">
                  <UserPlus size={13} /> {t("Add to charter")}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
