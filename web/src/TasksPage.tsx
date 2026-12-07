// Tasks: give a job to a bot, it runs on its own (one turn in a fresh session), the report comes back here.
// Nat 2026-12-02: "มีระบบ Task ไว้ให้โยนให้บอทไปทำงาน". Bots make tasks for each other too (POST /api/tasks, by: <bot>).
// The newer looks follow their Paper designs (Nat 2026-12-06): a big composer (title, detail, the bot as a chip, "Add to
// do" and "Run now"), then the four columns. A failed card shows its error and "Run again"; an opened card shows what
// the bot said and the rest of the actions.
import { NeedsWorkspace } from "./workspace/NeedsWorkspace";
import { useCallback, useEffect, useState } from "react";
import { ChevronDown, Play, Plus, RotateCcw, RotateCw } from "lucide-react";
import type { Workspace, WsBot } from "./api";
import { BotAvatar } from "./identity";
import { useWorkspace } from "./workspace";
import { go } from "./lib";
import { ago, markdown } from "./util";
import { LOOK, NEW_FRAME } from "./look";

type Task = { id: string; title: string; detail: string; workspace: string; bot: string; by: string; status: "todo" | "doing" | "done" | "failed"; createdAt: number; startedAt?: number; finishedAt?: number; result?: string; sessionId?: string };
const COLS: { key: Task["status"]; label: string }[] = [
  { key: "todo", label: "To do" },
  { key: "doing", label: "Doing" },
  { key: "done", label: "Done" },
  { key: "failed", label: "Failed" },
];

