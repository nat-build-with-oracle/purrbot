// Client for the purrbot server (server/app.ts). Typed end to end: every call goes through the Eden treaty client
// (lib/eden.ts), so its params, body and answer types come from the server's own route schemas. The API types below
// are the server's models (server/models/*.ts), imported as types only: no server code reaches the web bundle.
import type { UnwrapSchema } from "elysia";
import { api, ok } from "./eden";
import type { HistoryMessage } from "../../../server/models/sessions";
import type { TurnRequest, TurnEvent, UploadedFile } from "../../../server/models/chat";
import type { PluginLibrary as PluginLibrarySchema, PluginField as PluginFieldSchema, PluginActionDef, PluginStatus as PluginStatusSchema } from "../../../server/models/plugins";

export type { Session as SessionInfo, SessionTableRow, SessionTableSnapshot, Block, HistoryMessage, Writer, KeepView } from "../../../server/models/sessions";
export type { TurnEvent, TurnBlock } from "../../../server/models/chat";
export type { UploadedFile as Attachment } from "../../../server/models/chat";
export type { Config, Provider, Prefs, AuthOptions, ModelOption, EngineView } from "../../../server/models/config";
// GET /api/brain answers BrainInfo (the status plus the notes a rebuild would add); PUT answers the plain status
export type { BrainInfo as BrainStatus, BrainBuildEvent } from "../../../server/models/brain";
export type { HerdrAgent } from "../../../server/models/herdr";
export type { WsBot, Workspace, WorkspaceItem, Team, TeamMember, TeamCheck } from "../../../server/models/team";
export type { OrchestraNode as OrchNode } from "../../../server/models/orchestra";
export type { PluginView as PluginInfo } from "../../../server/models/plugins";
export type PluginLibrary = UnwrapSchema<typeof PluginLibrarySchema>;
export type PluginField = UnwrapSchema<typeof PluginFieldSchema>;
export type PluginAction = UnwrapSchema<typeof PluginActionDef>;
export type PluginStatus = UnwrapSchema<typeof PluginStatusSchema>;

// The values the UI offers for two string fields the server takes as plain strings (it checks them itself).
export type Permission = "default" | "acceptEdits" | "bypassPermissions";
// How a session lives between messages (keep.ts): ad hoc (wakes per message), short (warm a few minutes after each
// answer), long run (awake in herdr, woken again after a restart)
export type Sleep = "adhoc" | "short" | "longrun";

// the web's own workspace choice, sent with the calls that file a session under a team bot
const currentWorkspace = () => localStorage.getItem("purrbot-workspace") ?? undefined;

export const listSessions = (limit = 200) => ok(api.api.sessions.get({ query: { limit } }));
// the Sessions page: every session with whose it is and its project / folder (server/sessions/table.ts)
// refresh: wait for a fresh read; without it the server answers from its snapshot at once (refreshing: true when stale)
export const listSessionTable = (refresh = false) => ok(api.api.sessions.table.get({ query: refresh ? { refresh: "1" } : {} }));

// The last transcripts this page loaded, so a chat opens at once from what is here and the fresh load replaces it
// (Nat 2026-12-16). In memory only, a few sessions; the Sessions page warms it when a row is pointed at.
const HISTORY_KEPT = 24;
const historyCache = new Map<string, HistoryMessage[]>();
const keepHistory = (id: string, msgs: HistoryMessage[]) => {
  historyCache.delete(id);
  historyCache.set(id, msgs);
  if (historyCache.size > HISTORY_KEPT) historyCache.delete(historyCache.keys().next().value!);
  return msgs;
};
export const cachedHistory = (id: string): HistoryMessage[] | undefined => historyCache.get(id);
export const loadSession = (id: string) => ok(api.api.sessions({ id }).get()).then((m) => keepHistory(id, m));
// a row pointed at: load it once in the background so a click opens it at once
const prefetching = new Set<string>();
export const prefetchSession = (id: string) => {
  if (historyCache.has(id) || prefetching.has(id)) return;
  prefetching.add(id);
  void loadSession(id)
    .catch(() => {})
    .finally(() => prefetching.delete(id));
};
// the live mirror's load: null when the transcript has not changed since this page's last load (server answers 304).
// Stays fetch: Eden has no way to send If-None-Match per call and read the etag back. Typed with the server's model.
const seenVersion = new Map<string, string>();
export const loadSessionIfChanged = async (id: string): Promise<HistoryMessage[] | null> => {
  const seen = seenVersion.get(id);
  const r = await fetch(`/api/sessions/${id}`, seen ? { headers: { "if-none-match": seen } } : undefined);
  if (r.status === 304) return null;
  const body = await r.json();
  if (!r.ok) throw new Error(body?.error ?? `HTTP ${r.status}`);
  const v = r.headers.get("etag");
  if (v) seenVersion.set(id, v);
  return body as HistoryMessage[];
};

