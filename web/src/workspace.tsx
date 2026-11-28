// The signed-in workspace, like an account: "This computer" (every session here) or an imported team.
// Switching reloads the app into that workspace; nothing from the other one shows.
import { Check, ChevronDown, Crown, Download, Plus, Settings2, Trash2 } from "lucide-react";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import {
  deleteWorkspace,
  getWorkspace,
  getWorkspaces,
  importWorkspace,
  type HerdrAgent,
  type SessionInfo,
  type Workspace,
  type WorkspaceItem,
  type WsBot,
} from "./api";
import { BotAvatar } from "./identity";
import { statusOf, titleOf } from "./lib";
import { SessionList } from "./SessionList";
import { Cat } from "./cat";
import { Section } from "./ui";
import { shortPath } from "./util";
import type { Prefs } from "./api";

const KEY = "purrbot-workspace";
type Ctx = { id: string; ws: Workspace | null; list: WorkspaceItem[]; switchTo: (id: string) => void; reload: () => void };
const WorkspaceContext = createContext<Ctx>({ id: "local", ws: null, list: [], switchTo: () => {}, reload: () => {} });
export const useWorkspace = () => useContext(WorkspaceContext);

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const [id, setId] = useState(() => localStorage.getItem(KEY) || "local");
  const [ws, setWs] = useState<Workspace | null>(null);
  const [list, setList] = useState<WorkspaceItem[]>([]);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    getWorkspaces().then(setList).catch(() => {});
  }, [tick]);
  useEffect(() => {
    if (id === "local") return setWs(null);
    getWorkspace(id)
      .then(setWs)
      .catch(() => {
        localStorage.setItem(KEY, "local");
        setId("local");
      });
  }, [id, tick]);
  const switchTo = (next: string) => {
    localStorage.setItem(KEY, next);
    setId(next);
    location.hash = "#/";
  };
  return (
    <WorkspaceContext.Provider value={{ id, ws, list, switchTo, reload: () => setTick((t) => t + 1) }}>{children}</WorkspaceContext.Provider>
  );
}

// Sessions that belong to the current workspace: all of them on "This computer", only tagged ones in a team.
export const tagPrefix = (wsId: string) => `purrbot:${wsId}:`;
export function sessionsOf(sessions: SessionInfo[] | null, wsId: string): SessionInfo[] | null {
  if (!sessions || wsId === "local") return sessions;
  return sessions.filter((s) => s.tag?.startsWith(tagPrefix(wsId)));
}
export const botOfSession = (s: SessionInfo | undefined, ws: Workspace | null) =>
  ws && s?.tag?.startsWith(tagPrefix(ws.id)) ? ws.bots.find((b) => b.id === s.tag!.slice(tagPrefix(ws.id).length)) : undefined;

// The account-style switcher in the sidebar's top.
export function WorkspaceSwitcher() {
  const { id, list, switchTo } = useWorkspace();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    addEventListener("mousedown", close);
    return () => removeEventListener("mousedown", close);
  }, []);
  const current = list.find((w) => w.id === id) ?? { id: "local", name: "This computer", kind: "local" as const };
  return (
    <div ref={box} className="relative px-3">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex h-[60px] w-full items-center gap-2.5 rounded-lg px-2 text-left hover:bg-raise"
      >
        <Cat folder="purrbot" size={26} />
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] leading-tight font-semibold">purrbot</span>
          <span className="block truncate text-[12px] leading-tight text-faint">{current.name}</span>
        </span>
        <ChevronDown size={15} className="shrink-0 text-faint" />
      </button>
      {open && (
        <div className="absolute right-3 left-3 z-30 mt-1 rounded-xl border border-line bg-bg p-1.5 text-[13.5px] shadow-[0_12px_32px_-12px_rgb(0_0_0/0.3)]">
          <p className="px-2 pt-1 pb-1.5 text-[12px] text-faint">Switch workspace</p>
          {list.map((w) => (
            <button
              key={w.id}
              type="button"
              onClick={() => {
                setOpen(false);
                switchTo(w.id);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-raise"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{w.name}</span>
                <span className="block truncate text-[11.5px] text-faint">
                  {w.kind === "local" ? "every Claude Code session on this computer" : `${w.bots} bots · ${w.source?.type === "charter" ? "team charter" : "team file"}`}
                </span>
              </span>
              {w.id === id && <Check size={15} className="shrink-0 text-ginger" />}
            </button>
          ))}
          <div className="my-1 border-t border-line" />
          <a href="#/workspaces" onClick={() => setOpen(false)} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-raise">
            <Download size={14} className="text-soft" /> Import a team…
          </a>
          <a href="#/workspaces" onClick={() => setOpen(false)} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-raise">
            <Settings2 size={14} className="text-soft" /> Manage workspaces
          </a>
        </div>
      )}
    </div>
  );
}

