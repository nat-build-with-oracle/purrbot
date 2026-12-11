// Client for the purrbot server (server/app.ts). Same API as v0.1.
import { api, ok } from "./eden";

export type SessionInfo = {
  sessionId: string;
  summary: string;
  lastModified: number;
  customTitle?: string;
  firstPrompt?: string;
  gitBranch?: string;
  cwd?: string;
  tag?: string;
  createdAt?: number;
  engine?: "omp"; // an omp session (its own store), not Claude Code's
};

export type Block =
  | { type: "text"; text?: string }
  | { type: "thinking"; text?: string }
  | { type: "tool_use"; id?: string; name?: string; input?: unknown }
  | { type: "tool_result"; toolUseId?: string; isError?: boolean; text?: string; images?: { src: string | null }[] }
  | { type: "image"; src: string | null; note?: string }
  | { type: string };

export type HistoryMessage = { role: "user" | "assistant" | "system"; uuid: string; model?: string; blocks: Block[] };

export type TurnEvent =
  | { type: "init"; sessionId: string; model: string; cwd: string; claudeCode?: string }
  | { type: "delta"; text: string }
  | { type: "thinking_delta"; text: string }
  | { type: "approval"; id: string; tool: string; input: unknown; toolUseId?: string }
  | { type: "approval_done"; id: string; allow: boolean }
  | { type: "recall"; ms: number; hits: { where: string; score: number; text: string }[] }
  | { type: "phase"; phase: "thinking" | "writing" | "tool"; tool?: string }
  | { type: "assistant" | "user"; blocks: Block[] }
  | { type: "result"; subtype: string; sessionId: string; ms: number; turns: number; denied?: string[] }
  | { type: "error"; message: string };

async function asJson<T>(r: Response): Promise<T> {
  const body = await r.json();
  if (!r.ok) throw new Error(body?.error ?? `HTTP ${r.status}`);
  return body as T;
}

export const listSessions = (limit = 200) => fetch(`/api/sessions?limit=${limit}`).then((r) => asJson<SessionInfo[]>(r));

export const loadSession = (id: string) => fetch(`/api/sessions/${id}`).then((r) => asJson<HistoryMessage[]>(r));
// the live mirror's load: null when the transcript has not changed since this page's last load (server answers 304)
const seenVersion = new Map<string, string>();
export const loadSessionIfChanged = async (id: string): Promise<HistoryMessage[] | null> => {
  const seen = seenVersion.get(id);
  const r = await fetch(`/api/sessions/${id}`, seen ? { headers: { "if-none-match": seen } } : undefined);
  if (r.status === 304) return null;
  const msgs = await asJson<HistoryMessage[]>(r);
  const v = r.headers.get("etag");
  if (v) seenVersion.set(id, v);
  return msgs;
};

export async function runTurn(
  body: { prompt: string; cwd: string; sessionId?: string | null; auth?: string; model?: string; args?: string; debug?: boolean; attachments?: { path: string; mediaType: string }[]; workspace?: string; bot?: string; permissionMode?: Permission; turnId?: string },
  onEvent: (e: TurnEvent) => void,
  signal: AbortSignal,
) {
  const r = await fetch("/api/turn", {
    method: "POST",
    signal,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!r.ok || !r.body) {
    const err = await r.json().catch(() => ({}));
    throw new Error(err?.error ?? `HTTP ${r.status}`);
  }
  const reader = r.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i: number;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      if (line) onEvent(JSON.parse(line) as TurnEvent);
    }
  }
}

export type Prefs = {
  pinnedSessions: string[];
  pinnedFolders: string[];
  auth: Record<string, string>;
  model: Record<string, string>;
  args: Record<string, string>;
  hiddenSessions?: string[];
  archivedSessions?: string[];
  perm?: Record<string, string>;
  engine?: Record<string, string>; // per folder: pool | oneshot | cli | omp
};

export type ModelOption = { value: string; displayName: string; description: string };
export const getModels = (cwd: string, auth: string) =>
  fetch(`/api/models?cwd=${encodeURIComponent(cwd)}&auth=${encodeURIComponent(auth)}`).then((r) => asJson<ModelOption[]>(r));
export const getOmpModels = () => fetch("/api/omp/models").then((r) => asJson<ModelOption[]>(r));
export const getPrefs = () => fetch("/api/prefs").then((r) => asJson<Prefs>(r));
export const putPrefs = (p: Prefs) =>
  fetch("/api/prefs", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(p) }).then((r) =>
    asJson<Prefs>(r),
  );

