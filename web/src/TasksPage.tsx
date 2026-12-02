// Tasks: give a job to a bot, it runs on its own (one turn in a fresh session), the report comes back here.
// Nat 2026-12-02: "มีระบบ Task ไว้ให้โยนให้บอทไปทำงาน". Bots make tasks for each other too (POST /api/tasks, by: <bot>).
import { useCallback, useEffect, useState } from "react";
import { Play, Plus, RotateCcw } from "lucide-react";
import type { WsBot } from "./api";
import { BotAvatar } from "./identity";
import { useWorkspace } from "./workspace";
import { go } from "./lib";
import { ago, markdown } from "./util";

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
  if (!ws || wsId === "local") return <div className="grid flex-1 place-items-center text-soft">Tasks belong to a workspace: pick one with bots first.</div>;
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