// Sidebar of a team workspace: its teams and bots (chief first).
export function WorkspaceTree({ sessions, herdr, filter, activeBot }: { sessions: SessionInfo[]; herdr: HerdrAgent[]; filter: string; activeBot: string | null }) {
  const { ws } = useWorkspace();
  const [open, setOpen] = useState<Record<string, boolean>>({});
  if (!ws) return <p className="px-2 py-2 text-[13px] text-faint">Loading workspace…</p>;
  const q = filter.trim().toLowerCase();
  const teams = [...new Set(ws.bots.map((b) => b.team ?? ws.name))];
  return (
    <div>
      {teams.map((t) => {
        const bots = ws.bots
          .filter((b) => (b.team ?? ws.name) === t && (!q || b.name.toLowerCase().includes(q) || (b.title ?? "").toLowerCase().includes(q)))
          .sort((a, b) => Number(Boolean(b.chief)) - Number(Boolean(a.chief)));
        if (!bots.length) return null;
        const isOpen = open[t] ?? (teams.length === 1 || Boolean(q) || bots.some((b) => b.id === activeBot));
        return (
          <div key={t} className="mt-0.5">
            {teams.length > 1 && (
              <button
                type="button"
                onClick={() => setOpen({ ...open, [t]: !isOpen })}
                aria-expanded={isOpen}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13.5px] font-medium hover:bg-raise"
              >
                <ChevronDown size={13} className={`shrink-0 text-faint transition-transform duration-150 ${isOpen ? "" : "-rotate-90"}`} />
                <span className="min-w-0 flex-1 truncate">{t}</span>
                <span className="text-[12px] font-normal text-faint tabular">{bots.length}</span>
              </button>
            )}
            {isOpen &&
              bots.map((b) => {
                const mine = sessions.filter((s) => s.tag === `${tagPrefix(ws.id)}${b.id}`);
                const st = statusOf(mine, herdr);
                return (
                  <a
                    key={b.id}
                    href={`#/wbot/${b.id}`}
                    title={[b.title, b.cwd, b.model, b.token ? `token ${b.token}` : null].filter(Boolean).join("\n")}
                    className={`flex items-center gap-2 rounded-md py-1 pr-2 ${teams.length > 1 ? "pl-6" : "pl-2"} ${b.id === activeBot ? "bg-ink text-bg" : "hover:bg-raise"}`}
                  >
                    <BotAvatar of={b.cwd} size={20} live={st.label !== "not running"} />
                    <span className="min-w-0 flex-1 truncate text-[13px]">{b.name}</span>
                    {b.chief && <Crown size={12} className="shrink-0 text-ginger" aria-label="chief" />}
                    {mine.length > 0 && <span className={`text-[11px] tabular ${b.id === activeBot ? "text-bg/75" : "text-faint"}`}>{mine.length}</span>}
                  </a>
                );
              })}
          </div>
        );
      })}
    </div>
  );
}

