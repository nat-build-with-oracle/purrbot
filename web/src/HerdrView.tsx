// The herdr tab: a guide to the gang's layout in herdr on this machine. Every running herdr session, its
// workspaces (this bot's first) and the agents in them with their state; the open session is marked. Each
// workspace has "Bring to front": WezTerm attached to that herdr session, the workspace focused.
import { AppWindow, Crosshair, Crown, RefreshCw } from "lucide-react";
import { setHashParam } from "./lib";
import { useCallback, useEffect, useRef, useState } from "react";

type Agent = { pane: string; kind: string; status: string; name: string | null; sessionId: string | null; current: boolean };
type Ws = { id: string; label: string; branch: string | null; worktree: boolean; cwd: string; panes: number; status: string; focused: boolean; bot: boolean; agents: Agent[] };
type Layout = { sessions: { name: string; workspaces: Ws[] }[] };

const tone = (s: string) =>
  s === "working" ? "text-[#2f8a4c]" : s === "blocked" ? "text-ginger" : s === "done" ? "text-[#3d7bd9]" : "text-faint";

export function HerdrView({ sessionId, cwd }: { sessionId: string | null; cwd: string }) {
  const [data, setData] = useState<Layout | null>(null);
  const [error, setError] = useState<string | null>(null);
  // "this bot only" lives in the hash (?all=1 = whole layout), so refresh and Back keep it
  const [onlyBot, setOnly] = useState(() => !location.hash.includes("all=1"));
  useEffect(() => {
    const on = () => setOnly(!location.hash.includes("all=1"));
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  const setOnlyBot = (v: boolean) => setHashParam("all", v ? null : "1");
  const [shown, setShown] = useState<string | null>(null);
  // first paint from the server cache, every later read fresh
  const first = useRef(true);
  const load = useCallback(() => {
    const fresh = !first.current;
    first.current = false;
    fetch(`/api/herdr/layout?${sessionId ? `session=${sessionId}` : `cwd=${encodeURIComponent(cwd)}`}${fresh ? "&fresh=1" : ""}`)
      .then((r) => r.json())
      .then((d: Layout & { stale?: boolean }) => {
        setData(d);
        if (d.stale) load();
      })
      .catch((e) => setError((e as Error).message));
  }, [sessionId, cwd]);
  useEffect(() => {
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [load]);

  const front = (hsession: string, workspace: string, pane?: string, label?: string) =>
    fetch("/api/herdr/show", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ hsession, workspace, pane }) })
      .then((r) => r.json())
      .then((b: { how?: string; error?: string }) => {
        if (b.error || b.how === "failed") throw new Error(b.error ?? "could not start WezTerm");
        setShown(`${b.how === "opened" ? "Opened a new WezTerm window on" : pane ? "Focused" : "Brought to front:"} ${hsession} › ${label ?? workspace}${pane ? ` › ${pane}` : ""}`);
      })
      .catch((e) => setError((e as Error).message));

  const botCount = data?.sessions.reduce((n, s) => n + s.workspaces.filter((w) => w.bot).length, 0) ?? 0;
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-[880px] px-6 pt-6 pb-12">
        <div className="flex items-center gap-3">
          <p className="text-[13px] text-soft">
            herdr on this machine · {data ? `${data.sessions.length} running sessions · ${botCount} spaces of this bot` : "reading…"}
          </p>
          <label className="ml-auto flex items-center gap-1.5 text-[12.5px] text-soft">
            <input type="checkbox" checked={onlyBot} onChange={(e) => setOnlyBot(e.target.checked)} /> this bot only
          </label>
          <button type="button" onClick={load} className="grid size-7 place-items-center rounded-md text-faint hover:bg-side hover:text-ink" aria-label="Refresh">
            <RefreshCw size={14} />
          </button>
        </div>
        {error && <p className="mt-3 text-[13px] text-danger">{error}</p>}
        {shown && <p className="mt-2 text-[12.5px] text-soft">{shown}</p>}
        {data?.sessions.map((s) => {
          const list = [...s.workspaces].sort((a, b) => Number(b.bot) - Number(a.bot)).filter((w) => !onlyBot || w.bot);
          if (!list.length) return null;
          return (
            <section key={s.name} className="mt-6">
              <h3 className="mb-2 font-mono text-[13px] font-semibold">
                {s.name} <span className="font-sans font-normal text-faint">· {s.workspaces.length} spaces</span>
              </h3>
              <div className="grid gap-2 sm:grid-cols-2">
                {list.map((w) => (
                  <div key={w.id} className={`rounded-xl border p-3 ${w.agents.some((a) => a.current) ? "border-ginger-fill" : "border-line"}`}>
                    <div className="flex items-start gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="flex items-center gap-1.5 truncate text-[13.5px] font-medium">
                          {w.agents.some((a) => a.current) && <Crown size={12} className="shrink-0 text-ginger" aria-label="this session" />}
                          {w.label}
                        </p>
                        <p className="truncate font-mono text-[11.5px] text-faint" title={w.cwd}>
                          {w.branch ?? "—"}
                          {w.worktree ? " · worktree" : ""} · {w.id}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => front(s.name, w.id, undefined, w.label)}
                        title={`Open WezTerm on herdr ${s.name}, workspace ${w.label}`}
                        className="flex shrink-0 items-center gap-1 rounded-md border border-line px-2 py-1 text-[11.5px] text-soft hover:border-ink/30 hover:text-ink"
                      >
                        <AppWindow size={12} /> Bring to front
                      </button>
                    </div>
                    <div className="mt-2 space-y-0.5">
                      {w.agents.length === 0 && <p className="text-[12px] text-faint">no agent · {w.panes} pane(s)</p>}
                      {w.agents.map((a) => (
                        <p key={a.pane} className="flex items-center gap-2 text-[12px]" title={a.sessionId ? `session ${a.sessionId}` : undefined}>
                          <span className={`font-medium ${tone(a.status)}`}>{a.status === "working" ? "⟳" : "●"}</span>
                          <span className="text-soft">{a.kind}</span>
                          {a.name && <span className="truncate text-soft">· {a.name}</span>}
                          <span className={tone(a.status)}>{a.status}</span>
                          <span className="ml-auto font-mono text-[11px] text-faint">{a.pane}</span>
                          <button
                            type="button"
                            onClick={() => front(s.name, w.id, a.pane, w.label)}
                            title={`Focus this ${a.kind} in herdr (${a.pane}) and bring WezTerm to the front`}
                            className="flex items-center gap-1 rounded-md border border-line px-1.5 py-px text-[11px] text-soft hover:border-ink/30 hover:text-ink"
                          >
                            <Crosshair size={11} /> Focus
                          </button>
                        </p>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          );
        })}
        {data && onlyBot && botCount === 0 && <p className="mt-6 text-[13px] text-faint">This bot has no space in herdr right now. Untick "this bot only" to see the whole layout, or use Run in herdr.</p>}
      </div>
    </div>
  );
}
