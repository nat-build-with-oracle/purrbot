// herdr sessions (Nat 2026-12-01: "herdr เป็น Session ไป เราก็ต้องรู้ว่าเรา herdr session ไหน มี session อะไรบ้าง").
// One page that answers two questions without a terminal:
//   1. where are my bots: each bot of the current workspace, the herdr session / workspace / pane it is awake in
//   2. what is in herdr: every session on this machine (running or stopped) and on the remote machines, with the
//      workspaces and agents inside each; a local one opens in WezTerm with one click
import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronRight, Copy, ExternalLink, Monitor, RefreshCw } from "lucide-react";
import { showHerdr, type WsBot } from "./api";
import { BotAvatar } from "./identity";
import { useWorkspace } from "./workspace";
import { copyText, shortPath } from "./util";
import { go } from "./lib";
import { LOOK } from "./look";

type Agent = { pane: string; kind: string; status: string; title: string; cwd: string; sessionId: string | null };
type Space = { id: string; label: string; status: string; focused: boolean; panes: number; branch: string | null; agents: Agent[] };
type Sess = { name: string; machine: string; via: string | null; host: string | null; running: boolean; error: string | null; workspaces: Space[] };
type MapData = { machine: string; sessions: Sess[]; cachedAt: number; stale: boolean };

const dot = (s: string) => (s === "working" ? "bg-amber-500" : s === "blocked" ? "bg-red-500" : s === "idle" || s === "done" ? "bg-emerald-500" : "bg-zinc-400");
const agentsOf = (s: Sess) => s.workspaces.reduce((n, w) => n + w.agents.length, 0);
const cmdOf = (s: Sess) => (s.via ? `herdr --machine ${s.via}` : `herdr --session ${s.name}`);