export type AuthOptions = {
  tokens: string[];
  providers?: { id: string; name: string; host: string }[];
  folder: { status: "none" | "allowed" | "blocked" | "error"; token: string | null; hasClaudeAuth: boolean; gateway?: string | null; message?: string };
  server: { gateway: string | null };
};
export type BrainStatus = { here?: boolean; project: boolean; built: boolean; on: boolean; points?: number; builtAt?: string; seconds?: number; port?: number; pending?: number; newest?: string };
export const getBrain = (cwd: string) => fetch(`/api/brain?cwd=${encodeURIComponent(cwd)}`).then((r) => asJson<BrainStatus>(r));
export const setBrain = (cwd: string, on: boolean) =>
  fetch("/api/brain", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ cwd, on }) }).then((r) => asJson<BrainStatus>(r));
export const buildBrain = (b: { cwd: string; name?: string; title?: string; model?: string; workspace?: string }) =>
  fetch("/api/brain/build", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }).then((r) => asJson<BrainStatus & { log: string[] }>(r));
// Stop a running chat turn (leaving the page does not stop it; this does)
export const stopTurn = (b: { turnId?: string; sessionId?: string | null }) =>
  fetch("/api/turn/stop", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }).then((r) => asJson<{ stopped: boolean }>(r));
export type Permission = "default" | "acceptEdits" | "bypassPermissions";
export const answerApproval = (id: string, allow: boolean, always = false) =>
  fetch(`/api/approvals/${id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ allow, always }) }).then((r) => asJson<{ ok: boolean }>(r));
export const getApprovals = (session: string) =>
  fetch(`/api/approvals?session=${session}`).then((r) => asJson<{ id: string; tool: string; input: unknown }[]>(r));
export const getAuth = (cwd: string) => fetch(`/api/auth?cwd=${encodeURIComponent(cwd)}`).then((r) => asJson<AuthOptions>(r));

// Open (or raise) a WezTerm window attached to a herdr session on the machine purrbot runs on: no command to type.
// "raised" = a window already held it, "opened" = a new window, "failed" = WezTerm could not start.
export const showHerdr = (hsession: string, workspace?: string, pane?: string) =>
  fetch("/api/herdr/show", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ hsession, workspace, pane }),
  }).then((r) => asJson<{ hsession: string; how: "raised" | "opened" | "failed" }>(r));
export type HerdrAgent = { sessionId: string; pane: string; hsession?: string; status: string; title: string; name?: string; cwd?: string; workspace?: string; branch?: string };
// Close these sessions' herdr panes so they continue here (panes still working are skipped)
export const moveFromHerdr = (sessionIds: string[]) =>
  fetch("/api/herdr/move", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ sessionIds, workspace: localStorage.getItem("purrbot-workspace") ?? undefined }),
  }).then((r) =>
    asJson<{
      moved: { sessionId: string; pane: string; hsession: string }[];
      skipped: { sessionId: string; reason: string }[];
      filed: { sessionId: string; workspace: string; bot: string; name: string }[];
    }>(r),
  );
// File a session under its team bot (same id; the team workspace then lists it and uses the bot's soul/model/token)
export const fileSession = (id: string) =>
  fetch(`/api/sessions/${id}/file`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ workspace: localStorage.getItem("purrbot-workspace") ?? undefined }),
  }).then((r) => asJson<{ workspace: string; bot: string; name: string }>(r));
// Fork a session: a copy with a new id that continues here, even when the original is locked elsewhere
export const forkSessionApi = (id: string) =>
  fetch(`/api/sessions/${id}/fork`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).then((r) =>
    asJson<{ sessionId: string; cwd: string | null }>(r),
  );
/** who is waiting and in which folder (the bell names a brand-new session by its bot, not its id) */
export const getWaitingInfo = () => fetch("/api/approvals").then((r) => asJson<{ session: string | null; cwd?: string; tool: string }[]>(r));
export const getWaiting = () => fetch("/api/approvals").then((r) => asJson<{ session: string | null }[]>(r)).then((a) => [...new Set(a.map((x) => x.session).filter((x): x is string => Boolean(x)))]);
// typed end to end: the answer type comes from the server route (lib/eden.ts), not from a copy here
export const getWorking = () => ok(api.api.working.get());
export const getHerdr = () => fetch("/api/herdr").then((r) => asJson<HerdrAgent[]>(r));

export type Writer = { by: "chat" | "terminal" | "herdr"; pane?: string } | null;
export const getWriter = (id: string) => fetch(`/api/sessions/${id}/writer`).then((r) => asJson<{ writer: Writer }>(r)).then((x) => x.writer);
export const sendToLive = (id: string, text: string) =>
  fetch(`/api/sessions/${id}/send`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text }) }).then(
    (r) => asJson<{ sent: boolean; to: string }>(r),
  );

export type Attachment = { path: string; mediaType: string; name: string; size: number };
export const upload = (file: File) =>
  fetch(`/api/upload?name=${encodeURIComponent(file.name || "pasted.png")}&type=${encodeURIComponent(file.type || "application/octet-stream")}`, {
    method: "POST",
    body: file,
  }).then((r) => asJson<Attachment>(r));

export type TeamMember = {
  name: string;
  role?: string;
  lead: boolean;
  body: string | null;
  machine: string | null;
  local: boolean;
  exists: boolean;
  token: string | null;
};
export type Team = { name: string; file: string; purpose?: string; repo?: string; lead?: string; members: TeamMember[] };
export const getTeams = () => fetch("/api/teams").then((r) => asJson<{ charter: string; host: string; teams: Team[]; error?: string }>(r));

export type WsBot = {
  id: string;
  name: string;
  title?: string;
  team?: string;
  chief?: boolean;
  soul?: string;
  model?: string;
  cwd: string;
  token?: string;
  machine?: string | null;
  aliases?: string[];
  mainSession?: string;
  session?: string; // herdr session the charter puts it in
  sleep?: Sleep; // how it lives between messages, from its team file (keep.ts)
  quietMin?: number;
};
export type Workspace = {
  id: string;
  name: string;
  kind: "team";
  source: { type: "fleet" | "charter" | "openbot" | "manual"; path: string };
  importedAt: string;
  teams: { name: string; brief?: string }[];
  bots: WsBot[];
};
export type WorkspaceItem = { id: string; name: string; kind: "local" | "team"; source?: { type: string; path: string }; bots?: number };
export const getWorkspaces = () => fetch("/api/workspaces").then((r) => asJson<WorkspaceItem[]>(r));
export const getWorkspace = (id: string) => fetch(`/api/workspaces/${id}`).then((r) => asJson<Workspace>(r));
export const importWorkspace = (b: { type: "fleet" | "charter" | "openbot"; path: string; name?: string; save: boolean; team?: string }) =>
  fetch("/api/workspaces/import", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }).then((r) =>
    asJson<Workspace>(r),
  );
// the team check of a file before it is imported (team-check.ts)
export type TeamCheck = { type: "fleet" | "openbot" | null; path: string; from?: string; bots: number; teams: number; lines: { level: "error" | "warning"; where: string; text: string }[]; ok: boolean };
export const checkTeam = (path: string) =>
  fetch("/api/workspaces/check", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ path }) }).then((r) => asJson<TeamCheck>(r));
export const deleteWorkspace = (id: string) => fetch(`/api/workspaces/${id}`, { method: "DELETE" }).then((r) => asJson<{ ok: boolean }>(r));

export type Config = {
  claudePath?: string;
  defaultModel?: string;
  defaultAuth?: string;
  defaultArgs?: string;
  defaultPermission?: Permission;
  charterPath?: string;
  teamFilePath?: string;
  orphanSeconds?: number;
  engine?: "pool" | "oneshot" | "cli" | "omp";
  providers?: Provider[];
};
export type Provider = { id: string; name: string; baseUrl: string; keyRef: string; models?: { default?: string; opus?: string; sonnet?: string; haiku?: string } };
export const getConfig = () => fetch("/api/config").then((r) => asJson<Config>(r));
export const putConfig = (c: Config) =>
  fetch("/api/config", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(c) }).then((r) => asJson<Config>(r));

// The plugin library (plugin-manager.ts, plugins/README.md): MQTT, the Cloudflare tunnel and any other plugin folder,
// each its own process while it is on. A "pass" field holds the NAME of a pass entry, never a secret.
export type PluginField = { key: string; label: string; type: "text" | "pass"; placeholder?: string; note?: string };
export type PluginAction = { id: string; label: string; note?: string };
export type PluginStatus = {
  state: "off" | "starting" | "on" | "error";
  summary?: string;
  url?: string;
  error?: string;
  facts?: { label: string; value: string }[];
  copy?: string;
  actions?: string[];
};
export type PluginInfo = {
  id: string;
  name: string;
  version?: string;
  description?: string;
  warning?: string;
  fields: PluginField[];
  actions: PluginAction[];
  from: "library" | "home" | "missing";
  dir: string | null;
  on: boolean;
  settings: Record<string, string>;
  status: PluginStatus;
  log: string[];
  since: number | null;
};
export type PluginLibrary = { plugins: PluginInfo[]; dirs: string[]; machine?: string };
export const getPlugins = () => fetch("/api/plugin-library").then((r) => asJson<PluginLibrary>(r));
export const setPlugin = (id: string, body: { on?: boolean; settings?: Record<string, string> }) =>
  fetch(`/api/plugin-library/${id}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => asJson<PluginInfo>(r));