// Home of a team workspace: every bot as a card, by team.
export function WorkspaceHome({ sessions }: { sessions: SessionInfo[] | null }) {
  const { ws } = useWorkspace();
  if (!ws) return <div className="flex-1" />;
  const teams = [...new Set(ws.bots.map((b) => b.team ?? ws.name))];
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-[1080px] px-8 pt-12 pb-16">
        <h2 className="text-[44px] leading-[1.05] font-bold tracking-[-0.03em]">{ws.name}</h2>
        <p className="mt-3 text-[15px] text-soft tabular">
          {ws.bots.length} bots · {teams.length} {teams.length === 1 ? "team" : "teams"} · {(sessions ?? []).length} sessions started here ·
          imported from {ws.source.type === "charter" ? "the team charter" : "a team file"} <span className="font-mono text-[13px]">{shortPath(ws.source.path)}</span>
        </p>
        {teams.map((t) => (
          <Section key={t} title={t}>
            {ws.bots
              .filter((b) => (b.team ?? ws.name) === t)
              .map((b) => (
                <a key={b.id} href={`#/wbot/${b.id}`} className="flex flex-col gap-2 rounded-2xl border border-line bg-bg p-4 hover:shadow-[0_8px_28px_-16px_rgb(0_0_0/0.35)]">
                  <span className="flex items-center gap-3">
                    <BotAvatar of={b.cwd} size={36} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5 truncate text-[15px] font-semibold">
                        {b.name} {b.chief && <Crown size={12} className="text-ginger" />}
                      </span>
                      <span className="block truncate text-[12.5px] text-faint">{b.title}</span>
                    </span>
                  </span>
                  <span className="line-clamp-2 text-[12.5px] text-soft">{b.soul ?? "No soul text."}</span>
                  <span className="truncate font-mono text-[11.5px] text-faint">
                    {b.model ?? "default model"}
                    {b.token ? ` · token ${b.token}` : ""}
                    {b.machine ? ` · ${b.machine}` : ""}
                  </span>
                </a>
              ))}
          </Section>
        ))}
      </div>
    </div>
  );
}