export function HerdrPage() {
  const { ws } = useWorkspace();
  const [data, setData] = useState<MapData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [note, setNote] = useState<Record<string, string>>({});
  const [showStopped, setShowStopped] = useState(false);

  const load = useCallback(async (fresh: boolean) => {
    setLoading(true);
    try {
      const r = await fetch(`/api/herdr/map${fresh ? "?fresh=1" : ""}`);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const d = (await r.json()) as MapData;
      setData(d);
      setError(null);
      // a cached answer came first: read again for the live one
      if (d.stale && !fresh) return load(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load(false);
    const t = setInterval(() => void load(true), 15000);
    return () => clearInterval(t);
  }, [load]);

  const say = (k: string, v: string) => {
    setNote((n) => ({ ...n, [k]: v }));
    setTimeout(() => setNote((n) => ({ ...n, [k]: "" })), 3000);
  };
  const openIn = async (key: string, hs: string, workspace?: string, pane?: string) => {
    say(key, "opening…");
    try {
      const r = await showHerdr(hs, workspace, pane);
      say(key, r.how === "raised" ? "window raised" : r.how === "opened" ? "window opened" : "could not open WezTerm");
    } catch {
      say(key, "could not open WezTerm");
    }
  };

  // where each bot of this workspace is awake: an agent whose folder is the bot's folder
  const where = useMemo(() => {
    const out: { bot: WsBot; at: { s: Sess; w: Space; a: Agent }[] }[] = [];
    for (const bot of ws?.bots ?? []) {
      const at: { s: Sess; w: Space; a: Agent }[] = [];
      for (const s of data?.sessions ?? []) for (const w of s.workspaces) for (const a of w.agents) if (a.cwd && (a.cwd === bot.cwd || a.cwd.startsWith(bot.cwd + "/"))) at.push({ s, w, a });
      out.push({ bot, at });
    }
    return out;
  }, [ws, data]);
  const botOf = (a: Agent) => (ws?.bots ?? []).find((b) => a.cwd === b.cwd || a.cwd.startsWith(b.cwd + "/"));

  const sessions = data?.sessions ?? [];
  const live = sessions.filter((s) => s.running);
  const stopped = sessions.filter((s) => !s.running && !s.via);
  const down = sessions.filter((s) => !s.running && s.via);
  const machines = [...new Set(live.map((s) => s.machine))].sort((a, b) => (a === data?.machine ? -1 : b === data?.machine ? 1 : a.localeCompare(b)));

  return (
    <div className="mx-auto w-full max-w-[1100px] flex-1 overflow-y-auto px-6 py-6">
      <div className="mb-5 flex items-center gap-3">
        <div className="min-w-0 flex-1">
          {/* c, Claude look: this is the Live board, with the count as its heading (Paper design c · 10) */}
          {LOOK === "claude" ? (
            <h2 className="page-title mt-4 text-[30px] leading-[1.15]">{data ? `${live.length} live` : "Live board"}</h2>
          ) : (
            <h2 className="text-[18px] font-semibold">herdr sessions</h2>
          )}
          <p className="text-[13px] text-soft">
            {data ? `${live.length} running · ${stopped.length} stopped · ${[...new Set(sessions.map((s) => s.machine))].length} machines · read ${Math.max(0, Math.round((Date.now() - data.cachedAt) / 1000))} s ago` : "reading herdr…"}
          </p>
        </div>
        <button type="button" onClick={() => void load(true)} className="flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-[13px] hover:bg-raise" disabled={loading}>
          <RefreshCw size={14} className={loading ? "animate-spin" : ""} /> Refresh
        </button>
      </div>
      {error && <p className="mb-4 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-[13px] text-red-700 dark:bg-red-950/30">Could not read herdr: {error}</p>}

      {ws && where.length > 0 && (
        <section className="mb-7">
          <h3 className="mb-2 text-[13px] font-semibold tracking-wide text-faint uppercase">Where {ws.name}'s bots are</h3>
          <div className="grid gap-2 sm:grid-cols-2">
            {where.map(({ bot, at }) => (
              <div key={bot.id} className="flex items-center gap-3 rounded-xl border border-line px-3 py-2.5">
                <BotAvatar of={bot.cwd} size={30} />
                <div className="min-w-0 flex-1">
                  <button type="button" className="truncate text-[14px] font-medium hover:underline" onClick={() => go(`/wbot/${bot.id}`)}>
                    {bot.name}
                  </button>
                  {at.length ? (
                    at.map(({ s, w, a }) => (
                      <div key={`${s.via ?? s.name}:${a.pane}`} className="flex items-center gap-1.5 text-[12.5px] text-soft">
                        <span className={`size-2 rounded-full ${dot(a.status)}`} />
                        <span className="truncate">
                          {s.via ? `${s.machine} · ` : ""}
                          <b className="font-medium text-ink">{s.name}</b> · {w.label} · {a.pane} · {a.status}
                        </span>
                      </div>
                    ))
                  ) : (
                    <div className="text-[12.5px] text-faint">asleep: not in any herdr pane</div>
                  )}
                </div>
                {at.find((x) => !x.s.via) && (
                  <button
                    type="button"
                    title="Open this pane in WezTerm"
                    className="flex shrink-0 items-center gap-1 rounded-lg border border-line px-2 py-1 text-[12px] hover:bg-raise"
                    onClick={() => {
                      const x = at.find((y) => !y.s.via)!;
                      void openIn(`bot:${bot.id}`, x.s.name, x.w.id, x.a.pane);
                    }}
                  >
                    <ExternalLink size={12} /> {note[`bot:${bot.id}`] || "open"}
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {machines.map((m) => (
        <section key={m} className="mb-7">
          <h3 className="mb-2 flex items-center gap-1.5 text-[13px] font-semibold tracking-wide text-faint uppercase">
            <Monitor size={14} /> {m}
            {m === data?.machine && <span className="font-normal normal-case">(this machine)</span>}
          </h3>
          <div className="space-y-2">
            {live
              .filter((s) => s.machine === m)
              .map((s) => {
                const key = s.via ?? s.name;
                const isOpen = open[key] ?? false;
                return (
                  <div key={key} className="rounded-xl border border-line">
                    <div className="flex items-center gap-2 px-3 py-2.5">
                      <button type="button" className="flex min-w-0 flex-1 items-center gap-2 text-left" onClick={() => setOpen((o) => ({ ...o, [key]: !isOpen }))}>
                        <ChevronRight size={15} className={`shrink-0 text-faint transition-transform ${isOpen ? "rotate-90" : ""}`} />
                        <span className="size-2 shrink-0 rounded-full bg-emerald-500" />
                        <span className="truncate text-[14.5px] font-semibold">{s.name}</span>
                        <span className="shrink-0 text-[12.5px] text-soft">
                          {s.workspaces.length} workspaces · {agentsOf(s)} agents
                          {s.workspaces.some((w) => w.agents.some((a) => a.status === "working")) && <span className="text-amber-600"> · working</span>}
                        </span>
                      </button>
                      <button type="button" title="Copy command" className="rounded p-1 text-faint hover:bg-raise hover:text-ink" onClick={() => (void copyText(cmdOf(s)), say(key, "copied"))}>
                        <Copy size={13} />
                      </button>
                      {s.via ? (
                        <code className="hidden text-[12px] text-faint sm:block">{cmdOf(s)}</code>
                      ) : (
                        <button type="button" className="flex items-center gap-1 rounded-lg border border-line px-2 py-1 font-mono text-[12px] hover:bg-raise" onClick={() => void openIn(key, s.name)}>
                          <ExternalLink size={12} /> {note[key] || cmdOf(s)}
                        </button>
                      )}
                    </div>
                    {isOpen && (
                      <div className="border-t border-line px-3 py-2">
                        {s.workspaces.length === 0 && <p className="py-1 text-[13px] text-faint">no workspaces</p>}
                        {s.workspaces.map((w) => (
                          <div key={w.id} className="py-1.5">
                            <div className="flex items-center gap-2 text-[13.5px]">
                              <span className="font-medium">{w.label}</span>
                              <span className="text-[12px] text-faint">
                                {w.id}
                                {w.branch ? ` · ${w.branch}` : ""}
                                {w.focused ? " · focused" : ""}
                              </span>
                              {!s.via && (
                                <button type="button" className="ml-auto text-[12px] text-soft hover:text-ink hover:underline" onClick={() => void openIn(`${key}:${w.id}`, s.name, w.id)}>
                                  {note[`${key}:${w.id}`] || "open"}
                                </button>
                              )}
                            </div>
                            {w.agents.map((a) => {
                              const b = botOf(a);
                              return (
                                <div key={a.pane} className="ml-3 flex items-center gap-2 py-0.5 text-[12.5px] text-soft">
                                  <span className={`size-2 shrink-0 rounded-full ${dot(a.status)}`} />
                                  <span className="w-12 shrink-0 font-mono text-faint">{a.pane}</span>
                                  {b ? (
                                    <button type="button" className="flex min-w-0 items-center gap-1.5 hover:underline" onClick={() => go(`/wbot/${b.id}`)}>
                                      <BotAvatar of={b.cwd} size={16} />
                                      <span className="truncate font-medium text-ink">{b.name}</span>
                                    </button>
                                  ) : (
                                    <span className="truncate text-ink">{a.title || a.kind}</span>
                                  )}
                                  <span className="truncate text-faint">
                                    {a.kind} · {a.status} · {shortPath(a.cwd)}
                                  </span>
                                  {!s.via && (
                                    <button type="button" className="ml-auto shrink-0 text-[12px] hover:text-ink hover:underline" onClick={() => void openIn(`${key}:${a.pane}`, s.name, w.id, a.pane)}>
                                      {note[`${key}:${a.pane}`] || "open"}
                                    </button>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
          </div>
        </section>
      ))}

      {(stopped.length > 0 || down.length > 0) && (
        <section className="mb-6">
          <button type="button" className="mb-2 flex items-center gap-1 text-[13px] font-semibold tracking-wide text-faint uppercase" onClick={() => setShowStopped(!showStopped)}>
            <ChevronRight size={14} className={`transition-transform ${showStopped ? "rotate-90" : ""}`} /> Stopped or not answering ({stopped.length + down.length})
          </button>
          {showStopped && (
            <div className="flex flex-wrap gap-1.5">
              {stopped.map((s) => (
                <span key={s.name} className="rounded-full border border-line px-2.5 py-0.5 text-[12.5px] text-soft">
                  {s.name}
                </span>
              ))}
              {down.map((s) => (
                <span key={s.via!} className="rounded-full border border-dashed border-line px-2.5 py-0.5 text-[12.5px] text-faint" title={s.host ?? ""}>
                  {s.machine}:{s.name} · {s.error}
                </span>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