export function TasksPage() {
  const { id: wsId, ws } = useWorkspace();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    if (!wsId || wsId === "local") return;
    const r = await fetch(`/api/tasks?workspace=${encodeURIComponent(wsId)}`);
    if (r.ok) setTasks(await r.json());
  }, [wsId]);
  useEffect(() => {
    void load();
    const t = setInterval(load, 3000);
    return () => clearInterval(t);
  }, [load]);
  const call = async (path: string, method: string, body?: unknown) => {
    setError(null);
    const r = await fetch(path, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    if (!r.ok) setError((await r.json()).error ?? `HTTP ${r.status}`);
    void load();
  };
  if (!ws || wsId === "local") return <NeedsWorkspace title="Tasks belong to a workspace" what="Tasks are jobs you hand to a workspace's bots, from To do to Done." />;
  if (NEW_FRAME) return <SiteTasks tasks={tasks} ws={ws} wsId={wsId} call={call} error={error} />;
  const botOf = (id: string) => ws.bots.find((b) => b.id === id);
  return (
    <div className="flex-1 overflow-y-auto px-6 py-6">
      <NewTask bots={ws.bots} onAdd={(b) => call("/api/tasks", "POST", { ...b, workspace: wsId })} />
      {error && <p className="mb-3 text-[13px] text-red-600">{error}</p>}
      <p className="mb-3 text-[13px] text-soft">
        {tasks.length} tasks · {tasks.filter((t) => t.status === "done").length} done · {tasks.filter((t) => t.status === "failed").length} failed
      </p>
      <div className="grid gap-4 lg:grid-cols-4 md:grid-cols-2">
        {COLS.map((c) => {
          const list = tasks.filter((t) => t.status === c.key);
          return (
            <div key={c.key} className="min-w-0">
              <h3 className="mb-2 text-[12.5px] font-semibold tracking-wide text-faint uppercase">
                {c.label} · {list.length}
              </h3>
              <div className="space-y-2">
                {list.map((t) => {
                  const b = botOf(t.bot);
                  const isOpen = open === t.id;
                  return (
                    <div key={t.id} className="rounded-xl border border-line px-3 py-2.5">
                      <button type="button" className="w-full text-left" onClick={() => setOpen(isOpen ? null : t.id)}>
                        <div className="text-[13.5px] font-medium">{t.title}</div>
                        <div className="mt-1 flex items-center gap-1.5 text-[12px] text-faint">
                          {b && <BotAvatar of={b.cwd} size={16} />}
                          <span className="truncate">
                            {b?.name ?? t.bot} · by {t.by} · {ago(t.finishedAt ?? t.startedAt ?? t.createdAt)}
                          </span>
                          {t.status === "doing" && <span className="ml-auto size-2 animate-pulse rounded-full bg-amber-500" />}
                        </div>
                      </button>
                      {isOpen && (
                        <div className="mt-2 border-t border-line pt-2 text-[13px]">
                          {t.detail && <p className="mb-2 whitespace-pre-wrap text-soft">{t.detail}</p>}
                          {t.result && <div className={`md mb-2 max-h-80 overflow-y-auto rounded-lg p-2 ${t.status === "failed" ? "text-red-700" : "bg-raise"}`} dangerouslySetInnerHTML={{ __html: markdown(t.result, { breaks: true }) }} />}
                          <div className="flex flex-wrap items-center gap-2">
                            {t.status !== "doing" && (
                              <button type="button" className="flex items-center gap-1 rounded-lg border border-line px-2 py-1 text-[12px] hover:bg-raise" onClick={() => void call(`/api/tasks/${t.id}/run`, "POST")}>
                                {t.status === "todo" ? <Play size={12} /> : <RotateCcw size={12} />} {t.status === "todo" ? "Run" : "Run again"}
                              </button>
                            )}
                            {t.status !== "doing" && (
                              <select value={t.bot} onChange={(e) => void call(`/api/tasks/${t.id}`, "PUT", { bot: e.target.value })} className="rounded-lg border border-line bg-bg px-1.5 py-1 text-[12px]" title="Give it to another bot">
                                {ws.bots.map((x) => (
                                  <option key={x.id} value={x.id}>
                                    {x.name}
                                  </option>
                                ))}
                              </select>
                            )}
                            {t.sessionId && (
                              <button type="button" className="text-[12px] text-soft hover:underline" onClick={() => go(`/s/${t.sessionId}`)}>
                                open session
                              </button>
                            )}
                            {t.status === "done" && (
                              <button type="button" className="ml-auto text-[12px] text-faint hover:underline" onClick={() => void call(`/api/tasks/${t.id}`, "PUT", { status: "todo" })}>
                                back to to do
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function NewTask({ bots, onAdd }: { bots: WsBot[]; onAdd: (b: { title: string; detail: string; bot: string; run: boolean }) => Promise<void> }) {
  const [title, setTitle] = useState("");
  const [detail, setDetail] = useState("");
  const [bot, setBot] = useState(bots[0]?.id ?? "");
  const [more, setMore] = useState(false);
  const add = async (run: boolean) => {
    if (!title.trim() || !bot) return;
    await onAdd({ title, detail, bot, run });
    setTitle("");
    setDetail("");
    setMore(false);
  };
  // the newer looks: the Claude look a big card (the detail line always there), Purple one pill that opens a detail
  // line under the title while you write
  if (NEW_FRAME) {
    const P = LOOK === "purple";
    const can = Boolean(title.trim());
    const titleInput = (
      <input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onFocus={() => setMore(true)}
        onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && void add(true)}
        placeholder="Give a bot a task…"
        aria-label="Task"
        className={`min-w-0 flex-1 bg-transparent text-ink outline-none placeholder:text-faint ${P ? "text-[15px] leading-[22px] caret-ginger" : "text-[16px] leading-[22px]"}`}
      />
    );
    const detailInput = (
      <textarea
        value={detail}
        onChange={(e) => setDetail(e.target.value)}
        rows={1}
        placeholder="Detail: what done looks like, files, links (optional)"
        aria-label="Detail"
        className={`max-h-[160px] resize-none bg-transparent text-ink outline-none placeholder:text-faint [field-sizing:content] ${P ? "mr-2 mb-1 ml-[30px] text-[13.5px] leading-5" : "ml-7 text-[14px] leading-5"}`}
      />
    );
    if (P)
      return (
        <div className={`flex flex-col gap-2 border border-line bg-card py-2.5 pr-2.5 pl-[18px] ${more ? "rounded-[22px]" : "rounded-[28px]"}`}>
          <div className="flex items-center gap-3">
            <Plus size={18} strokeWidth={2.2} className="shrink-0 text-ginger" />
            {titleInput}
            <BotPick bots={bots} value={bot} onChange={setBot} title="Which bot does it" avatar={18} chevron={12} stroke={2.4} className="flex items-center gap-[7px] rounded-[22px] border border-[#dcddeb] bg-card px-3 py-2 text-[13px] leading-4 font-semibold hover:bg-select dark:border-line" />
            <button type="button" disabled={!can} onClick={() => void add(false)} className="shrink-0 rounded-[22px] border border-[#dcddeb] bg-card px-[15px] py-[9px] text-[13px] leading-4 font-bold hover:bg-select disabled:opacity-50 dark:border-line">
              Add to do
            </button>
            <button type="button" disabled={!can} onClick={() => void add(true)} className="flex shrink-0 items-center gap-[7px] rounded-[28px] bg-[#d7f36a] px-[17px] py-2.5 text-[14px] leading-[18px] font-bold text-[#263409] hover:bg-[#cbe955] disabled:opacity-50">
              <Play size={12} fill="currentColor" strokeWidth={0} /> Run now
            </button>
          </div>
          {more && detailInput}
        </div>
      );
    return (
      <div className="flex flex-col gap-2.5 rounded-[18px] border border-select bg-raise pt-3.5 pr-3.5 pb-3 pl-4">
        <div className="flex items-center gap-3">
          <Plus size={16} strokeWidth={1.6} className="shrink-0 text-ink/85" />
          {titleInput}
        </div>
        {detailInput}
        <div className="flex flex-wrap items-center gap-2 pt-1 pl-7">
          <BotPick bots={bots} value={bot} onChange={setBot} title="Which bot does it" avatar={18} chevron={11} stroke={1.5} className="flex h-8 items-center gap-2 rounded-[9px] border border-select pr-2.5 pl-2 text-[13.5px] leading-4 font-medium hover:bg-select/40" />
          <span className="grow" />
          <button type="button" disabled={!can} onClick={() => void add(false)} className="flex h-8 items-center rounded-[9px] border border-select px-[13px] text-[13.5px] leading-4 hover:bg-select/40 disabled:opacity-40">
            Add to do
          </button>
          <button type="button" disabled={!can} onClick={() => void add(true)} className="flex h-8 items-center gap-[7px] rounded-[9px] bg-ginger-fill px-[13px] text-[13.5px] leading-4 font-medium text-ginger-ink hover:bg-ginger-hover disabled:opacity-40">
            <Play size={11} fill="currentColor" strokeWidth={0} /> Run now
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="mb-6 rounded-xl border border-line p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Plus size={16} className="text-faint" />
        <input value={title} onChange={(e) => setTitle(e.target.value)} onFocus={() => setMore(true)} onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && void add(true)} placeholder="Give a bot a task…" className="min-w-[200px] flex-1 bg-transparent text-[14px] outline-none" />
        <select value={bot} onChange={(e) => setBot(e.target.value)} className="rounded-lg border border-line bg-bg px-2 py-1 text-[13px]">
          {bots.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
        <button type="button" disabled={!title.trim()} onClick={() => void add(true)} className="flex items-center gap-1 rounded-lg bg-ink px-3 py-1.5 text-[13px] text-bg disabled:opacity-40">
          <Play size={13} /> Run now
        </button>
        <button type="button" disabled={!title.trim()} onClick={() => void add(false)} className="rounded-lg border border-line px-3 py-1.5 text-[13px] hover:bg-raise disabled:opacity-40">
          Add to do
        </button>
      </div>
      {more && <textarea value={detail} onChange={(e) => setDetail(e.target.value)} rows={3} placeholder="Detail: what done looks like, files, links (optional)" className="mt-2 w-full resize-y rounded-lg border border-line bg-bg px-3 py-2 text-[13.5px]" />}
    </div>
  );
}

type Call = (path: string, method: string, body?: unknown) => Promise<void>;

// how long ago, the way each design writes it: the Claude look "20 m", "1 h"; Purple "12 min ago", "1 h ago"
const agoShort = (ms: number) => ago(ms).replace(/^(\d+)([mhd])$/, "$1 $2");
function agoLong(ms: number) {
  const m = ago(ms).match(/^(\d+)([mhd])$/);
  return m ? `${m[1]} ${m[2] === "m" ? "min" : m[2]} ago` : ago(ms) === "now" ? "just now" : ago(ms);
}
// how long a running task has been at it (Purple: "working · 4 min")
function took(ms: number) {
  const m = ago(ms).match(/^(\d+)([mhd])$/);
  return m ? `${m[1]} ${m[2] === "m" ? "min" : m[2]}` : ago(ms) === "now" ? "<1 min" : ago(ms);
}

// The tasks in the newer looks: heading, composer, then the four columns. Several cards can be open at once; in
// Purple a failed card starts open, so its error shows, as in the design.
function SiteTasks({ tasks, ws, wsId, call, error }: { tasks: Task[]; ws: Workspace; wsId: string; call: Call; error: string | null }) {
  const P = LOOK === "purple";
  const [opened, setOpened] = useState<Record<string, boolean>>({});
  const count = (s: Task["status"]) => tasks.filter((t) => t.status === s).length;
  const n = tasks.length;
  const head: Record<Task["status"], string> = { todo: "text-faint", doing: "text-ginger", done: "text-[#198154] dark:text-[#5fc48a]", failed: "text-danger" };
  const columns = (
    <div className={`grid grid-cols-2 items-start lg:grid-cols-4 ${P ? "gap-3.5" : "gap-3"}`}>
      {COLS.map((c) => {
        const list = tasks.filter((t) => t.status === c.key);
        return (
          <div key={c.key} className="flex min-w-0 flex-col gap-2">
            <h3 className={P ? `px-0.5 pb-0.5 text-[11.5px] leading-[14px] font-bold tracking-[0.08em] uppercase ${head[c.key]}` : "px-0.5 pb-1 text-[12px] leading-4 font-medium tracking-[0.06em] text-faint uppercase"}>
              {c.label} · {list.length}
            </h3>
            {list.map((t) => {
              const isOpen = opened[t.id] ?? (P && t.status === "failed");
              return <SiteTaskCard key={t.id} t={t} b={ws.bots.find((b) => b.id === t.bot)} bots={ws.bots} open={isOpen} onToggle={() => setOpened((o) => ({ ...o, [t.id]: !isOpen }))} call={call} />;
            })}
          </div>
        );
      })}
    </div>
  );
  const composer = <NewTask bots={ws.bots} onAdd={(b) => call("/api/tasks", "POST", { ...b, workspace: wsId })} />;
  const oops = error && <p className="text-[13px] leading-[18px] text-danger">{error}</p>;
  if (P)
    return (
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="flex flex-col gap-[18px] px-14 pt-3 pb-10">
          <div className="flex flex-col gap-2.5">
            <p className="text-[11.5px] leading-[14px] font-bold tracking-[0.08em] text-faint uppercase">Tasks · {ws.name}</p>
            <h2 className="page-title text-[56px] leading-[58px] tabular">
              {n ? (
                <>
                  {n} task{n === 1 ? "" : "s"}, <span className="text-ginger">{count("doing")} doing.</span>
                </>
              ) : (
                <>
                  No tasks <span className="text-ginger">yet.</span>
                </>
              )}
            </h2>
            <p className="text-[14px] leading-5 text-soft">
              {n ? `${count("done")} done · ${count("failed")} failed · ${count("todo")} to do. Click a card to see what the bot said.` : "Give a bot a task: it runs on its own, and its report comes back here."}
            </p>
          </div>
          {composer}
          {oops}
          {columns}
        </div>
      </div>
    );
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-[944px] flex-col gap-5 px-8 pt-9 pb-16">
        <div className="flex flex-col gap-1.5">
          <h2 className="page-title text-[34px] leading-10">Tasks</h2>
          <p className="text-[14px] leading-[18px] text-mute tabular">
            {ws.name} · {n} task{n === 1 ? "" : "s"} · {count("done")} done · {count("failed")} failed
          </p>
        </div>
        {composer}
        {oops}
        {columns}
      </div>
    </div>
  );
}

// a bot picker drawn as a chip: the native select lies over it unseen, so the keyboard and a phone's picker still work
function BotPick({ bots, value, onChange, title, className, avatar, chevron, stroke }: { bots: WsBot[]; value: string; onChange: (id: string) => void; title: string; className: string; avatar?: number; chevron: number; stroke: number }) {
  const b = bots.find((x) => x.id === value);
  return (
    <label title={title} className={`relative shrink-0 cursor-pointer has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ginger/40 ${className}`}>
      {avatar && b ? <BotAvatar of={b.cwd} size={avatar} /> : null}
      <span className="max-w-[160px] truncate">{b?.name ?? (value || "no bots")}</span>
      <ChevronDown size={chevron} strokeWidth={stroke} className="shrink-0 text-soft" />
      <select value={value} onChange={(e) => onChange(e.target.value)} aria-label={title} className="absolute inset-0 cursor-pointer opacity-0">
        {bots.map((x) => (
          <option key={x.id} value={x.id}>
            {x.name}
          </option>
        ))}
      </select>
    </label>
  );
}

// One task card in the newer looks. Every action of the Classic card is here: Run / Run again, give it to another bot,
// open its session, back to to do.
function SiteTaskCard({ t, b, bots, open, onToggle, call }: { t: Task; b: WsBot | undefined; bots: WsBot[]; open: boolean; onToggle: () => void; call: Call }) {
  const P = LOOK === "purple";
  const todo = t.status === "todo";
  const doing = t.status === "doing";
  const done = t.status === "done";
  const failed = t.status === "failed";
  const run = () => void call(`/api/tasks/${t.id}/run`, "POST");
  const give = (bot: string) => void call(`/api/tasks/${t.id}`, "PUT", { bot });
  const back = () => void call(`/api/tasks/${t.id}`, "PUT", { status: "todo" });
  const session = () => t.sessionId && go(`/s/${t.sessionId}`);
  const when = t.finishedAt ?? t.startedAt ?? t.createdAt;
  const detail = t.detail && <p className="text-[12.5px] leading-[18px] whitespace-pre-wrap text-soft [overflow-wrap:anywhere]">{t.detail}</p>;
  // a failed task keeps its error in result: plain text, in the danger colour
  const error = failed && t.result && <p className="text-[12.5px] leading-[18px] whitespace-pre-wrap text-danger [overflow-wrap:anywhere]">{t.result}</p>;
  const report = !failed && t.result && (
    <div
      className={`md max-h-80 overflow-y-auto [overflow-wrap:anywhere] ${P ? "rounded-[10px] bg-bg px-2.5 py-2 text-[12.5px]! leading-[18px]! text-ink" : "rounded-lg bg-bg px-[11px] py-2.5 text-[14px]! leading-[21px]! text-ink/90"}`}
      dangerouslySetInnerHTML={{ __html: markdown(t.result, { breaks: true }) }}
    />
  );

  if (P) {
    const chip = "flex items-center gap-[5px] rounded-[9px] border border-[#dcddeb] py-[5px] text-[12px] leading-4 font-semibold hover:bg-select dark:border-line";
    return (
      <div className={`flex flex-col gap-1.5 rounded-[14px] border bg-card px-3.5 py-3 ${open ? "border-[#d8ccff] dark:border-ginger/45" : "border-line"}`}>
        <button type="button" onClick={onToggle} aria-expanded={open} className="flex flex-col gap-1.5 text-left">
          <span className="text-[14px] leading-[19px] font-semibold text-ink [overflow-wrap:anywhere]">{t.title}</span>
          <span className="flex min-w-0 items-center gap-1.5">
            {b && <BotAvatar of={b.cwd} size={16} />}
            <span className="truncate text-[12.5px] leading-4 font-semibold text-ink">{b?.name ?? t.bot}</span>
          </span>
          {doing ? (
            <span className="flex items-center gap-1.5 text-[12px] leading-4 font-semibold text-ginger">
              <span className="size-1.5 shrink-0 animate-pulse rounded-[3px] bg-ginger" /> working · {took(t.startedAt ?? t.createdAt)}
            </span>
          ) : (
            <span className="truncate text-[12px] leading-4 text-faint">
              by {t.by} · {agoLong(when)}
            </span>
          )}
        </button>
        {open && (
          <div className="flex flex-col gap-2 border-t border-raise pt-[9px]">
            {detail}
            {error}
            {report}
            {!doing && (
              <div className="flex flex-wrap items-center gap-1.5">
                <button type="button" onClick={run} className={`${chip} px-2.5`}>
                  {todo ? <Play size={12} strokeWidth={2.2} /> : <RotateCcw size={12} strokeWidth={2.2} />} {todo ? "Run" : "Run again"}
                </button>
                <BotPick bots={bots} value={t.bot} onChange={give} title="Give it to another bot" chevron={10} stroke={2.6} className={`${chip} px-[9px]`} />
              </div>
            )}
            {(t.sessionId || done) && (
              <div className="flex items-center justify-between gap-2">
                {t.sessionId && (
                  <button type="button" onClick={session} className="text-[12px] leading-4 font-semibold text-[#5132bb] hover:underline dark:text-ginger">
                    Open session
                  </button>
                )}
                {done && (
                  <button type="button" onClick={back} className="ml-auto text-[12px] leading-4 text-faint hover:text-ink hover:underline">
                    Back to to do
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  const chip = "flex h-[26px] items-center gap-[5px] rounded-[7px] border border-select px-[9px] text-[12px] leading-4 text-ink hover:bg-raise";
  const showRun = (open || failed) && !doing;
  const showPick = open && !doing;
  const showSession = open && Boolean(t.sessionId);
  const showBack = open && done;
  return (
    <div
      className={`flex flex-col rounded-xl border px-[13px] py-3 ${open || failed ? "gap-2.5" : "gap-2"} ${open ? "border-select bg-card dark:bg-[#222222]" : failed ? "border-[#ecc9c6] bg-card dark:border-[#3d2a2a]" : doing ? "border-[#ecd9b8] bg-card dark:border-[#3b3326]" : "border-raise bg-card"}`}
    >
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex flex-col gap-2 text-left">
        <span className="flex items-start gap-2">
          <span className={`grow text-[14px] leading-[19px] text-ink [overflow-wrap:anywhere] ${open ? "font-medium" : ""}`}>{t.title}</span>
          {doing && (
            <span className="flex shrink-0 pt-1.5">
              <span className="size-2 animate-pulse rounded-sm bg-[#b7791f] shadow-[0_0_0_3px_rgb(183_121_31/0.18)] dark:bg-[#f0b35a] dark:shadow-[0_0_0_3px_rgb(240_179_90/0.18)]" />
            </span>
          )}
        </span>
        <span className="flex items-center gap-1.5">
          {b && <BotAvatar of={b.cwd} size={16} />}
          <span className="min-w-0 text-[12px] leading-4 text-faint">
            {b?.name ?? t.bot} · by {t.by} · {doing ? `started ${agoShort(t.startedAt ?? t.createdAt)}` : agoShort(when)}
          </span>
        </span>
      </button>
      {open && detail}
      {failed ? error : open && report}
      {(showRun || showPick || showSession || showBack) && (
        <div className="flex flex-wrap items-center gap-2.5">
          {showRun && (
            <button type="button" onClick={run} className={chip}>
              {todo ? <Play size={10} strokeWidth={1.8} /> : <RotateCw size={10} strokeWidth={1.8} />} {todo ? "Run" : "Run again"}
            </button>
          )}
          {showPick && <BotPick bots={bots} value={t.bot} onChange={give} title="Give it to another bot" chevron={10} stroke={1.8} className={chip} />}
          {showSession && (
            <button type="button" onClick={session} className="text-[12px] leading-4 text-soft hover:text-ink hover:underline">
              open session
            </button>
          )}
          {showBack && (
            <button type="button" onClick={back} className="text-[12px] leading-4 text-faint hover:text-ink hover:underline">
              back to to do
            </button>
          )}
        </div>
      )}
    </div>
  );
}