// A bot of a team workspace: who it is, where it works, and the sessions started for it here.
export function WsBotPage({ bot, sessions, prefs, herdr, onPin }: {
  bot: WsBot;
  sessions: SessionInfo[] | null;
  prefs: Prefs;
  herdr: HerdrAgent[];
  onPin: (kind: "pinnedSessions" | "pinnedFolders", value: string) => void;
}) {
  const { ws } = useWorkspace();
  const [soulOpen, setSoulOpen] = useState(false);
  const mine = (sessions ?? []).filter((s) => ws && s.tag === `${tagPrefix(ws.id)}${bot.id}`).sort((a, b) => b.lastModified - a.lastModified);
  const newHref = `#/new?cwd=${encodeURIComponent(bot.cwd)}&bot=${bot.id}${bot.token ? `&auth=${encodeURIComponent(`token:${bot.token}`)}` : ""}`;
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-[880px] px-8 pt-12 pb-16">
        <div className="flex flex-wrap items-center gap-5">
          <BotAvatar of={bot.cwd} size={72} />
          <div className="min-w-0 flex-1">
            <h2 className="flex items-center gap-2 truncate text-[38px] leading-[1.1] font-bold tracking-[-0.03em]">
              {bot.name} {bot.chief && <Crown size={22} className="text-ginger" />}
            </h2>
            <p className="mt-1 text-[14px] text-soft">{bot.title}</p>
            <p className="mt-1 truncate font-mono text-[12px] text-faint">
              {shortPath(bot.cwd)} · {bot.model ?? "default model"}
              {bot.token ? ` · token ${bot.token}` : ""}
            </p>
          </div>
          <a href={newHref} className="flex items-center gap-2 rounded-full bg-ginger-fill px-4 py-2 text-[14px] font-semibold text-ginger-ink hover:bg-[#f09a45]">
            <Plus size={16} strokeWidth={2.4} /> New session
          </a>
        </div>
        {bot.soul && (
          <div className="mt-8 rounded-xl border border-line p-4">
            <button type="button" onClick={() => setSoulOpen(!soulOpen)} className="text-[13px] font-semibold text-soft">
              Soul (added to Claude Code's system prompt) {soulOpen ? "▾" : "▸"}
            </button>
            <p className={`mt-2 text-[13.5px] whitespace-pre-wrap text-soft ${soulOpen ? "" : "line-clamp-3"}`}>{bot.soul}</p>
          </div>
        )}
        <h3 className="mt-10 text-[13px] font-semibold text-soft">Sessions in this workspace</h3>
        <SessionList className="mt-1" sessions={mine} prefs={prefs} herdr={herdr} onPin={onPin} />
        {!mine.length && <p className="mt-6 text-soft">No session yet. New session starts one with this bot's soul.</p>}
      </div>
    </div>
  );
}

// Workspaces page: switch, import a team (team file or team charter), delete.
export function WorkspacesPage() {
  const { id, list, switchTo, reload } = useWorkspace();
  const [type, setType] = useState<"fleet" | "charter">("fleet");
  const [path, setPath] = useState("~/.openmausbot-fleet/laris-full.yaml");
  const [name, setName] = useState("");
  const [preview, setPreview] = useState<Workspace | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    fetch("/api/config")
      .then((r) => r.json())
      .then((c) => setPath(type === "fleet" ? (c.teamFilePath ?? "~/.openmausbot-fleet/laris-full.yaml") : (c.charterPath ?? "/opt/Code/github.com/laris-co/laris-team")))
      .catch(() => {});
    setPreview(null);
  }, [type]);
  const run = async (save: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const w = await importWorkspace({ type, path, name, save });
      setPreview(w);
      if (save) {
        reload();
        switchTo(w.id);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-[760px] px-8 pt-12 pb-16">
        <h2 className="text-[36px] leading-[1.1] font-bold tracking-[-0.03em]">Workspaces</h2>
        <p className="mt-2 text-soft">Like accounts: pick one and purrbot shows only its bots and sessions.</p>
        <ul className="mt-6 divide-y divide-line rounded-xl border border-line">
          {list.map((w) => (
            <li key={w.id} className="flex items-center gap-3 px-4 py-3">
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{w.name}</span>
                <span className="block truncate text-[12.5px] text-faint">
                  {w.kind === "local" ? "every Claude Code session on this computer" : `${w.bots} bots · ${shortPath(w.source?.path)}`}
                </span>
              </span>
              {w.id === id ? (
                <span className="text-[12.5px] font-medium text-ginger">current</span>
              ) : (
                <button type="button" onClick={() => switchTo(w.id)} className="rounded-full border border-line px-3 py-1 text-[13px] font-medium hover:bg-side">
                  Switch
                </button>
              )}
              {w.kind !== "local" && (
                <button
                  type="button"
                  aria-label={`Delete ${w.name}`}
                  title="Delete this workspace (its sessions stay on disk)"
                  onClick={async () => {
                    await deleteWorkspace(w.id);
                    if (w.id === id) switchTo("local");
                    reload();
                  }}
                  className="grid size-8 place-items-center rounded-md text-faint hover:bg-side hover:text-danger"
                >
                  <Trash2 size={14} />
                </button>
              )}
            </li>
          ))}
        </ul>

        <h3 className="mt-12 text-[18px] font-semibold">Import a team</h3>
        <div className="mt-3 space-y-3 rounded-xl border border-line p-4 text-[14px]">
          <div className="flex gap-4">
            {(["fleet", "charter"] as const).map((t) => (
              <label key={t} className="flex items-center gap-2">
                <input type="radio" checked={type === t} onChange={() => setType(t)} className="accent-[#e8892b]" />
                {t === "fleet" ? "Team file (fleet YAML: bots with soul, model, folder)" : "Team charter repo (teams/ + oracles/)"}
              </label>
            ))}
          </div>
          <label className="block">
            <span className="text-[12.5px] text-faint">{type === "fleet" ? "Team file" : "Charter repo folder"}</span>
            <input value={path} onChange={(e) => setPath(e.target.value)} className="mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 font-mono text-[13px] outline-none" />
          </label>
          <label className="block">
            <span className="text-[12.5px] text-faint">Workspace name (optional)</span>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder={preview?.name ?? ""} className="mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 outline-none" />
          </label>
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => run(false)} className="rounded-full border border-line px-4 py-1.5 font-medium hover:bg-side disabled:opacity-50">
              Preview
            </button>
            <button type="button" disabled={busy || !preview} onClick={() => run(true)} className="rounded-full bg-ginger-fill px-4 py-1.5 font-semibold text-ginger-ink hover:bg-[#f09a45] disabled:opacity-50">
              Import and switch
            </button>
          </div>
          {error && <p className="text-danger">{error}</p>}
          {preview && (
            <div className="text-[13px]">
              <p className="font-medium">
                {preview.name}: {preview.bots.length} bots in {new Set(preview.bots.map((b) => b.team)).size} teams
              </p>
              <ul className="mt-2 max-h-64 overflow-y-auto rounded-lg border border-line">
                {preview.bots.map((b) => (
                  <li key={b.id} className="flex gap-3 border-b border-line/70 px-3 py-1.5 last:border-0">
                    <span className="w-40 shrink-0 truncate font-medium">{b.name}</span>
                    <span className="min-w-0 flex-1 truncate text-faint">{b.team} · {b.model ?? "default"} · {shortPath(b.cwd)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <ResetPanel onDone={() => {
          reload();
          switchTo("local");
        }} />
      </div>
    </div>
  );
}

// Start over: purrbot's own files move to a backup folder; Claude Code sessions and repos stay as they are.
function ResetPanel({ onDone }: { onDone: () => void }) {
  const [what, setWhat] = useState({ workspaces: true, prefs: true, uploads: false });
  const [sure, setSure] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const run = async () => {
    const r = await fetch("/api/reset", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(what) }).then((x) => x.json());
    setResult(r.backup ? `Moved ${r.moved.join(", ")} to ${shortPath(r.backup)}` : "Nothing to reset.");
    setSure(false);
    onDone();
  };
  const item = (k: keyof typeof what, label: string, note: string) => (
    <label className="flex items-start gap-2">
      <input type="checkbox" checked={what[k]} onChange={(e) => setWhat({ ...what, [k]: e.target.checked })} className="mt-1 accent-[#e8892b]" />
      <span>
        {label}
        <span className="block text-[12px] text-faint">{note}</span>
      </span>
    </label>
  );
  return (
    <div className="mt-12">
      <h3 className="text-[18px] font-semibold">Reset purrbot</h3>
      <div className="mt-3 space-y-3 rounded-xl border border-line p-4 text-[14px]">
        {item("workspaces", "Imported workspaces", "~/.config/purrbot/workspaces")}
        {item("prefs", "Settings", "pins, tokens, models, arguments and icons kept on this computer")}
        {item("uploads", "Attached files", "~/.cache/purrbot/uploads")}
        <p className="text-[12.5px] text-soft">
          Files move to ~/.config/purrbot/backups/, nothing is deleted. Claude Code sessions, bot folders and repos are not touched.
        </p>
        {sure ? (
          <div className="flex items-center gap-2">
            <button type="button" onClick={run} className="rounded-full bg-danger px-4 py-1.5 font-semibold text-white hover:opacity-90">
              Yes, reset
            </button>
            <button type="button" onClick={() => setSure(false)} className="rounded-full px-3 py-1.5 text-soft hover:bg-side">
              Cancel
            </button>
          </div>
        ) : (
          <button type="button" onClick={() => setSure(true)} disabled={!Object.values(what).some(Boolean)} className="rounded-full border border-line px-4 py-1.5 font-medium hover:bg-side disabled:opacity-50">
            Reset…
          </button>
        )}
        {result && <p className="text-[13px] text-soft">{result}</p>}
      </div>
    </div>
  );
}

export { titleOf };