// Stays fetch: the answer is an NDJSON stream read line by line as it arrives (one TurnEvent per line).
export async function runTurn(body: TurnRequest, onEvent: (e: TurnEvent) => void, signal: AbortSignal) {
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

export const getModels = (cwd: string, auth: string) => ok(api.api.models.get({ query: { cwd, auth } }));
export const getOmpModels = () => ok(api.api.omp.models.get());
// the engines a turn can run on (built in, then engine plugins), and an engine plugin's own models (provider/id)
export const getEngines = () => ok(api.api.engines.get());
export const getEngineModels = (id: string) => ok(api.api.engines({ id }).models.get());
export const getPrefs = () => ok(api.api.prefs.get());
export const putPrefs = (p: Parameters<typeof api.api.prefs.put>[0]) => ok(api.api.prefs.put(p));

export const getBrain = (cwd: string) => ok(api.api.brain.get({ query: { cwd } }));
export const setBrain = (cwd: string, on: boolean) => ok(api.api.brain.put({ cwd, on }));
export const buildBrain = (b: { cwd: string; name?: string; title?: string; model?: string; workspace?: string }) => ok(api.api.brain.build.post(b));
// Stop a running chat turn (leaving the page does not stop it; this does)
export const stopTurn = (b: { turnId?: string; sessionId?: string | null }) => ok(api.api.turn.stop.post(b));
export const answerApproval = (id: string, allow: boolean, always = false) => ok(api.api.approvals({ id }).post({ allow, always }));
export const getApprovals = (session: string) => ok(api.api.approvals.get({ query: { session } }));
export const getAuth = (cwd: string) => ok(api.api.auth.get({ query: { cwd } }));

// Open (or raise) a WezTerm window attached to a herdr session on the machine purrbot runs on: no command to type.
// "raised" = a window already held it, "opened" = a new window, "failed" = WezTerm could not start.
export const showHerdr = (hsession: string, workspace?: string, pane?: string) => ok(api.api.herdr.show.post({ hsession, workspace, pane }));
// Close these sessions' herdr panes so they continue here (panes still working are skipped)
export const moveFromHerdr = (sessionIds: string[]) => ok(api.api.herdr.move.post({ sessionIds, workspace: currentWorkspace() }));
// File a session under its team bot (same id; the team workspace then lists it and uses the bot's soul/model/token)
export const fileSession = (id: string) => ok(api.api.sessions({ id }).file.post({ workspace: currentWorkspace() }));
// Fork a session: a copy with a new id that continues here, even when the original is locked elsewhere
export const forkSessionApi = (id: string) => ok(api.api.sessions({ id }).fork.post({ origin: "human", via: "web" }));
/** who is waiting and in which folder (the bell names a brand-new session by its bot, not its id) */
export const getWaitingInfo = () => ok(api.api.approvals.get());
export const getWaiting = () => getWaitingInfo().then((a) => [...new Set(a.map((x) => x.session).filter((x): x is string => Boolean(x)))]);
export const getWorking = () => ok(api.api.working.get());
export const getHerdr = () => ok(api.api.herdr.get());

export const getWriter = (id: string) => ok(api.api.sessions({ id }).writer.get()).then((x) => x.writer);
export const sendToLive = (id: string, text: string) => ok(api.api.sessions({ id }).send.post({ text, origin: "human", via: "web" }));

// Stays fetch: the server reads the raw file as the body (with ?name=&type=); Eden would send a File as JSON or a form.
export const upload = async (file: File): Promise<UploadedFile> => {
  const r = await fetch(`/api/upload?name=${encodeURIComponent(file.name || "pasted.png")}&type=${encodeURIComponent(file.type || "application/octet-stream")}`, {
    method: "POST",
    body: file,
  });
  const body = await r.json();
  if (!r.ok) throw new Error(body?.error ?? `HTTP ${r.status}`);
  return body as UploadedFile;
};

export const getTeams = () => ok(api.api.teams.get());

export const getWorkspaces = () => ok(api.api.workspaces.get());
export const getWorkspace = (id: string) => ok(api.api.workspaces({ ws: id }).get());
export const importWorkspace = (b: { type: "fleet" | "charter" | "openbot"; path: string; name?: string; save: boolean; team?: string }) =>
  ok(api.api.workspaces.import.post(b));
// the team check of a file before it is imported (team-check.ts)
export const checkTeam = (path: string) => ok(api.api.workspaces.check.post({ path }));
export const deleteWorkspace = (id: string) => ok(api.api.workspaces({ ws: id }).delete());

export const getConfig = () => ok(api.api.config.get());
export const putConfig = (c: Parameters<typeof api.api.config.put>[0]) => ok(api.api.config.put(c));

// The plugin library (plugin-manager.ts, plugins/README.md): MQTT, the Cloudflare tunnel and any other plugin folder,
// each its own process while it is on. A "pass" field holds the NAME of a pass entry, never a secret.
export const getPlugins = () => ok(api.api["plugin-library"].get());
export const setPlugin = (id: string, body: { on?: boolean; settings?: Record<string, string> }) => ok(api.api["plugin-library"]({ id }).put(body));
export const runPluginAction = (id: string, action: string) => ok(api.api["plugin-library"]({ id }).action({ action }).post());

// Orchestra: a bot's main + worktree sessions, ⌘J send, make main
export const getTree = (ws: string, bot: string) => ok(api.api.orchestra.tree.get({ query: { ws, bot } }));
export const sendOrchestra = (b: { ws: string; bot: string; to: string; text: string }) => ok(api.api.orchestra.send.post(b));
export const setMainSession = (ws: string, bot: string, session: string | null) => ok(api.api.workspaces({ ws }).bots({ bot }).put({ mainSession: session }));

// herdr: show a live session in WezTerm, or fork it into a new herdr workspace and show that
export const openInHerdr = (id: string) => ok(api.api.sessions({ id })["open-herdr"].post());
// Summon: the SAME session moves into a persistent herdr pane (claude --resume <id>), or comes to the front if it is there
export const summonToHerdr = (id: string) => ok(api.api.sessions({ id }).summon.post({}));
export const getKeep = (id: string, cwd?: string | null) => ok(api.api.sessions({ id }).keep.get({ query: { cwd: cwd || undefined } }));
export const setKeepApi = (id: string, b: { sleep: Sleep | null; quietMin?: number; cwd?: string | null }) => ok(api.api.sessions({ id }).keep.post(b));
export const forkToHerdr = (id: string) => ok(api.api.sessions({ id })["fork-herdr"].post({ origin: "human", via: "web" }));