export const runPluginAction = (id: string, action: string) =>
  fetch(`/api/plugin-library/${id}/action/${action}`, { method: "POST" }).then((r) => asJson<{ ok: boolean; message: string }>(r));

// Orchestra: a bot's main + worktree sessions, ⌘J send, make main
export type OrchNode = { cwd: string; main: boolean; branch: string | null; sessions: { id: string; title: string; at: number; writer: Writer }[] };
export const getTree = (ws: string, bot: string) =>
  fetch(`/api/orchestra/tree?ws=${encodeURIComponent(ws)}&bot=${encodeURIComponent(bot)}`).then((r) => asJson<{ main: string | null; nodes: OrchNode[] }>(r));
export const sendOrchestra = (b: { ws: string; bot: string; to: string; text: string }) =>
  fetch("/api/orchestra/send", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }).then((r) =>
    asJson<{ sent: { session: string; branch: string | null; how: "turn" | "live" | "busy" | "error"; note?: string }[] }>(r),
  );
export const setMainSession = (ws: string, bot: string, session: string | null) =>
  fetch(`/api/workspaces/${ws}/bots/${bot}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ mainSession: session }) }).then((r) => asJson<unknown>(r));

// herdr: show a live session in WezTerm, or fork it into a new herdr workspace and show that
export const openInHerdr = (id: string) =>
  fetch(`/api/sessions/${id}/open-herdr`, { method: "POST" }).then((r) => asJson<{ hsession: string; workspace?: string }>(r));
// Summon: the SAME session moves into a persistent herdr pane (claude --resume <id>), or comes to the front if it is there
export const summonToHerdr = (id: string) =>
  fetch(`/api/sessions/${id}/summon`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).then((r) =>
    asJson<{ summoned: "new" | "already"; hsession: string; workspace?: string; pane: string }>(r),
  );
// How a session lives between messages (keep.ts): ad hoc (wakes per message), short (warm a few minutes after each
// answer), long run (awake in herdr, woken again after a restart)
export type Sleep = "adhoc" | "short" | "longrun";
export type KeepView = {
  sleep: Sleep;
  chosen: Sleep | null;
  fallback: Sleep;
  keep: { sleep: Sleep; quietMin?: number; state?: "awake" | "waking" | "stopped" | "failed" | "slept"; note?: string; hsession?: string; pane?: string; at?: string } | null;
  live: { hsession: string; pane: string; status: string } | null;
  // the folder is a team member: its team file's sleep is the fallback, and a long-run member's keeper entry
  team?: { workspace: string; name: string; member: string; sleep: Sleep | null; keep: KeepView["keep"] } | null;
};
export const getKeep = (id: string, cwd?: string | null) =>
  fetch(`/api/sessions/${id}/keep${cwd ? `?cwd=${encodeURIComponent(cwd)}` : ""}`).then((r) => asJson<KeepView>(r));
export const setKeepApi = (id: string, b: { sleep: Sleep | null; quietMin?: number; cwd?: string | null }) =>
  fetch(`/api/sessions/${id}/keep`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }).then((r) => asJson<KeepView>(r));
export const forkToHerdr = (id: string) =>
  fetch(`/api/sessions/${id}/fork-herdr`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).then((r) =>
    asJson<{ sessionId: string; hsession: string; workspace: string; pane: string }>(r),
  );
