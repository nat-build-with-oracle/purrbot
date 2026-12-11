// purrbot server: plain HTTP on 127.0.0.1.
//   GET  /api/sessions          -> listSessions()            (load: pick a session)
//   GET  /api/sessions/:id      -> getSessionMessages()      (load: its history)
//   POST /api/turn              -> query() one turn, NDJSON  (start a new session, or resume one)
//   GET  /api/info              -> server facts for the footer
//   GET  /api/peers             -> the other purrbots on the tailnet (tailnet.ts; the hosted Connect page)
//   WS   /api/term?session=&cwd= -> Terminal view: `claude --resume <id>` in a PTY (terminals.ts)
// One query() per turn: start = no resume, continue = resume: sessionId. No background sessions.
import { githubUrls } from "./github";
import { logProof, readProofs, runProof, sessionsStartedFor, turnProof } from "./proof";
import { isRemote, pairGate, pairLink, pairQrSvg, pairToken } from "./pair";
import { loadRecall, saveRecall } from "./brain";
import { machines, paneText, peerMachines, peerPaneText } from "./machines";
import { tailnetPeers } from "./tailnet";
import { existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, closeSync, realpathSync, renameSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import type { Server } from "bun";
import { homedir, userInfo } from "node:os";
import { join } from "node:path";
import { forkSession, getSessionMessages, listSessions, query, renameSession, tagSession, type SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { listWithoutProbes } from "./probe-sessions";
import { fillCwd } from "./session-cwd";
import { claudeFile, recordSession, subNote, turnHome } from "./session-home";
import { ghqRepos, warmRepos } from "./repos";
import { approvalHook, closeWarm, isWarm, openWarm, parkWarm, poolLog, poolStatus, releaseWarm, takeWarm, warmTurn, type Warm } from "./pool";
import { parseArgs } from "./cli";
import { brainBuild, brainGraph, brainNode, brainSearch, brainOverview, brainPending, brainStatus, type Recall, recallPrompt, setBrainOn } from "./brain";
import { configFile, readConfig, writeConfig } from "./config";
import { dataDir } from "./datadir";
import { debugStream, dlog, envNames, otelEnv, otelIngest, traced } from "./debug";
import { authOptions, envFor, herdrEnv, machineName, paneAuthPrefix, paneResume, parseAuth } from "./env";
import { pluginAction, PluginError, pluginDirs, pluginViews, setPlugin, startPlugins } from "./plugin-manager";
import { botKeyOf } from "./web/src/bots";
import { addReport, botTree, deliverToSession, findBot, sendTo, startSync, syncReport, syncs, type SyncDeps } from "./orchestra";
import { cliTurn } from "./cli-claude";
import { ompAcpTurn, ompWarm } from "./omp-acp";
import { listOmpSessions, ompBin, ompHistory, ompModels, ompSessionFile, ompTurn } from "./omp";
import { createRoom, createTask, dataMap, exportData, importData, getRoom, getTask, listRooms, listTasks, postToRoom, runTask, settleTasks, taskStats, updateRoom, updateTask, type BotTurn } from "./rooms";
import { listAgents } from "./agents";
import { listSpaces } from "./spaces";
import { cachedRead, ensureHerdrSession, isFresh, paneIn, herdrAgents, invalidateHerdrCache, herdrAgentsAsync, herdrWaiting, herdrArgs, herdrLayout, herdrMap, herdrSessions, moveFromHerdr, nativeTargets, PANE, runInHerdr, runInPane, showInWezterm, spaceLabel } from "./herdr";
import { clearIcon, identityOf, serveIcon, setIcon } from "./identity";
import { readTeams, type Member } from "./teams";
import { callPlugin, listPlugins } from "./plugins";
import { audit, bodyOf, isAction, readAudit, whoIs } from "./audit";
import { charterAddMember, type NewMember } from "./charter-write";
import { engineFor, engineOfSleep, herdrGeneration, keepOf, memberKey, readKeep, setKeep, SLEEPS, startKeeper, type Keep, type Sleep } from "./keep";
const HOST_NAME = (process.env.PURRBOT_MACHINE || (await import("os")).hostname().split(".")[0]).toLowerCase();

// where a folder stands in git: its branch (null = not a git repo, "detached" = no branch) and its worktree (null = the
// main checkout). Every card and row shows it (Nat 2026-11-29: "all should show branch + wt ws"). Cached 30 s.
const whereCache = new Map<string, { at: number; v: { git: boolean; branch: string | null; worktree: string | null } }>();
function gitWhere(cwd: string) {
  const c = whereCache.get(cwd);
  if (c && Date.now() - c.at < 30_000) return c.v;
  const r = Bun.spawnSync(["git", "-C", cwd, "rev-parse", "--abbrev-ref", "HEAD", "--git-dir", "--git-common-dir", "--show-toplevel"], { stdout: "pipe", stderr: "pipe", timeout: 3000 });
  const [head, gitDir, common, top] = r.stdout.toString().trim().split("\n");
  const v = r.exitCode !== 0 || !top
    ? { git: false, branch: null, worktree: null }
    : { git: true, branch: head === "HEAD" ? "detached" : head, worktree: gitDir !== common ? top.split("/").pop() ?? null : null };
  whereCache.set(cwd, { at: Date.now(), v });
  return v;
}
import { addExistingBot, botForPath, createBot, createWorkspace, deleteWorkspace, getWorkspace, importWorkspace, listWorkspaces, longRunMembers, memberIn, resetPurrbot, sessionTag, updateBot, type WsBot } from "./workspaces";
import { readPrefs, writePrefs } from "./prefs";
import { contentFor, saveUpload } from "./uploads";
import { checkTeamFile } from "./team-check";
import { endAll, type TermSocketData, termHandlers, termRunning, termStatus, termType } from "./terminals";

const HOST = "127.0.0.1";
const DEFAULT_PORT = 4747;
const PORT = Number(process.env.PURRBOT_PORT ?? DEFAULT_PORT);
// package.json's version, in /api/info: `purrbot status` and `purrbot doctor` compare it with the CLI's own
const VERSION = (JSON.parse(readFileSync(join(import.meta.dir, "package.json"), "utf8")) as { version?: string }).version ?? null;
// herdr-sleep / herdr-room: on PATH, else the user's own ~/.local/bin. Not purrbot's HOME: a purrbot with its own
// HOME (a demo) has no ~/.local/bin, and Open failed with ENOENT (found 2026-11-29 on the demo instance).
function fleetTool(name: string): string {
  return Bun.which(name) ?? join(userInfo().homedir, ".local", "bin", name);
}

const PUBLIC = join(import.meta.dir, "dist");
// One Claude Code for both views: PURRBOT_CLAUDE, else the `claude` installed on this computer
// (the one the user signed in to). The SDK's bundled binary is only the last resort.
// Settings > Claude Code path wins, then PURRBOT_CLAUDE, then `claude` on PATH. Read per use, so a change applies
// to the next turn or terminal without a restart.
let CLAUDE: string | undefined;
let CLAUDE_VERSION: string | null = null;
function refreshClaude() {
  CLAUDE = readConfig().claudePath || process.env.PURRBOT_CLAUDE || Bun.which("claude") || undefined;
  CLAUDE_VERSION = CLAUDE ? Bun.spawnSync([CLAUDE, "--version"], { stdout: "pipe" }).stdout.toString().trim().split(" ")[0] : null;
}

type Block = { type: string; text?: string; name?: string; input?: unknown; content?: unknown; thinking?: string; id?: string; tool_use_id?: string; is_error?: boolean };

// Turn an Anthropic message body into small blocks the page can draw.
function blocks(message: unknown): Block[] {
  const content = (message as { content?: unknown })?.content;
  if (typeof content === "string") return [{ type: "text", text: content }];
  if (!Array.isArray(content)) return [];
  return content.map((b: Block) => {
    if (b.type === "text") return { type: "text", text: b.text };
    if (b.type === "thinking") return { type: "thinking", text: b.thinking };
    if (b.type === "tool_use") return { type: "tool_use", id: b.id, name: b.name, input: b.input };
    if (b.type === "image") return imageBlock(b as unknown as { source?: { type?: string; media_type?: string; data?: string } });
    if (b.type === "tool_result") {
      const c = b.content;
      const images = Array.isArray(c) ? c.filter((x: Block) => x.type === "image").map((x) => imageBlock(x as never)).filter((x) => x.src) : [];
      const text = typeof c === "string" ? c : Array.isArray(c) ? c.map((x: Block) => x.text ?? "").join("\n") : "";
      return { type: "tool_result", toolUseId: b.tool_use_id, isError: Boolean(b.is_error), text: text.slice(0, 4000), images };
    }
    return { type: b.type };
  });
}

// An image block for the page: a data URL when small enough to inline (4 MB of base64), else a note.
function imageBlock(b: { source?: { type?: string; media_type?: string; data?: string } }) {
  const src = b.source;
  if (src?.type === "base64" && src.data && src.data.length < 4 * 1024 * 1024)
    return { type: "image", src: `data:${src.media_type ?? "image/png"};base64,${src.data}` };
  return { type: "image", src: null, note: src?.type === "base64" ? "image too large to show" : "image" };
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function expandDir(dir: string | undefined): string {
  const d = (dir ?? "").trim() || homedir();
  return d.startsWith("~") ? join(homedir(), d.slice(1)) : d;
}

// The model of anything purrbot starts on Claude (Nat 2026-12-07: "never start with fable"). Left to Claude Code, it
// comes from the resumed session's last model (measured: a session made on haiku resumed on haiku, settings saying
// sonnet), else the machine's settings, else Claude Code's own default, which Anthropic moves (v2.1.337 already
// advertises Fable 5.2 when it starts). So purrbot names it: Fable only when someone chose it in purrbot (this turn,
// the folder's pick in the composer, the bot's model, Settings > Default model); else the machine's own
// ~/.claude/settings.json model unless that is Fable (a /model left there by anyone), else sonnet (what Claude Code's
// default gave on agentbox, 2026-12-07). "default" is never a choice here: it is Claude Code deciding.
export const isFable = (m: string | null | undefined) => Boolean(m && /fable/i.test(m));
const claudeName = (m: string | null | undefined) => Boolean(m && m !== "default" && /^(claude-|fable|opus|sonnet|haiku|best|opusplan)/i.test(m));
// the composer's per-bot model key (web/src/bots.ts botKeyOf): an oracle by its folder name, else the repo of a worktree
const prefKeyOf = (cwd: string) => {
  // an owner folder right under github.com (nat-build-with-oracle) is an org, not an oracle (web/src/bots.ts)
  const parts = cwd.split("/");
  const seg = parts.find((x, i) => /^[A-Za-z0-9._-]+-oracle$/.test(x) && !(i > 0 && /^[^.][^/]*\.[A-Za-z]{2,}$/.test(parts[i - 1])));
  if (seg) return `oracle:${seg}`;
  return cwd.match(/^(.*\/\.herdr\/worktrees\/[^/]+)\//)?.[1] ?? cwd.match(/^(.*?)\/(?:wt|\.claude\/worktrees)\//)?.[1] ?? cwd;
};
let settingsModel = { at: 0, v: null as string | null };
function machineModel(): string | null {
  if (Date.now() - settingsModel.at < 30_000) return settingsModel.v;
  let v: string | null = null;
  try {
    v = (JSON.parse(readFileSync(join(homedir(), ".claude", "settings.json"), "utf8")) as { model?: string }).model ?? null;
  } catch {}
  settingsModel = { at: Date.now(), v };
  return v;
}
// `chosen`: this turn's own model, when it has one
export function startModel(cwd: string, chosen?: string | null): string {
  const picked = [chosen, readPrefs().model?.[prefKeyOf(cwd)], botForPath(cwd)?.bot.model, readConfig().defaultModel].find(claudeName);
  if (picked) return picked;
  const m = machineModel();
  if (claudeName(m) && !isFable(m)) return m!;
  if (isFable(m)) dlog("model.fable-skipped", null, { cwd, from: "~/.claude/settings.json", model: m });
  return "sonnet";
}
// what to add to `claude [--resume <id>]` in a herdr pane, so the model is purrbot's choice:
// - under a provider (the folder's or the member's credentials): as before, " --model default" (the provider's own) when
//   the session last answered on another model
// - on Claude: a session keeps the Claude model it last used, unless that is Fable nobody chose in purrbot; a new
//   session, or one coming from another provider, gets startModel(). A Claude token in the prefix means Claude for
//   sure; with no prefix the pane's own env (its .envrc) decides, so the flag is added only when it has no gateway.
export const paneModel = (cwd: string, id: string | null | undefined, memberToken?: string | null) => {
  const auth = (memberToken ? `token:${memberToken}` : undefined) ?? readPrefs().auth?.[cwd] ?? readConfig().defaultAuth ?? "";
  const last = id ? lastModel(cwd, id) : null;
  if (auth.startsWith("provider:")) return last && !/^claude-/.test(last) ? " --model default" : "";
  if (last && /^claude-/.test(last) && (!isFable(last) || isFable(startModel(cwd)))) return "";
  const m = startModel(cwd).replace(/[^\w.:\[\]-]/g, "");
  return auth.startsWith("token:") ? ` --model ${m}` : ` $([ -z "$ANTHROPIC_BASE_URL" ] && echo --model ${m})`;
};

// how much context a session's last answer carried (input + cache read + cache written), from its transcript
export function lastContext(cwd: string, sessionId: string): number | null {
  if (!/^[0-9a-f-]{36}$/.test(sessionId)) return null;
  const f = claudeFile(cwd, sessionId);
  if (!existsSync(f)) return null;
  const lines = readFileSync(f, "utf8").slice(-400_000).split("\n").reverse();
  for (const l of lines) {
    if (!l.includes('"usage"')) continue;
    try {
      const u = JSON.parse(l)?.message?.usage;
      if (u && typeof u.input_tokens === "number") return u.input_tokens + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
    } catch {}
  }
  return null;
}

// the model a session's last answer came from (its transcript in ~/.claude/projects), or null when it never answered.
// The last 200 KB usually holds it; a session that ends in one big tool result may not, so then the whole file is read
// (null from the tail alone would make purrbot pick a model for a session that already has one).
export function lastModel(cwd: string, sessionId: string): string | null {
  if (!/^[0-9a-f-]{36}$/.test(sessionId)) return null;
  const f = claudeFile(cwd, sessionId);
  if (!existsSync(f)) return null;
  const text = readFileSync(f, "utf8");
  const lastIn = (s: string) => [...s.matchAll(/"model":"([^"]+)"/g)].map((m) => m[1]).filter((m) => m !== "<synthetic>").at(-1) ?? null;
  return lastIn(text.slice(-200_000)) ?? (text.length > 200_000 ? lastIn(text) : null);
}

const probeState = { rowsPerChat: 1 }; // rows it took to reach a full page of real chats last time (probe-sessions.ts)
async function sessions(url: URL) {
  return traced("sessions()", {}, () => sessionsInner(url));
}
async function sessionsInner(url: URL) {
  const dir = url.searchParams.get("dir") || undefined;
  const limit = Number(url.searchParams.get("limit") ?? 50);
  // a folder's own list is as asked; the list across all folders leaves out the automated probe sessions (probe-sessions.ts).
  // Rows the SDK lists without a folder get the one their transcript holds (session-cwd.ts), before the probe check.
  const withCwd = <T extends { sessionId: string; cwd?: string | null }>(rows: T[]) => traced("fillCwd()", { rows: rows.length }, () => fillCwd(rows));
  const list = dir
    ? await traced("sdk.listSessions()", { dir, limit }, async () => withCwd(await listSessions({ dir: expandDir(dir), limit })))
    : await traced("sdk.listSessions()", { dir: "(all)", limit }, () => listWithoutProbes(limit, async (n) => withCwd(await listSessions({ limit: n })), probeState));
  // omp sessions live in their own store; merged in by time, marked engine: "omp"
  const omp = traced("omp.listSessions()", { dir: dir ?? "(all)" }, () => listOmpSessions(dir ? expandDir(dir) : undefined, limit));
  return json([...list, ...omp].sort((a, b) => b.lastModified - a.lastModified).slice(0, limit));
}

// The chat page mirrors a session a herdr pane writes every 2.5 s, and each load parsed the whole transcript again: a
// 16.7 MB one (laris-team, m5 2026-12-11) took 5.8 s, so loads overlapped, the server grew past 12 GB and every page
// waited ~10 s. A load is now kept per transcript (size + mtime): an unchanged file is answered from memory, and
// loads of the same version share one parse. The page sends the version back (If-None-Match) and gets 304.
const transcriptDir = () => join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"), "projects");
const transcriptPath = new Map<string, string>();
function findTranscript(id: string): string | null {
  const known = transcriptPath.get(id);
  if (known && existsSync(known)) return known;
  const root = transcriptDir();
  let dirs: string[] = [];
  try {
    dirs = readdirSync(root);
  } catch {
    return null;
  }
  for (const d of dirs) {
    const f = join(root, d, `${id}.jsonl`);
    if (existsSync(f)) return transcriptPath.set(id, f), f;
  }
  return null;
}
type Loaded = { version: string; out: Promise<unknown[]> };
const loaded = new Map<string, Loaded>(); // newest version per session only
const HISTORY_KEEP = 8; // sessions kept; the oldest goes first
async function parsedHistory(id: string): Promise<{ version: string | null; out: unknown[] }> {
  const f = findTranscript(id);
  const st = f ? statSync(f, { throwIfNoEntry: false }) : undefined;
  const version = st ? `${st.size}-${Math.floor(st.mtimeMs)}` : null;
  const hit = version ? loaded.get(id) : undefined;
  if (hit && hit.version === version) return { version, out: await hit.out };
  const out = traced("sdk.getSessionMessages()", { id }, () => getSessionMessages(id)).then((messages) =>
    messages.map((m) => ({ role: m.type, uuid: m.uuid, model: (m.message as { model?: string })?.model, blocks: blocks(m.message) })),
  );
  if (version) {
    loaded.delete(id);
    loaded.set(id, { version, out });
    while (loaded.size > HISTORY_KEEP) loaded.delete(loaded.keys().next().value!);
    out.catch(() => loaded.get(id)?.out === out && loaded.delete(id));
  }
  return { version, out: await out };
}

async function history(id: string, ifNoneMatch?: string | null) {
  const om = ompHistory(id);
  if (om) return json(om.map((m) => ({ role: m.type, uuid: m.uuid, model: m.message.model, blocks: blocks(m.message) })));
  const { version, out } = await parsedHistory(id);
  const recallVersion = loadRecall(id).length;
  const etag = version ? `"${version}-r${recallVersion}"` : null;
  if (etag && ifNoneMatch === etag) return new Response(null, { status: 304, headers: { etag } });
  const res0 = historyBody(id, out);
  if (etag) res0.headers.set("etag", etag);
  return res0;
}
function historyBody(id: string, out: unknown[]) {
  // put each saved recall back right after the user message it was made for (matched in order by its text)
  const recalls = loadRecall(id);
  if (recalls.length) {
    const textOf = (m: { role: string; blocks: { type: string; text?: string }[] }) => (m.role === "user" ? m.blocks.filter((b) => b.type === "text").map((b) => b.text ?? "").join(" ") : "");
    const res: unknown[] = [];
    let k = 0;
    for (const m of out as { role: string; blocks: { type: string; text?: string }[] }[]) {
      res.push(m);
      const r = recalls[k];
      if (r && r.prompt && textOf(m).includes(r.prompt.slice(0, 60))) res.push({ role: "recall", uuid: `recall-${k}`, blocks: [], recall: { ms: r.ms, hits: r.hits } }), k++;
    }
    return json(res);
  }
  return json(out);
}

// approvals waiting for the human: a tool call Claude Code wants to make, held until Allow / Deny (or 15 min)
// "Always allow <tool>" lasts for the SESSION, not just the turn it was clicked in (EP3 recording 2026-11-29: the next
// turn of the same session asked for Write again). Kept in memory: a server restart forgets it, as the card says.
const sessionAllow = new Map<string, Set<string>>();
type Approval = { id: string; session: string | null; cwd: string; tool: string; input: unknown; at: number; resolve: (a: { allow: boolean; always?: boolean; reason?: string }) => void };
const approvals = new Map<string, Approval>();
function newApproval(session: string | null, tool: string, input: unknown, cwd = ""): Approval {
  const ap = { id: crypto.randomUUID(), session, cwd, tool, input, at: Date.now(), resolve: () => {} } as Approval;
  approvals.set(ap.id, ap);
  return ap;
}
function waitApproval(ap: Approval, signal: AbortSignal) {
  return new Promise<{ allow: boolean; always?: boolean; reason?: string }>((resolve) => {
    const done = (a: { allow: boolean; always?: boolean; reason?: string }) => {
      clearTimeout(timer);
      approvals.delete(ap.id);
      resolve(a);
    };
    ap.resolve = done;
    const timer = setTimeout(() => done({ allow: false, reason: "No answer in 15 minutes." }), 15 * 60_000);
    signal.addEventListener("abort", () => done({ allow: false, reason: "The turn was stopped." }));
  });
}

// The folder's permission NOW (it may have changed since the turn started): Skip all set mid-turn takes effect
// at the next tool call, and cards already waiting in that folder are answered Allow at once.
const folderSkips = (cwd: string) => (readPrefs().perm?.[cwd] ?? readConfig().defaultPermission) === "bypassPermissions";
function settleSkipped() {
  for (const ap of approvals.values())
    if (ap.cwd && folderSkips(ap.cwd)) {
      dlog("approval.auto", ap.session, { approval: ap.id, tool: ap.tool, why: "folder is now Skip all" });
      ap.resolve({ allow: true });
    }
}

// running chat turns, by turn id and by session id: what Stop aborts
const turns = new Map<string, AbortController>();
// a running turn's approval handler, by turn id: the claude -p engine asks through mcp/approve.ts -> /api/approvals/ask
type CanUseFn = (tool: string, input: Record<string, unknown>, opts: { signal: AbortSignal; toolUseID?: string }) => Promise<{ behavior: string; updatedInput?: unknown; message?: string }>;
const turnAsk = new Map<string, { canUse: CanUseFn; signal: AbortSignal }>();

// one id per turn, fixed before the turn starts (so it can go into the turn's env)
const turnIds = new WeakMap<object, string>();
function turnIdOf(body: { turnId?: string }) {
  let t = turnIds.get(body);
  if (!t) turnIds.set(body, (t = typeof body.turnId === "string" && body.turnId ? body.turnId.slice(0, 64) : crypto.randomUUID()));
  return t;
}
// turn id -> session id, once the turn has started (for replyTo: {turn})
export const turnSession = new Map<string, string>();

async function turn(
  req: Request,
  body: {
    prompt?: string;
    cwd?: string;
    sessionId?: string;
    model?: string;
    auth?: string;
    args?: string;
    debug?: boolean;
    attachments?: { path: string; mediaType: string }[];
    workspace?: string;
    bot?: string;
    permissionMode?: string; // "default" (ask = deny for now) or "acceptEdits" (file edits inside cwd allowed)
    turnId?: string; // the browser's id for this turn, so Stop can find it before the session id exists
  },
) {
  const prompt = (body.prompt ?? "").trim();
  if (!prompt) return json({ error: "empty prompt" }, 400);
  const asked = expandDir(body.cwd);
  if (!existsSync(asked) || !statSync(asked).isDirectory()) return json({ error: `no such folder: ${asked}` }, 400);
  // a new session asked for a folder inside a repo starts at the repo's root, so its transcript sits with the repo's
  // other sessions in ~/.claude/projects (session-home.ts); the model is told the folder it was asked for
  const home = turnHome(asked, body.sessionId);
  const cwd = home.cwd;
  if (home.sub) dlog("turn.home", body.sessionId ?? null, { asked, cwd });

  // no credentials chosen: a charter member brings its own token (claude_token), as its herdr pane does
  if (!body.auth && body.workspace && body.bot) {
    const t = getWorkspace(body.workspace)?.bots.find((b) => b.id === body.bot)?.token;
    if (t) body.auth = `token:${t}`;
  }
  // still none (the CLI, a hub call): Settings' default credentials, as the web composer does. Without it a purrbot with
  // its own HOME answered "Not logged in · Please run /login" to `purrbot ask` (demo, 2026-11-29)
  if (!body.auth && readConfig().defaultAuth) body.auth = readConfig().defaultAuth;
  let env: Record<string, string>;
  let args: ReturnType<typeof parseArgs>;
  try {
    env = traced("envFor()", { cwd, auth: parseAuth(body.auth) }, () => envFor(cwd, parseAuth(body.auth)));
    args = traced("parseArgs()", { args: body.args ?? "" }, () => parseArgs(body.args));
  } catch (e) {
    return json({ error: (e as Error).message }, 400);
  }
  // a workspace bot brings its soul (appended to the system prompt) and its default model
  const wsBot = body.workspace && body.bot ? getWorkspace(body.workspace)?.bots.find((b) => b.id === body.bot) : undefined;
  // engine: "cli" (default, Nat 2026-11-29) runs plain `claude -p` (cli-claude.ts), one process per turn, approvals by
  // permission mode only; "pool" keeps this session's process warm for 5 min after the turn; "oneshot" = one SDK process
  // per turn. A debug turn always runs one-shot (its debug file belongs to one process).
  // which engine: the turn's own (tests, hub) > an omp session stays omp > the session's Sleep choice > the folder's
  // (prefs.engine) > Settings. Picked before the model: omp chooses its own model.
  const cfgEngine =
    (body as { engine?: string }).engine ??
    (body.sessionId && ompSessionFile(body.sessionId) ? "omp" : undefined) ??
    engineFor(body.sessionId) ?? // the session's Sleep choice (keep.ts): ad hoc = claude -p, short = the warm pool
    engineOfSleep((wsBot ?? memberIn(cwd)?.bot)?.sleep) ?? // else its team file's sleep: for the member in this folder
    readPrefs().engine?.[cwd] ??
    readConfig().engine ??
    "cli"; // plain `claude -p` per turn by default (Nat 2026-11-29: "default to claude -p"); the SDK pool is a choice
  const engine = cfgEngine === "omp" ? "omp" : cfgEngine === "cli" ? "cli" : cfgEngine === "oneshot" || body.debug ? "oneshot" : "pool";
  dlog("turn.engine", body.sessionId ?? null, { engine });
  let model = body.model || args.model || wsBot?.model;
  // with no model chosen, Claude Code resumes a session on the model its last answer used. A session that answered on
  // Z.ai (glm-5.4) and now runs on Claude failed with "There's an issue with the selected model (glm-5.4)" (fah-fun,
  // 2026-11-29), and the other way round would too. Pick the credentials' own default instead.
  // omp picks its own model, as before: it gets only a model chosen for this turn.
  const onClaude = engine !== "omp" && !env.ANTHROPIC_BASE_URL;
  if (!model && body.sessionId && engine !== "omp") {
    const last = lastModel(cwd, body.sessionId);
    // on Claude: a session that never answered, one from another provider, or one last answered by Fable nobody chose in
    // purrbot continues on the model purrbot names (startModel), never on Claude Code's own default (it could be Fable)
    if (onClaude && (!last || !/^claude-/.test(last) || (isFable(last) && !isFable(startModel(cwd))))) model = startModel(cwd);
    else if (last && !onClaude && /^claude-/.test(last)) model = env.ANTHROPIC_MODEL ?? "default";
    if (model) dlog("turn.model.reset", body.sessionId, { last, to: model, onClaude });
  }
  // a new session on Claude with nothing chosen, or "default" picked: purrbot names the model (Nat: "never start with fable")
  if (onClaude && ((!model && !body.sessionId) || model === "default")) model = startModel(cwd);
  if (body.sessionId) {
    const w = traced("sessionWriter()", { id: body.sessionId }, () => sessionWriter(body.sessionId!));
    if (w) dlog("lock.refused", body.sessionId, { want: "chat turn", writer: w });
    if (w) return json({ error: `this session is being written by ${w.by === "herdr" ? `herdr pane ${w.pane}` : w.by}`, writer: w }, 409);
  }
  // ask: every call that needs permission becomes an approval card the human answers (canUseTool);
  // acceptEdits: file edits in the folder pass; bypassPermissions: everything passes (Skip all)
  // no mode sent (CLI, another bot, hub): the folder's own choice (prefs.perm), then Settings, then ask
  const askedMode = body.permissionMode || readPrefs().perm?.[cwd] || readConfig().defaultPermission || "default";
  const permissionMode = askedMode === "acceptEdits" ? "acceptEdits" : askedMode === "bypassPermissions" ? "bypassPermissions" : "default";
  let sendLive: ((o: unknown) => void) | null = null; // the stream's send, once it starts
  const alwaysAllow = new Set<string>();
  // the bot's brain: what it already knows about this message, looked up by meaning before the turn
  let recall: { hits: Recall[]; ms: number } | null = null;
  if (brainStatus(cwd).on) {
    try {
      recall = await traced("brainSearch()", { cwd }, () => brainSearch(cwd, prompt));
      dlog("app.brain.recall", body.sessionId ?? null, { hits: recall.hits.length, ms: recall.ms, where: recall.hits.map((h) => h.where) });
    } catch (e) {
      dlog("app.brain.error", body.sessionId ?? null, { error: (e as Error).message });
    }
  }
  // every workspace bot learns the hub exists (Nat: main tried 'purrbot ask <folder>' because nobody told it)
  const team = body.workspace ? getWorkspace(body.workspace)?.bots.filter((b) => b.id !== wsBot?.id).map((b) => b.id) ?? [] : [];
  const hubNote = wsBot
    ? [
        `You run inside purrbot (workspace "${body.workspace}", you are bot "${wsBot.id}"). To talk to other sessions use the hub, not panes:`,
        `- purrbot send <bot> "<text>" --ws ${body.workspace}            ask a bot's main session${team.length ? ` (bots: ${team.join(", ")})` : ""}`,
        `- purrbot send ${wsBot.id} "<text>" --to all --ws ${body.workspace}   your own main + every worktree session`,
        `- purrbot tree ${wsBot.id} --ws ${body.workspace}                  your sessions: branch, git, who is writing`,
        `- purrbot sync ${wsBot.id} --ws ${body.workspace}                  ask every worktree for a report, delivered to main`,
        "Answers to what you send come back to this session as a new turn after your turn ends; do not wait or poll. Do not use `purrbot ask` for this.",
      ].join("\n")
    : "";
  const append = [wsBot?.soul, recall ? recallPrompt(recall.hits) : "", hubNote, subNote(home, asked)].filter(Boolean).join("\n\n");
  const abort = new AbortController();
  const started = Date.now();
  const debugOn = Boolean(body.debug);
  if (debugOn) Object.assign(env, otelEnv(PORT));
  // the hub: a bot that runs `purrbot send` inside this turn is named by its turn (its session id is known
  // once the turn starts), so a reply can come back to its own session as a new turn
  Object.assign(env, { PURRBOT_URL: `http://127.0.0.1:${PORT}`, PURRBOT_TURN: turnIdOf(body) }, body.sessionId ? { PURRBOT_SESSION: body.sessionId } : {}, wsBot ? { PURRBOT_BOT_NAME: wsBot.name } : {});
  const debugFile = debugOn ? join(tmpdir(), `purrbot-claude-debug-${started}-${Math.random().toString(36).slice(2, 8)}.log`) : null;
  let debugPos = 0;
  let debugRest = "";
  const tailDebug = () => {
    if (!debugFile || !existsSync(debugFile)) return;
    const fd = openSync(debugFile, "r");
    try {
      const size = statSync(debugFile).size;
      if (size <= debugPos) return;
      const buf = Buffer.alloc(size - debugPos);
      readSync(fd, buf, 0, buf.length, debugPos);
      debugPos = size;
      const lines = (debugRest + buf.toString("utf8")).split("\n");
      debugRest = lines.pop() ?? "";
      for (const line of lines) if (line.trim()) dlog("claude.debug", id, line.slice(0, 2000));
    } finally {
      closeSync(fd);
    }
  };
  const debugTimer = debugFile ? setInterval(tailDebug, 300) : null;
  dlog("turn.start", body.sessionId ?? null, {
    prompt: prompt.slice(0, 500),
    cwd,
    claude: CLAUDE ?? "sdk bundled",
    claudeVersion: CLAUDE_VERSION,
    resume: body.sessionId ?? null,
    auth: parseAuth(body.auth),
    model: model ?? "(default)",
    extraArgs: args.extraArgs,
    permissionMode,
    claudeDebug: debugOn,
    env: envNames(env),
  });
  // Leaving the page (or closing the tab) only detaches the browser: the turn keeps running to the end and
  // lands in the session's JSONL. Only Stop (POST /api/turn/stop) ends it.
  const turnId = turnIdOf(body);
  turns.set(turnId, abort);
  if (body.sessionId) turns.set(body.sessionId, abort);
  let detached = false;
  req.signal.addEventListener("abort", () => {
    detached = true;
    dlog("turn.detached", body.sessionId ?? null, { by: "browser left (page change or tab closed); the turn keeps running", afterMs: Date.now() - started });
  });
  // with attachments the turn goes in as one streamed user message carrying image/document blocks
  const attachments = Array.isArray(body.attachments) ? body.attachments : [];
  const input = attachments.length
    ? (async function* () {
        yield {
          type: "user" as const,
          message: { role: "user" as const, content: contentFor(prompt, attachments) as never },
          parent_tool_use_id: null,
        };
      })()
    : prompt;
  if (attachments.length) dlog("turn.attachments", body.sessionId ?? null, attachments.map((a) => ({ path: a.path, mediaType: a.mediaType })));
  const canUse = async (toolName: string, input: Record<string, unknown>, opts: { signal: AbortSignal; suggestions?: unknown[]; toolUseID?: string }) => {
    if (alwaysAllow.has(toolName) || (id && sessionAllow.get(id)?.has(toolName)) || folderSkips(cwd)) return { behavior: "allow" as const, updatedInput: input };
    const ap = newApproval(id ?? body.sessionId ?? null, toolName, input, cwd);
    sendLive?.({ type: "approval", id: ap.id, tool: toolName, input, toolUseId: opts.toolUseID });
    dlog("approval.ask", id, { approval: ap.id, tool: toolName });
    const answer = await waitApproval(ap, opts.signal);
    dlog("approval.answer", id, { approval: ap.id, tool: toolName, answer });
    sendLive?.({ type: "approval_done", id: ap.id, allow: answer.allow });
    if (answer.allow) {
      if (answer.always) {
        alwaysAllow.add(toolName);
        const sid = id ?? body.sessionId;
        if (sid) sessionAllow.set(sid, new Set([...(sessionAllow.get(sid) ?? []), toolName]));
      }
      return { behavior: "allow" as const, updatedInput: input, ...(answer.always && opts.suggestions ? { updatedPermissions: opts.suggestions as never } : {}) };
    }
    return { behavior: "deny" as const, message: answer.reason ?? "The human said no." };
  };
  turnAsk.set(turnId, { canUse: canUse as CanUseFn, signal: abort.signal });
  const onStderr = (data: string) => {
    for (const line of data.split("\n")) if (line.trim()) dlog("claude.stderr", id, line.slice(0, 2000));
  };
  const baseOptions = {
    cwd,
    env,
    includePartialMessages: true,
    permissionMode,
    ...(permissionMode === "bypassPermissions" ? { allowDangerouslySkipPermissions: true } : {}),
    ...(CLAUDE ? { pathToClaudeCodeExecutable: CLAUDE } : {}),
    ...(body.sessionId ? { resume: body.sessionId } : {}),
    ...(model ? { model } : {}),
    ...(append ? { systemPrompt: { type: "preset" as const, preset: "claude_code" as const, append } } : {}),
    ...(Object.keys(args.extraArgs).length ? { extraArgs: args.extraArgs } : {}),
    // claude --debug writes its own log to a file; we tail that file into the Debug panel
    ...(debugFile ? { debugFile } : {}),
  };
  // (the engine was picked above, before the model)
  const warmKey = JSON.stringify({ cwd, permissionMode, auth: body.auth ?? "", append, extra: args.extraArgs, bot: wsBot?.id ?? "" });
  let warm: Warm | null = null;
  let q: AsyncIterable<SDKMessage>;
  if (engine === "omp") {
    // ACP (approval cards, warm 5 min) by default; PURRBOT_OMP_PRINT=1 falls back to plain omp -p
    q = process.env.PURRBOT_OMP_PRINT
      ? ompTurn({ model, cwd, env, prompt, resume: body.sessionId ?? null, permissionMode, append, signal: abort.signal, onStderr, log: body.sessionId ?? null })
      : ompAcpTurn({ model, cwd, env, prompt, resume: body.sessionId ?? null, permissionMode, signal: abort.signal, canUse: canUse as never, onStderr, log: body.sessionId ?? null });
  } else if (engine === "cli") {
    q = cliTurn({
      bin: CLAUDE ?? "claude",
      cwd,
      env,
      content: attachments.length ? contentFor(prompt, attachments) : prompt,
      resume: body.sessionId ?? null,
      model,
      permissionMode,
      append,
      extraArgs: args.extraArgs,
      signal: abort.signal,
      onStderr,
      log: body.sessionId ?? null,
    });
  } else if (engine === "pool") {
    const written = body.sessionId && existsSync(claudeFile(cwd, body.sessionId)) ? statSync(claudeFile(cwd, body.sessionId)).mtimeMs : null;
    warm = takeWarm(body.sessionId, warmKey, written, model ?? "");
    const reused = Boolean(warm);
    warm ??= openWarm(warmKey, baseOptions as never, model ?? "");
    warm.hooks = { canUseTool: canUse as never, stderr: onStderr };
    const w = warm;
    abort.signal.addEventListener("abort", () => void w.q.interrupt().catch(() => {})); // Stop interrupts the turn, the process stays
    dlog("pool.turn", body.sessionId ?? null, { reused, turnsBefore: w.turns });
    q = warmTurn(w, { type: "user", message: { role: "user", content: (attachments.length ? contentFor(prompt, attachments) : prompt) as never }, parent_tool_use_id: null });
  } else
    q = traced("sdk.query()", { resume: body.sessionId ?? null, model: model ?? "(default)", attachments: attachments.length }, () =>
      query({ prompt: input as never, options: { ...(baseOptions as never as object), abortController: abort, ...approvalHook(permissionMode, canUse), stderr: onStderr } as never }),
    );

  let id = body.sessionId ?? null;
  if (id) chatBusy.add(id);
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(ctrl) {
      const send = (o: unknown) => {
        if (detached) return;
        try {
          ctrl.enqueue(enc.encode(JSON.stringify(o) + "\n"));
        } catch {
          detached = true; // the reader is gone; keep consuming the turn so it finishes
        }
      };
      sendLive = send;
      let turnFailed = false;
      if (recall) send({ type: "recall", ms: recall.ms, hits: recall.hits.map((h) => ({ where: h.where, score: h.score, text: h.text.slice(0, 400) })) });
      try {
        for await (const m of q) {
          // every SDK message, raw (stream deltas folded to their type and text so the log stays readable)
          if (m.type === "stream_event") {
            const ev = m.event as { type: string; index?: number; delta?: { type: string; text?: string; thinking?: string; partial_json?: string } };
            dlog("sdk.stream_event", id, { event: ev.type, index: ev.index, delta: ev.delta?.type, text: ev.delta?.text ?? ev.delta?.thinking ?? ev.delta?.partial_json });
          } else dlog(`sdk.${m.type}${"subtype" in m && m.subtype ? `.${m.subtype}` : ""}`, id ?? ("session_id" in m ? (m.session_id ?? null) : null), m);
          if (m.type === "system" && m.subtype === "init") {
            if (!id) chatBusy.add((id = m.session_id));
            turns.set(m.session_id, abort);
            turnSession.set(turnId, m.session_id);
            if (turnSession.size > 500) turnSession.delete(turnSession.keys().next().value!);
            send({ type: "init", sessionId: m.session_id, model: m.model, cwd: m.cwd, claudeCode: m.claude_code_version });
            {
              const pr = turnProof({ engine, env, session: m.session_id, turn: turnId, model: m.model, claude: m.claude_code_version, auth: parseAuth(body.auth) });
              dlog("turn.proof", m.session_id, pr);
              logProof({ ...pr, session: m.session_id, cwd, ...(home.sub ? { asked } : {}) });
            }
            if (recall?.hits.length) saveRecall(m.session_id, typeof body.prompt === "string" ? body.prompt : "", recall);
          } else if (m.type === "stream_event") {
            const e = m.event as {
              type: string;
              delta?: { type: string; text?: string; thinking?: string };
              content_block?: { type: string; name?: string; id?: string };
            };
            if (e.type === "content_block_delta" && e.delta?.type === "text_delta") send({ type: "delta", text: e.delta.text });
            // live view of what Claude is doing: thinking as it is written, a tool the moment it is called
            else if (e.type === "content_block_delta" && e.delta?.type === "thinking_delta") send({ type: "thinking_delta", text: e.delta.thinking });
            else if (e.type === "content_block_start" && e.content_block?.type === "thinking") send({ type: "phase", phase: "thinking" });
            else if (e.type === "content_block_start" && e.content_block?.type === "text") send({ type: "phase", phase: "writing" });
            else if (e.type === "content_block_start" && e.content_block?.type === "tool_use")
              send({ type: "phase", phase: "tool", tool: e.content_block.name });
          } else if (m.type === "assistant" || m.type === "user") {
            send({ type: m.type, blocks: blocks(m.message) });
          } else if (m.type === "result") {
            // ~/.purrbot/projects/<repo>/: an omp transcript is linked there, and every engine's turn goes in its index
            try {
              recordSession({ engine, session: m.session_id, cwd, file: engine === "omp" ? ompSessionFile(m.session_id) : claudeFile(cwd, m.session_id), model: model ?? undefined, dest: env.ANTHROPIC_BASE_URL ? new URL(env.ANTHROPIC_BASE_URL).host : "claude" });
            } catch (e) {
              dlog("turn.purrbot-home.error", m.session_id, { message: (e as Error).message });
            }
            send({
              type: "result",
              subtype: m.subtype,
              isError: Boolean((m as { is_error?: boolean }).is_error),
              sessionId: m.session_id,
              ms: m.duration_ms,
              turns: m.num_turns,
              costUsd: m.total_cost_usd,
              denied: m.permission_denials?.map((d) => d.tool_name),
            });
          }
        }
      } catch (err) {
        turnFailed = true;
        dlog("turn.error", id, { message: String((err as Error)?.message ?? err), stack: (err as Error)?.stack?.split("\n").slice(0, 6) });
        send({ type: "error", message: String((err as Error)?.message ?? err) });
      } finally {
        if (debugTimer) {
          clearInterval(debugTimer);
          tailDebug();
          if (debugRest.trim()) dlog("claude.debug", id, debugRest);
        }
        dlog("turn.end", id, { ms: Date.now() - started, debugFile });
        // a new session started for a workspace bot is tagged, so that workspace lists it (after the turn: one writer)
        if (wsBot && id && !body.sessionId)
          await tagSession(id, sessionTag(body.workspace!, wsBot.id)).catch((e) => dlog("turn.tag-failed", id, String(e)));
        if (warm) (turnFailed ? closeWarm(warm, "turn failed") : parkWarm(warm));
        if (id) chatBusy.delete(id);
        turns.delete(turnId);
        turnAsk.delete(turnId);
        if (id && turns.get(id) === abort) turns.delete(id);
        try {
          ctrl.close();
        } catch {}
      }
    },
    cancel() {
      detached = true; // not a Stop: the browser went away
    },
  });
  return new Response(stream, { headers: { "content-type": "application/x-ndjson", "cache-control": "no-store" } });
}

// The models this Claude Code offers for these credentials (OpenBot's probe: a throwaway query that
// sends nothing and saves nothing, asked supportedModels(), then closed). Cached per folder+auth.
const modelCache = new Map<string, { at: number; list: unknown[] }>();
async function models(cwd: string, auth: ReturnType<typeof parseAuth>) {
  const key = `${auth}|${auth === "folder" ? cwd : ""}`;
  const hit = modelCache.get(key);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.list;
  const t0 = Date.now();
  dlog("models.probe", null, { cwd, auth });
  const idle = (async function* () {
    await new Promise(() => {});
  })() as AsyncIterable<never>;
  const q = query({
    prompt: idle,
    options: {
      cwd: existsSync(cwd) ? cwd : homedir(),
      env: envFor(cwd, auth),
      persistSession: false,
      ...(CLAUDE ? { pathToClaudeCodeExecutable: CLAUDE } : {}),
    },
  });
  try {
    const list = await Promise.race([
      traced("sdk.Query.supportedModels()", {}, () => q.supportedModels()),
      new Promise<never>((_, no) => setTimeout(() => no(new Error("Claude Code did not answer the model list in 20 s")), 20_000)),
    ]);
    // under a provider only its own names make sense: Claude Code's static rows (Fable ...) would be refused by that door
    const own = auth.startsWith("provider:") ? list.filter((m) => ["default", "opus", "sonnet", "haiku"].includes(m.value)) : list;
    const slim = own.map((m) => ({ value: m.value, displayName: m.displayName, description: m.description }));
    modelCache.set(key, { at: Date.now(), list: slim });
    dlog("models.answer", null, { ms: Date.now() - t0, models: slim.map((m) => m.value) });
    return slim;
  } finally {
    q.close();
  }
}

// One writer per session. A chat turn (query with resume) and a terminal (claude --resume) on the same
// session would both append to its JSONL from their own memory and fork the conversation.
// chatBusy is also mirrored to a lock file per session (~/.config/purrbot/locks/<id> = "<pid> <port>"), so two
// purrbot servers on one machine (e.g. a test instance on another port) never write the same session at once.
const locks = () => dataDir("locks");
mkdirSync(locks(), { recursive: true });
const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const chatBusy = {
  local: new Set<string>(),
  has(id: string) {
    if (this.local.has(id)) return true;
    try {
      const [pid] = readFileSync(join(locks(), id), "utf8").split(" ").map(Number);
      return pid !== process.pid && alive(pid);
    } catch {
      return false;
    }
  },
  add(id: string) {
    this.local.add(id);
    try {
      writeFileSync(join(locks(), id), `${process.pid} ${PORT}`);
    } catch {}
  },
  delete(id: string) {
    this.local.delete(id);
    try {
      if (readFileSync(join(locks(), id), "utf8").startsWith(`${process.pid} `)) renameSync(join(locks(), id), join(locks(), `.done-${id}`));
    } catch {}
  },
  [Symbol.iterator]() {
    return this.local[Symbol.iterator]();
  },
};
// claude processes whose working folder is cwd (Linux /proc, macOS lsof): the guard against a second copy of a bot
function claudeIn(cwd: string): number[] {
  const out: number[] = [];
  const ps = Bun.spawnSync(["ps", "-axo", "pid=,command="], { stdout: "pipe", stderr: "pipe", timeout: 5000 }).stdout.toString();
  for (const line of ps.split("\n")) {
    const m = line.trim().match(/^(\d+)\s+(.*)$/);
    if (!m || !/(^|\/)(claude)(\s|$)|claude\/versions\//.test(m[2])) continue;
    const pid = Number(m[1]);
    let dir = "";
    try {
      dir = realpathSync(`/proc/${pid}/cwd`);
    } catch {
      const l = Bun.spawnSync(["lsof", "-a", "-p", String(pid), "-d", "cwd", "-Fn"], { stdout: "pipe", stderr: "pipe", timeout: 3000 }).stdout.toString();
      dir = l.split("\n").find((x) => x.startsWith("n"))?.slice(1) ?? "";
    }
    if (dir && (dir === cwd || dir.replace(/\/$/, "") === cwd.replace(/\/$/, ""))) out.push(pid);
  }
  return out;
}

// where a team member went to sleep (herdr session), so Open wakes it in the same session (~/.config/purrbot/slept.json)
const sleptFile = () => dataDir("slept.json");
function sleptIn(): Record<string, string> {
  try {
    return JSON.parse(readFileSync(sleptFile(), "utf8")) as Record<string, string>;
  } catch {
    return {};
  }
}
function saveSleptIn(label: string, hs: string) {
  const m = sleptIn();
  m[label] = hs;
  writeFileSync(sleptFile(), JSON.stringify(m, null, 2));
}
// sessions this server summoned into herdr: session id -> its pane and when (see wakeSession)
const summoned = new Map<string, { hsession: string; pane: string; at: number }>();
function paneStillThere(m: { hsession: string; pane: string }) {
  const r = Bun.spawnSync(["herdr", ...herdrArgs(m.hsession), "pane", "list"], { env: herdrEnv(), stdout: "pipe", stderr: "pipe", timeout: 4000 });
  try {
    return (JSON.parse(r.stdout.toString())?.result?.panes ?? []).some((p: { pane_id: string }) => p.pane_id === m.pane);
  } catch {
    return false;
  }
}
function herdrPaneIn(hs: string, pane: string): { cwd: string } | null {
  const r = Bun.spawnSync(["herdr", ...herdrArgs(hs), "pane", "list"], { env: herdrEnv(), stdout: "pipe", stderr: "pipe", timeout: 4000 });
  try {
    const p = (JSON.parse(r.stdout.toString())?.result?.panes ?? []).find((x: { pane_id: string }) => x.pane_id === pane);
    return p ? { cwd: p.cwd ?? p.foreground_cwd ?? "" } : null;
  } catch {
    return null;
  }
}
// a pane purrbot woke this session into in the last 3 min, still there, where claude has not shown its session id yet
// (it is starting, or at a first-run prompt): it counts as the writer, or a chat turn would resume the same session
// beside it
function wakingIn(id: string) {
  const m = summoned.get(id);
  return m && Date.now() - m.at < 180_000 && paneStillThere(m) ? m : null;
}
function sessionWriter(id: string): { by: "chat" | "terminal" | "herdr"; pane?: string; hsession?: string } | null {
  if (chatBusy.has(id)) return { by: "chat" };
  if (termRunning(id)) return { by: "terminal" };
  // the 3 s cache can still hold a pane closed a moment ago: only a fresh look may refuse a turn as "live in herdr"
  const live = herdrAgents().find((a) => a.sessionId === id) && herdrAgents(true).find((a) => a.sessionId === id);
  if (live) releaseWarm(id, "live in herdr"); // a parked process must not continue from a stale copy
  if (live) return { by: "herdr", pane: live.pane, hsession: live.hsession };
  const w = summoned.has(id) ? wakingIn(id) : null;
  return w ? { by: "herdr", pane: w.pane, hsession: w.hsession } : null;
}

// Text from the Chat view for a session that a terminal or a herdr pane already runs: type it there.
async function sendToLive(id: string, text: string) {
  const w = sessionWriter(id);
  if (!w || w.by === "chat") return json({ error: w ? "a chat turn is running" : "not live" }, 409);
  if (w.by === "terminal") {
    dlog("term.type", id, { text: text.slice(0, 500) });
    return json({ sent: termType(id, text), to: "terminal" });
  }
  dlog("herdr.prompt", id, { pane: w.pane, text: text.slice(0, 500) });
  const r = Bun.spawnSync(["herdr", ...herdrArgs(w.hsession ?? ""), "agent", "prompt", w.pane!, text], { env: herdrEnv(), stdout: "pipe", stderr: "pipe", timeout: 8000 });
  if (r.exitCode !== 0) return json({ error: `herdr agent prompt failed: ${r.stderr.toString().trim().slice(0, 200)}` }, 502);
  return json({ sent: true, to: `herdr ${w.pane}` });
}

// Wake a session for a long run (Summon, Wake, !stay, and the keeper after a restart): the SAME session in a herdr pane,
// `claude --resume <id>` in its folder. Live already -> that pane (brought to the front when asked). Another writer ->
// refused (one writer). No herdr session running -> the default one is started first.
async function wakeSession(id: string, o: { hsession?: string; show?: boolean; pane?: string } = {}): Promise<
  { ok: true; summoned: "new" | "already"; hsession: string; pane: string; workspace?: string } | { ok: false; status: number; error: string }
> {
  const mine = summoned.get(id);
  const live = herdrAgents(true).find((a) => a.sessionId === id) ?? (mine && paneStillThere(mine) ? { ...mine } : undefined);
  if (mine && !live) summoned.delete(id);
  if (live) {
    if (o.show !== false)
      try {
        showInWezterm(live.hsession, live.pane.split(":")[0], live.pane);
      } catch {}
    return { ok: true, summoned: "already", hsession: live.hsession, pane: live.pane };
  }
  const w = sessionWriter(id);
  if (w) return { ok: false, status: 409, error: w.by === "chat" ? "a chat turn is running: wake it when it ends" : `the ${w.by} view is writing this session: close it first` };
  if (ompSessionFile(id)) return { ok: false, status: 409, error: "an omp session: only Claude Code sessions run in herdr" };
  const info = (await listSessions({ limit: 3000 })).find((x) => x.sessionId === id);
  if (!info?.cwd) return { ok: false, status: 404, error: "no such session" };
  const running = herdrSessions();
  const repo = info.cwd.split("/").find((x) => x.endsWith("-oracle"));
  const near = herdrAgents(true).find((a) => a.cwd && repo && a.cwd.includes(repo));
  // a box where nobody has opened herdr yet (agentbox after a restart): start the default session headless
  const hs = (o.hsession && (running.includes(o.hsession) || ensureHerdrSession(o.hsession)) ? o.hsession : undefined) ?? near?.hsession ?? running[0] ?? (ensureHerdrSession("default") ? "default" : undefined);
  if (!hs) return { ok: false, status: 409, error: "no herdr session is running, and the default one did not start" };
  releaseWarm(id, "woken in herdr");
  try {
    const skip = folderSkips(info.cwd) ? " --dangerously-skip-permissions" : "";
    const cmd = paneResume(info.cwd, `${CLAUDE ?? "claude"} --resume ${id}${paneModel(info.cwd, id)}${skip}`);
    // its own pane again when herdr restored it after a restart (still in its folder, nothing running in it)
    const own = o.pane && hs === (o.hsession ?? hs) ? herdrPaneIn(hs, o.pane) : null;
    const free = own && own.cwd === info.cwd && !herdrAgents(true).some((a) => a.pane === o.pane && a.hsession === hs) && !herdrWaiting().some((a) => a.pane === o.pane && a.hsession === hs);
    const ran = free ? runInPane(hs, o.pane!, cmd) : runInHerdr(hs, info.cwd, spaceLabel(info.cwd), cmd);
    summoned.set(id, { hsession: ran.hsession, pane: ran.pane, at: Date.now() });
    invalidateHerdrCache();
    // WezTerm only where there is one (a Mac at its desk); a box in Docker has none, and the pane is up either way
    if (o.show !== false)
      try {
        showInWezterm(hs, ran.workspace);
      } catch {}
    dlog("session.summon", id, ran);
    return { ok: true, summoned: "new", ...ran };
  } catch (e) {
    return { ok: false, status: 500, error: (e as Error).message };
  }
}

// Put a session to sleep: close the herdr pane that holds it (the transcript stays), so the next message wakes it
// again as one turn. A pane that is working is not closed.
function sleepSession(id: string): { ok: true; released: "closed" | "free"; hsession?: string; pane?: string } | { ok: false; status: number; error: string } {
  const live = herdrAgents(true).find((a) => a.sessionId === id) ?? wakingIn(id) ?? undefined;
  summoned.delete(id);
  if (!live) return { ok: true, released: "free" };
  if ("status" in live && live.status === "working") return { ok: false, status: 409, error: `herdr pane ${live.pane} is working: wait for it to finish, or stop it there` };
  const r = Bun.spawnSync(["herdr", ...herdrArgs(live.hsession), "pane", "close", live.pane], { env: herdrEnv(), stdout: "pipe", stderr: "pipe", timeout: 8000 });
  invalidateHerdrCache();
  dlog("session.release", id, { hsession: live.hsession, pane: live.pane, rc: r.exitCode });
  return r.exitCode === 0 ? { ok: true, released: "closed", hsession: live.hsession, pane: live.pane } : { ok: false, status: 500, error: r.stderr.toString().trim().slice(0, 200) || "herdr pane close failed" };
}

// what a session's Sleep choice is now, for the page: the saved choice, or what its folder / Settings give
function keepView(id: string, cwd?: string) {
  const k = keepOf(id);
  const eng = (cwd ? readPrefs().engine?.[cwd] : undefined) ?? readConfig().engine ?? "cli";
  // no choice for this session: the team file's for the member in its folder, then the folder's / Settings' engine
  const m = cwd ? memberIn(cwd) : null;
  const team = m?.bot.sleep ? { workspace: m.workspace, name: m.name, member: m.bot.name, sleep: m.bot.sleep, keep: keepOf(memberKey(m.workspace, m.bot.id)) } : null;
  const fallback: Sleep = team?.sleep ?? (eng === "pool" ? "short" : "adhoc");
  const live = herdrAgents().find((a) => a.sessionId === id);
  return { sleep: k?.sleep ?? fallback, chosen: k?.sleep ?? null, fallback, keep: k ?? (team?.sleep === "longrun" ? team.keep : null), team, live: live ? { hsession: live.hsession, pane: live.pane, status: live.status } : null };
}

// Orchestra deps: one-shot SDK turns for sessions nobody has open (no process kept, no RAM), herdr / Terminal
// typing for the ones that stay up (long runs: a main in herdr, a Discord body)
const syncDeps: SyncDeps = {
  writerOf: (id) => sessionWriter(id),
  herdrPrompt: (to, text) => {
    const r = Bun.spawnSync(["herdr", ...herdrArgs(to.hsession ?? ""), "agent", "prompt", to.pane, text.slice(0, 12000)], { env: herdrEnv(), stdout: "pipe", stderr: "pipe", timeout: 8000 });
    dlog("herdr.reply", null, { pane: to.pane, hsession: to.hsession, ok: r.exitCode === 0 });
    return r.exitCode === 0;
  },
  sendLive: async (id, text) => (await sendToLive(id, text)).ok,
  turn: async ({ sessionId, cwd, prompt }) => {
    const hit = botForPath(cwd || "/");
    // the folder's own choices (what Nat picked in its composer): permission, credentials. Was hard-coded to
    // "default" (ask), so a folder set to Skip all still got approval cards from ⌘J / sync turns.
    const pr = readPrefs();
    const permissionMode = pr.perm?.[cwd] ?? readConfig().defaultPermission ?? "default";
    const auth = pr.auth?.[cwd] ?? (hit?.bot.token ? `token:${hit.bot.token}` : undefined);
    const r = await fetch(`http://127.0.0.1:${PORT}/api/turn`, {
      // Bun cuts a fetch at ~5 min by default; a hub turn can run longer ("[reply from …] failed: The operation timed out")
      timeout: false,
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ prompt, cwd, ...(sessionId ? { sessionId } : {}), permissionMode, ...(auth ? { auth } : {}), ...(hit ? { workspace: hit.workspace, bot: hit.bot.id } : {}) }),
    });
    if (!r.ok || !r.body) throw new Error(`turn failed: HTTP ${r.status} ${(await r.text()).slice(0, 160)}`);
    let words = "", rest = "", err = "";
    const dec = new TextDecoder();
    for await (const chunk of r.body as unknown as AsyncIterable<Uint8Array>) {
      rest += dec.decode(chunk, { stream: true });
      const lines = rest.split("\n");
      rest = lines.pop() ?? "";
      for (const l of lines) {
        try {
          const e = JSON.parse(l);
          if (e.type === "delta") words += e.text;
          else if (e.type === "user") words = ""; // keep only the words after the last tool call
          else if (e.type === "error") err = e.message;
        } catch {}
      }
    }
    if (!words.trim() && err) throw new Error(err);
    return words.trim();
  },
};

// one turn of a workspace bot, for rooms and tasks: here through /api/turn (soul, token, brain, proof as any turn),
// or, for a bot that lives on another machine, through that machine's purrbot (PURRBOT_PEERS), as `purrbot ask` does
const botTurn: BotTurn = async (ws, bot, prompt, sessionId) => {
  let base = `http://127.0.0.1:${PORT}`;
  const remote = bot.machine && bot.machine.toLowerCase() !== HOST_NAME;
  if (remote) {
    const peer = (process.env.PURRBOT_PEERS ?? "").split(",").map((x) => x.trim().replace(/\/$/, "")).find((u) => u && new URL(u).hostname.split(".")[0].toLowerCase() === bot.machine!.toLowerCase());
    if (!peer) throw new Error(`${bot.name} lives on ${bot.machine}, and no purrbot peer is set for it (PURRBOT_PEERS)`);
    base = peer;
  }
  const pr = readPrefs();
  const permissionMode = pr.perm?.[bot.cwd] ?? readConfig().defaultPermission ?? "default";
  // the folder's own credentials (what its composer picked), else the bot's token (turn() fills that in), else Settings'
  // remote: the bot's token name goes along (that machine reads it from its own pass), never a key
  const auth = remote ? (bot.token ? `token:${bot.token}` : undefined) : pr.auth?.[bot.cwd];
  const body = { prompt, cwd: bot.cwd, ...(sessionId ? { sessionId } : {}), permissionMode, ...(auth ? { auth } : {}), ...(remote ? {} : { workspace: ws, bot: bot.id }) };
  const r = await fetch(`${base}/api/turn`, { timeout: false, method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok || !r.body) throw new Error(`turn failed: HTTP ${r.status} ${(await r.text()).slice(0, 160)}`);
  let words = "", whole = "", rest = "", err = "", sid = sessionId, failed = false;
  const dec = new TextDecoder();
  for await (const chunk of r.body as unknown as AsyncIterable<Uint8Array>) {
    rest += dec.decode(chunk, { stream: true });
    const lines = rest.split("\n");
    rest = lines.pop() ?? "";
    for (const l of lines) {
      try {
        const e = JSON.parse(l);
        if (e.type === "init" && e.sessionId) sid = e.sessionId;
        else if (e.type === "result") ((sid = e.sessionId ?? sid), (failed = Boolean(e.isError) || (e.subtype && e.subtype !== "success")));
        else if (e.type === "delta") words += e.text;
        else if (e.type === "user") words = ""; // only the words after the last tool call
        else if (e.type === "assistant" && !words) for (const b of e.blocks ?? []) if (b.type === "text" && b.text) whole = b.text;
        else if (e.type === "error") err = e.message;
      } catch {}
    }
  }
  const text = (words || whole).trim();
  if (!text && err) throw new Error(err);
  // a peer on older code sends no isError: Claude Code's own fixed error lines still mark a failure
  if (failed || /^(Not logged in|Invalid API key|API Error|Credit balance is too low)/.test(text)) throw new Error(text || err || "the turn failed");
  return { text, sessionId: sid };
};
settleTasks();

refreshClaude();
poolLog((kind, session, data) => dlog(kind, session, data));

// The hosted copies of this page (Nat 2026-12-06: ginger = Classic, lilac = Purple, flame = Claude look, each on its own subdomain,
// pointed at a machine with ?host=). Exact origins only, never a wildcard: a page on one of these sites can drive this
// purrbot like a page served by it. PURRBOT_SITES="" turns them all off.
const SITES = new Set(
  (process.env.PURRBOT_SITES ?? "https://ginger.buildwithoracle.com,https://lilac.buildwithoracle.com,https://flame.buildwithoracle.com")
    .split(",")
    .map((x) => x.trim().replace(/\/+$/, ""))
    .filter(Boolean),
);
const siteOf = (req: Request) => {
  const o = req.headers.get("origin");
  return o && SITES.has(o) ? o : null;
};
// CORS for an allowed site: no cookies (credentials stay off), so pairing still decides by address / tailnet login
function withCors(res: Response | undefined, site: string | null) {
  if (!res || !site) return res; // a WebSocket upgrade answers with no Response
  try {
    res.headers.set("access-control-allow-origin", site);
    res.headers.append("vary", "Origin");
    return res;
  } catch {
    // immutable headers (a fetched or static Response): copy it
    const h = new Headers(res.headers);
    h.set("access-control-allow-origin", site);
    h.append("vary", "Origin");
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
  }
}
const preflight = (req: Request, site: string) =>
  new Response(null, {
    status: 204,
    headers: {
      "access-control-allow-origin": site,
      "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
      "access-control-allow-headers": req.headers.get("access-control-request-headers") ?? "content-type",
      // Chrome's Private Network Access / Local Network Access: a public site asking a loopback or tailnet address
      "access-control-allow-private-network": "true",
      "access-control-max-age": "600",
      vary: "Origin",
    },
  });

// Only pages served from this machine (or an allowed hosted site, above) may drive the API. A WebSocket has no CORS,
// so without this any website open in the browser could type into the Claude Code terminal.
function sameOrigin(req: Request) {
  const origin = req.headers.get("origin");
  if (!origin) return true; // curl and other non-browser clients
  if (SITES.has(origin)) return true;
  const o = new URL(origin);
  if (o.hostname === "127.0.0.1" || o.hostname === "localhost") return true;
  // the page's own address (a paired phone through tailscale serve: Origin = Host). Pairing (pair.ts) already
  // decided this request may come in; this only refuses pages from OTHER sites (cross-site requests).
  const own = [req.headers.get("host"), req.headers.get("x-forwarded-host")].filter(Boolean);
  return own.includes(o.host);
}

// a session's folder never changes: remember it (listSessions over 3000 transcripts is the slow part)
const cwdBySession = new Map<string, string>();
async function cwdOfSession(id: string) {
  if (!cwdBySession.has(id)) for (const x of await listSessions({ limit: 3000 })) if (x.cwd) cwdBySession.set(x.sessionId, x.cwd);
  return cwdBySession.get(id);
}

const server = Bun.serve<TermSocketData>({
  hostname: HOST,
  port: PORT,
  idleTimeout: 0,
  websocket: termHandlers,
  async fetch(req, srv) {
    const url = new URL(req.url);
    const site = siteOf(req);
    if (site && req.method === "OPTIONS" && url.pathname.startsWith("/api/")) return preflight(req, site);
    return withCors(await serve(req, srv, url), site);
  },
});

// Time per route since start: ids become ":id" so one route is one row. GET /api/debug/routes lists them slowest
// first (count, p50, p95, max, total ms): the baseline any server change is measured against.
const routeTimes = new Map<string, number[]>();
const ROUTE_SAMPLES = 500; // newest samples kept per route
const routeKey = (method: string, path: string) =>
  `${method} ${path.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, ":id").replace(/\/\d+(?=\/|$)/g, "/:n")}`;
function routeTime(method: string, path: string, ms: number) {
  const k = routeKey(method, path);
  const xs = routeTimes.get(k) ?? [];
  xs.push(ms);
  if (xs.length > ROUTE_SAMPLES) xs.shift();
  routeTimes.set(k, xs);
}
function routeStats() {
  const q = (xs: number[], p: number) => xs[Math.min(xs.length - 1, Math.floor(p * xs.length))];
  const r1 = (n: number) => Math.round(n * 10) / 10;
  return [...routeTimes]
    .map(([route, xs]) => {
      const s = [...xs].sort((a, b) => a - b);
      return { route, count: s.length, p50: r1(q(s, 0.5)), p95: r1(q(s, 0.95)), max: r1(s[s.length - 1]), totalMs: Math.round(s.reduce((a, b) => a + b, 0)) };
    })
    .sort((a, b) => b.p95 - a.p95);
}

async function serve(req: Request, srv: Server<TermSocketData>, url: URL): Promise<Response | undefined> {
  {
    // a phone through tailscale serve must be paired (pair.ts); this computer itself is never asked
    const gate = pairGate(req, url, srv.requestIP(req)?.address);
    if (gate) {
      // pairing and refused actions are audited too (the gate answers before route())
      if (url.searchParams.has("pair") || (isAction(req, url) && gate.status === 401))
        audit({ ...whoIs(req, srv.requestIP(req)?.address), action: url.searchParams.has("pair") ? (gate.status === 302 ? "pair (accepted)" : "pair (refused)") : `${req.method} ${url.pathname} (refused: not paired)`, status: gate.status, machine: HOST_NAME });
      return gate;
    }
    if (url.pathname.startsWith("/otel/v1/") && req.method === "POST")
      return otelIngest(url.pathname.endsWith("/logs") ? "logs" : "metrics", req);
    const t0 = performance.now();
    const sid = url.pathname.match(/[0-9a-f]{8}-[0-9a-f-]{27}/)?.[0] ?? url.searchParams.get("session");
    const traceIt = url.pathname.startsWith("/api/") && url.pathname !== "/api/debug" && url.pathname !== "/api/debug/client";
    const act = isAction(req, url);
    const actBody = act ? await bodyOf(req) : null;
    const res = traceIt
      ? await traced(`${req.method} ${url.pathname.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/, ":id")}`, { query: url.search.slice(0, 200) }, () => route(req, srv, url), sid)
      : await route(req, srv, url);
    // purrbot's own request telemetry (skip the debug stream itself and static files)
    if (url.pathname.startsWith("/api/") && url.pathname !== "/api/debug" && url.pathname !== "/api/debug/client")
      dlog("app.http", null, { method: req.method, path: url.pathname + (url.search.length < 200 ? url.search : ""), status: res?.status ?? 101, ms: Math.round(performance.now() - t0) });
    if (traceIt) {
      const ms = performance.now() - t0;
      routeTime(req.method, url.pathname, ms);
      try {
        res?.headers.set("server-timing", `app;dur=${ms.toFixed(1)}`); // DevTools > Network > Timing
      } catch {
        /* a proxied response keeps its headers immutable */
      }
    }
    if (act) audit({ ...whoIs(req, srv.requestIP(req)?.address), action: `${req.method} ${url.pathname}`, query: url.search.replace(/([?&]pair=)[^&]+/, "$1***").slice(0, 200) || undefined, body: actBody, status: res?.status ?? 101, ms: Math.round(performance.now() - t0), machine: HOST_NAME });
    return res;
  }
}

async function route(req: Request, srv: Server<TermSocketData>, url: URL): Promise<Response | undefined> {
    {
    if (url.pathname.startsWith("/api/") && !sameOrigin(req)) return json({ error: "origin not allowed" }, 403);
    try {
      if (url.pathname === "/api/term") {
        const sessionId = url.searchParams.get("session");
        if (sessionId && !/^[0-9a-f-]{36}$/.test(sessionId)) return json({ error: "bad session id" }, 400);
        const cwd = expandDir(url.searchParams.get("cwd") ?? undefined);
        if (!existsSync(cwd) || !statSync(cwd).isDirectory()) return json({ error: `no such folder: ${cwd}` }, 400);
        const cols = Number(url.searchParams.get("cols") ?? 100);
        const rows = Number(url.searchParams.get("rows") ?? 30);
        const pane = url.searchParams.get("pane");
        if (sessionId && chatBusy.has(sessionId)) dlog("lock.refused", sessionId, { want: "terminal", writer: { by: "chat" } });
        if (sessionId && chatBusy.has(sessionId))
          return json({ error: "a chat turn is running on this session; open the terminal when it ends" }, 409);
        if (sessionId) releaseWarm(sessionId, "the Terminal view opened it"); // one writer: the warm process lets go
        let data: TermSocketData;
        if (pane) {
          if (!PANE.test(pane)) return json({ error: "bad pane id" }, 400);
          const hs = herdrAgents().find((a) => a.pane === pane && (!url.searchParams.get("hsession") || a.hsession === url.searchParams.get("hsession")))?.hsession ?? "";
          const argv = ["herdr", ...herdrArgs(hs), "agent", "attach", pane, ...(url.searchParams.get("takeover") ? ["--takeover"] : [])];
          data = { key: `herdr:${pane}`, cwd, argv, env: herdrEnv(), label: argv.join(" "), cols, rows };
        } else {
          let env: Record<string, string>;
          try {
            env = envFor(cwd, parseAuth(url.searchParams.get("auth")));
          } catch (e) {
            return json({ error: (e as Error).message }, 400);
          }
          let extra: string[];
          try {
            const parsed = parseArgs(url.searchParams.get("args"));
            extra = parsed.argv;
            const m = url.searchParams.get("model");
            if (m && !parsed.model) extra = ["--model", m, ...extra];
          } catch (e) {
            return json({ error: (e as Error).message }, 400);
          }
          if (url.searchParams.get("debug")) Object.assign(env, otelEnv(PORT));
          const bin = CLAUDE ?? "claude";
          const tb = url.searchParams.get("workspace") && url.searchParams.get("bot")
            ? getWorkspace(url.searchParams.get("workspace")!)?.bots.find((b) => b.id === url.searchParams.get("bot"))
            : undefined;
          if (tb?.soul && !sessionId) extra = ["--append-system-prompt", tb.soul, ...extra];
          if (tb?.model && !extra.includes("--model")) extra = ["--model", tb.model, ...extra];
          // an omp session opens in omp (claude cannot resume it); claude's extra flags do not apply there
          const argv = sessionId && ompSessionFile(sessionId) ? [ompBin(), "--resume", sessionId] : [bin, ...(sessionId ? ["--resume", sessionId] : []), ...extra];
          data = { key: sessionId ?? `new:${cwd}`, cwd, argv, env, label: ["claude", ...argv.slice(1)].join(" "), cols, rows };
        }
        dlog("term.request", sessionId, { argv: data.argv.map((a, i) => (i === 0 ? a : a)), cwd, cols, rows, env: envNames(data.env) });
        return srv.upgrade(req, { data }) ? undefined : json({ error: "upgrade failed" }, 400);
      }
      if (url.pathname === "/api/auth") {
        const dir = url.searchParams.get("cwd");
        return json(traced("authOptions()", { dir }, () => authOptions(dir ? expandDir(dir) : null)));
      }
      // sessions a purrbot chat turn is writing right now (the sidebar spins their dot)
      if (url.pathname === "/api/pool/omp") return json(ompWarm());
      if (url.pathname === "/api/pool") return json({ engine: readConfig().engine ?? "cli", warm: poolStatus() });
      // purrbot unfocus / herdr-sleep wake start `claude --resume` outside the server: let a parked process go first,
      // so the woken pane is the only process on that session
      if (url.pathname === "/api/pool/release" && req.method === "POST") {
        const body = (await req.json().catch(() => ({}))) as { sessions?: unknown };
        const ids = (Array.isArray(body.sessions) ? body.sessions : []).filter((s): s is string => typeof s === "string" && /^[0-9a-f-]{36}$/.test(s));
        const was = ids.filter((id) => isWarm(id));
        for (const id of was) releaseWarm(id, "woken in herdr (purrbot unfocus)");
        return json({ released: was });
      }
      if (url.pathname === "/api/working")
        // this server's turns, and any other purrbot server's (from the lock files)
        return json([...new Set([...chatBusy, ...readdirSync(locks()).filter((f) => /^[0-9a-f-]{36}$/.test(f) && chatBusy.has(f))])]);
      if (url.pathname === "/api/peer") {
        // which purrbot runs a machine's bots: this one (local) or a peer from PURRBOT_PEERS (the CLI asks there)
        const m = (url.searchParams.get("machine") ?? "").toLowerCase();
        if (!m || m === HOST_NAME) return json({ local: true, host: HOST_NAME });
        const peer = (process.env.PURRBOT_PEERS ?? "").split(",").map((x) => x.trim().replace(/\/$/, "")).find((u) => u && new URL(u).hostname.split(".")[0].toLowerCase() === m);
        return json({ local: false, machine: m, url: peer ?? null });
      }
      // The plugin library (plugin-manager.ts, plugins/README.md): MQTT, the Cloudflare tunnel, any plugin folder. Each
      // runs as its own process while it is on. (GET/POST /api/plugins further down are maw plugins, a different thing.)
      if (url.pathname === "/api/plugin-library" && req.method === "GET") return json({ plugins: pluginViews(), dirs: pluginDirs(), machine: HOST_NAME });
      const plib = url.pathname.match(/^\/api\/plugin-library\/([a-z0-9-]+)(?:\/action\/([a-z0-9-]+))?$/);
      if (plib && (req.method === "PUT" || (plib[2] && req.method === "POST"))) {
        try {
          if (!plib[2]) return json(await setPlugin(plib[1], await req.json().catch(() => ({}))));
          return json(await pluginAction(plib[1], plib[2]));
        } catch (e) {
          return json({ error: (e as Error).message }, e instanceof PluginError ? e.status : 500);
        }
      }
      // what every live session is doing (needs you / working / idle), as one list: the MQTT plugin's feed, and anyone's
      if (url.pathname === "/api/session-states" && req.method === "GET") return json(await sessionStates());
      if (url.pathname === "/api/repos") {
        // every repo in the ghq tree, for New chat's picker (repos.ts); { root: null, repos: [] } without ghq
        return json(await ghqRepos());
      }
      if (url.pathname === "/api/where") {
        // branch + worktree of folders, for the cards and rows: ?cwd=a&cwd=b
        const out: Record<string, ReturnType<typeof gitWhere>> = {};
        for (const c of url.searchParams.getAll("cwd").slice(0, 200)) if (c.startsWith("/")) out[c] = gitWhere(c);
        return json(out);
      }
      // every agent on this machine, whatever holds it: herdr panes of any kind, background sessions, headless turns
      // every herdr space: its checkout/worktree and branch, its panes with their RAM, closed worktrees, RAM outside herdr
      if (url.pathname === "/api/spaces") return json(await traced("listSpaces()", {}, () => listSpaces()));
      if (url.pathname === "/api/agents") {
        const n = (k: string) => (url.searchParams.has(k) ? Number(url.searchParams.get(k)) : undefined);
        return json(await traced("listAgents()", {}, () => listAgents({ minutes: n("minutes"), stalledMin: n("stalledMin"), staleHours: n("staleHours"), sdk: url.searchParams.get("sdk") !== "0" })));
      }
      // ?fresh=1 looks past the 3 s cache: talk decides on it, and a pane closed a moment ago must not be typed into (#84)
      if (url.pathname === "/api/herdr") return json(traced("herdrAgents()", {}, () => herdrAgents(url.searchParams.get("fresh") === "1")));
      // the herdr tab: the gang's layout in herdr, and "bring it to the front" (WezTerm attached, workspace focused)
      if (url.pathname === "/api/herdr/layout") {
        const sid = url.searchParams.get("session") ?? undefined;
        const cwd = url.searchParams.get("cwd") ?? (sid ? await cwdOfSession(sid) : undefined);
        const repo = cwd?.split("/").find((x) => x.endsWith("-oracle"));
        return json(await cachedRead(`layout:${repo}:${sid}`, url.searchParams.get("fresh") === "1", () => herdrLayout(repo, sid)));
      }
      // the Sessions page: every herdr session (local + remote machines) and what runs in each
      if (url.pathname === "/api/herdr/map") return json(await cachedRead("map", url.searchParams.get("fresh") === "1", () => herdrMap()));
      if (url.pathname === "/api/herdr/show" && req.method === "POST") {
        const b = (await req.json()) as { hsession?: string; workspace?: string; pane?: string };
        if (!b.hsession || !/^[\w.-]+$/.test(b.hsession) || (b.workspace && !/^\w+$/.test(b.workspace)) || (b.pane && !/^\w+:\w+$/.test(b.pane))) return json({ error: "bad herdr session, workspace or pane" }, 400);
        return json(showInWezterm(b.hsession, b.workspace, b.pane));
      }
      // where Fork → run in herdr can go: herdr sessions on this machine (and what is in them), remote machines
      if (url.pathname === "/api/herdr/targets") {
        const sid = url.searchParams.get("session") ?? undefined;
        const cwd = sid ? await cwdOfSession(sid) : undefined;
        const repo = cwd?.split("/").find((x) => x.endsWith("-oracle"));
        // the bot's last answer at once (any of its sessions), then the client asks again with fresh=1
        return json(await cachedRead(`targets:${repo}`, url.searchParams.get("fresh") === "1", () => nativeTargets(repo, sid)));
      }
      // Open in herdr: a session live in a herdr pane -> focus its workspace and open WezTerm attached to it
      const oh = url.pathname.match(/^\/api\/sessions\/([0-9a-f-]{36})\/open-herdr$/);
      if (oh && req.method === "POST") {
        const live = herdrAgents(true).find((a) => a.sessionId === oh[1]);
        if (!live) return json({ error: "this session is not running in herdr (use Fork → run in herdr)" }, 409);
        try {
          return json(showInWezterm(live.hsession, live.pane.split(":")[0], live.pane));
        } catch (e) {
          return json({ error: (e as Error).message }, 500);
        }
      }
      // Summon = Wake for a long run (Nat 2026-11-29: "the summon like open in herdr"; 2026-12-07: "should wake and set
      // sleep short adhoc or longrun"): the SAME session moves to a herdr pane and is kept awake (keep.ts), so purrbot
      // wakes it again when a restart took the pane away. Live already -> brought to the front.
      const sm = url.pathname.match(/^\/api\/sessions\/([0-9a-f-]{36})\/summon$/);
      if (sm && req.method === "POST") {
        const id = sm[1];
        const b = (await req.json().catch(() => ({}))) as { hsession?: string; show?: boolean; quietMin?: number };
        const r = await wakeSession(id, b);
        if (!r.ok) return json({ error: r.error }, r.status);
        const cwd = (await listSessions({ limit: 3000 })).find((x) => x.sessionId === id)?.cwd;
        setKeep(id, { sleep: "longrun", cwd, hsession: r.hsession, pane: r.pane, state: r.summoned === "already" ? "awake" : "waking", note: `awake in herdr ${r.hsession} ${r.pane}`, at: new Date().toISOString(), tries: [], ...(typeof b.quietMin === "number" ? { quietMin: b.quietMin || undefined } : {}) });
        const { ok: _ok, ...rest } = r;
        return json({ ...rest, sessionId: id, sleep: "longrun" });
      }
      // Fork → run in herdr: a copy with a new id, started with `claude --resume <new>` in a new herdr workspace
      // of the bot's herdr session (where its other agents live), then shown in WezTerm. The original stays here.
      const fh = url.pathname.match(/^\/api\/sessions\/([0-9a-f-]{36})\/fork-herdr$/);
      if (fh && req.method === "POST") {
        if (ompSessionFile(fh[1])) return json({ error: "an omp session: Fork and Run in herdr copy Claude Code transcripts only (not built for omp yet). Open it in Terminal, or keep chatting here." }, 409);
        const b = (await req.json().catch(() => ({}))) as { hsession?: string; target?: string; show?: boolean };
        const here = machineName();
        const tSession = b.target?.startsWith(`${here}:`) ? b.target.slice(here.length + 1) : b.hsession;
        // another machine: its claude cannot resume a session whose transcript lives here; the transcript (and
        // the repo state) must travel first, which the herdr board's move/fork does. Not done from purrbot yet.
        if (b.target && !b.target.startsWith(`${here}:`))
          return json({ error: `another machine (${b.target}): the session's transcript must travel there first. Not built in purrbot yet; for now ask that machine's agent or use the herdr board's fork.` }, 409);
        if (tSession) b.hsession = tSession;
        const info = (await listSessions({ limit: 3000 })).find((x) => x.sessionId === fh[1]);
        if (!info?.cwd) return json({ error: "no such session" }, 404);
        try {
          const r = await forkSession(fh[1], { dir: info.cwd, title: `${(info.customTitle || info.summary || "session").slice(0, 60)} (herdr)` });
          if (info.tag) await tagSession(r.sessionId, info.tag).catch(() => {});
          const running = herdrSessions();
          const repo = info.cwd.split("/").find((x) => x.endsWith("-oracle"));
          const near = herdrAgents(true).find((a) => a.cwd && repo && a.cwd.includes(repo));
          if (b.hsession && !running.includes(b.hsession)) return json({ error: `herdr session "${b.hsession}" is not running: start it in herdr first` }, 409);
          const hs = b.hsession ?? near?.hsession ?? running[0];
          if (!hs) return json({ error: "no herdr session is running" }, 409);
          const skip = folderSkips(info.cwd) ? " --dangerously-skip-permissions" : "";
          const ran = runInHerdr(hs, info.cwd, `${spaceLabel(info.cwd)} fork`, paneResume(info.cwd, `${CLAUDE ?? "claude"} --resume ${r.sessionId}${paneModel(info.cwd, r.sessionId)}${skip}`));
          if (b.show !== false) showInWezterm(hs, ran.workspace);
          dlog("session.fork-herdr", fh[1], { to: r.sessionId, ...ran });
          return json({ sessionId: r.sessionId, ...ran });
        } catch (e) {
          return json({ error: (e as Error).message }, 500);
        }
      }
      // Fork: copy the transcript into a new session id. Works while the original is locked by another writer
      // (a herdr pane, a terminal, a running chat turn): the copy has no writer, so it can continue here at once.
      const fk = url.pathname.match(/^\/api\/sessions\/([0-9a-f-]{36})\/fork$/);
      if (fk && req.method === "POST") {
        if (ompSessionFile(fk[1])) return json({ error: "an omp session: Fork and Run in herdr copy Claude Code transcripts only (not built for omp yet). Open it in Terminal, or keep chatting here." }, 409);
        const b = (await req.json().catch(() => ({}))) as { title?: string };
        const info = (await listSessions({ limit: 2000 })).find((x) => x.sessionId === fk[1]);
        if (!info) return json({ error: "no such session" }, 404);
        try {
          const r = await forkSession(fk[1], { ...(info.cwd ? { dir: info.cwd } : {}), ...(b.title ? { title: b.title.slice(0, 120) } : {}) });
          // keep it in the same workspace / bot as the original
          if (info.tag) await tagSession(r.sessionId, info.tag).catch((e) => dlog("session.fork.tag-failed", r.sessionId, String(e)));
          dlog("session.fork", fk[1], { to: r.sessionId, writer: sessionWriter(fk[1]), tag: info.tag ?? null });
          return json({ sessionId: r.sessionId, cwd: info.cwd ?? null });
        } catch (e) {
          return json({ error: (e as Error).message }, 500);
        }
      }
      const fm = url.pathname.match(/^\/api\/sessions\/([0-9a-f-]{36})\/file$/);
      if (fm && req.method === "POST") {
        // file a session under its team bot (by the oracle in its path), so the team workspace lists it
        const b = (await req.json()) as { workspace?: string };
        if (sessionWriter(fm[1])) return json({ error: "this session is running somewhere; file it when it is idle" }, 409);
        const info = (await listSessions({ limit: 2000 })).find((x) => x.sessionId === fm[1]);
        const hit = info?.cwd ? botForPath(info.cwd, b.workspace && b.workspace !== "local" ? b.workspace : undefined) : null;
        if (!hit) return json({ error: "no team workspace has this oracle as a bot" }, 404);
        await tagSession(fm[1], sessionTag(hit.workspace, hit.bot.id));
        dlog("session.filed", fm[1], { workspace: hit.workspace, bot: hit.bot.id });
        return json({ workspace: hit.workspace, bot: hit.bot.id, name: hit.bot.name });
      }
      if (url.pathname === "/api/herdr/move" && req.method === "POST") {
        // close the herdr panes, then file each session under its team bot (same session id: it continues here)
        const b = (await req.json()) as { sessionIds?: string[]; workspace?: string };
        const ids = (b.sessionIds ?? []).filter((x) => /^[0-9a-f-]{36}$/.test(x)).slice(0, 50);
        const live = herdrAgents(true);
        const r = traced("moveFromHerdr()", { n: ids.length }, () => moveFromHerdr(ids));
        const filed: { sessionId: string; workspace: string; bot: string; name: string }[] = [];
        for (const m of r.moved) {
          const cwd = live.find((a) => a.sessionId === m.sessionId)?.cwd ?? "";
          const hit = botForPath(cwd, b.workspace && b.workspace !== "local" ? b.workspace : undefined);
          if (!hit) continue;
          try {
            await tagSession(m.sessionId, sessionTag(hit.workspace, hit.bot.id));
            filed.push({ sessionId: m.sessionId, workspace: hit.workspace, bot: hit.bot.id, name: hit.bot.name });
          } catch (e) {
            dlog("herdr.move.tag-failed", m.sessionId, String(e));
          }
        }
        dlog("herdr.move.filed", null, filed);
        return json({ ...r, filed });
      }
      if (url.pathname.startsWith("/api/bots/")) {
        const key = url.searchParams.get("key") ?? "";
        const folder = url.searchParams.get("folder") ? expandDir(url.searchParams.get("folder")!) : "";
        const scope = url.searchParams.get("scope") === "local" ? "local" : "repo";
        if (url.pathname === "/api/bots/identities" && req.method === "POST") {
          const list = ((await req.json()) as { key: string; folder: string }[]).slice(0, 500);
          return json(Object.fromEntries(list.map((b) => [b.key, identityOf(b.key, b.folder ? expandDir(b.folder) : "")])));
        }
        if (url.pathname === "/api/bots/icon" && req.method === "GET") return serveIcon(key, folder);
        if (url.pathname === "/api/bots/icon" && req.method === "PUT") return json(await setIcon(req, key, folder, scope));
        if (url.pathname === "/api/bots/icon" && req.method === "DELETE") return json(clearIcon(key, folder, scope));
      }
      // scan to pair (pair.ts): the phone link and its QR code for the page. Only this computer, or a device already
      // through the gate (it holds the token), gets here; a new token (POST, renew) stays with the computer itself
      if (url.pathname === "/api/pair" && req.method === "GET") {
        const link = pairLink(PORT);
        return json({ link, qr: link ? pairQrSvg(link) : null, port: PORT, here: !isRemote(req, srv.requestIP(req)?.address) });
      }
      // pairing info for `purrbot pair`: only from this computer itself
      if (url.pathname === "/api/pair" && req.method === "POST") {
        if (isRemote(req, srv.requestIP(req)?.address)) return json({ error: "only from the computer running purrbot" }, 403);
        const b = (await req.json().catch(() => ({}))) as { renew?: boolean };
        return json({ token: pairToken(Boolean(b.renew)), port: PORT });
      }
      // maw plugins as purrbot's API (plugins.ts): GET /api/plugins lists the allowed ones; POST /api/plugins/<name>
      // {args: [...]} runs the same handler `maw <name> ...` runs, and returns its output
      // the audit log (audit.ts): newest first
      if (url.pathname === "/api/audit" && req.method === "GET") return json(readAudit(Number(url.searchParams.get("limit") ?? 200)));
      if (url.pathname === "/api/plugins" && req.method === "GET") return json(listPlugins());
      const pg = url.pathname.match(/^\/api\/plugins\/([\w.-]+)$/);
      if (pg && req.method === "POST") {
        const b = (await req.json().catch(() => ({}))) as { args?: unknown };
        const args = Array.isArray(b.args) ? b.args.map(String) : [];
        const r = await traced("callPlugin()", { name: pg[1], args }, () => callPlugin(pg[1], args));
        dlog("plugin.call", null, { name: pg[1], args, code: r.code });
        return json(r, r.code === 403 ? 403 : r.code === 404 ? 404 : 200);
      }
      if (url.pathname === "/api/machines" && req.method === "GET") return json([...(await machines()), ...(await peerMachines())]);
      const mpane = decodeURIComponent(url.pathname).match(/^\/api\/machines\/([\w.-]+)\/pane\/(w\w+:p\w+)$/);
      if (mpane && req.method === "GET") {
        const n = Number(url.searchParams.get("lines") ?? 60);
        const text = mpane[1].includes("__") ? await peerPaneText(mpane[1], mpane[2], n) : paneText(mpane[1], mpane[2], n);
        return new Response(text, { headers: { "content-type": "text/plain; charset=utf-8" } });
      }
      // Sleep = give a session back to the web (Nat 2026-11-29: "i need it close and adhoc claude -p for each session"):
      // close the herdr pane that holds it (the transcript stays), so the next message wakes it for one turn again. A
      // pane that is working is not closed. A long-run choice ends with it (keep.ts), so it is not woken again.
      const rel = url.pathname.match(/^\/api\/sessions\/([0-9a-f-]{36})\/release$/);
      if (rel && req.method === "POST") {
        const r = sleepSession(rel[1]);
        if (!r.ok) return json({ error: r.error }, r.status);
        if (keepOf(rel[1])?.sleep === "longrun") setKeep(rel[1], null);
        const { ok: _ok, ...rest } = r;
        return json(r.released === "free" ? { ...rest, note: "no herdr pane holds this session" } : rest);
      }
      // How a session lives between messages (keep.ts): GET = its Sleep choice now (saved, or its folder's / Settings'),
      // with the long-run state; POST {sleep: "adhoc" | "short" | "longrun" | null, quietMin?, cwd?} sets it. longrun
      // wakes it in herdr now; adhoc / short put a pane that holds it to sleep first; null = back to the folder's choice.
      if (url.pathname === "/api/keep" && req.method === "GET") return json(readKeep());
      const kp = url.pathname.match(/^\/api\/sessions\/([0-9a-f-]{36})\/keep$/);
      if (kp && req.method === "GET") return json(keepView(kp[1], url.searchParams.get("cwd") ?? keepOf(kp[1])?.cwd));
      if (kp && req.method === "POST") {
        const id = kp[1];
        const b = (await req.json().catch(() => ({}))) as { sleep?: Sleep | null; quietMin?: number; cwd?: string; hsession?: string };
        if (b.sleep != null && !SLEEPS.includes(b.sleep)) return json({ error: `sleep must be one of ${SLEEPS.join(", ")}, or null` }, 400);
        const cwd = b.cwd || keepOf(id)?.cwd || (await listSessions({ limit: 3000 })).find((x) => x.sessionId === id)?.cwd;
        if (b.sleep === "longrun") {
          const r = await wakeSession(id, { hsession: b.hsession, show: false });
          if (!r.ok) return json({ error: r.error }, r.status);
          setKeep(id, { sleep: "longrun", cwd, hsession: r.hsession, pane: r.pane, state: r.summoned === "already" ? "awake" : "waking", note: `awake in herdr ${r.hsession} ${r.pane}`, at: new Date().toISOString(), tries: [], quietMin: b.quietMin || undefined });
          return json(keepView(id, cwd));
        }
        // ad hoc / short / back to the folder's choice: nothing stays awake in herdr for it
        if (herdrAgents(true).some((a) => a.sessionId === id) || wakingIn(id)) {
          const r = sleepSession(id);
          if (!r.ok) return json({ error: r.error }, r.status);
        }
        setKeep(id, b.sleep ? { sleep: b.sleep, cwd } : null);
        return json(keepView(id, cwd));
      }
      // what really runs a session now (Nat 2026-11-29: "can you show current like this", Claude Code's statusline):
      // a herdr pane that holds it → that pane's own bottom lines (its statusline, model, ctx); else the last turn's proof
      const sst = url.pathname.match(/^\/api\/sessions\/([0-9a-f-]{36})\/status$/);
      if (sst && req.method === "GET") {
        const id = sst[1];
        const live = (await herdrAgentsAsync()).find((a) => a.sessionId === id);
        if (live) {
          const rp = Bun.spawn(["herdr", ...herdrArgs(live.hsession), "pane", "read", live.pane, "--source", "visible"], { env: herdrEnv(), stdout: "pipe", stderr: "pipe" });
          const rt = setTimeout(() => rp.kill(), 4000);
          const rout = await new Response(rp.stdout).text();
          clearTimeout(rt);
          const all = rout.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "").split("\n").map((l) => l.replace(/\s+$/, ""));
          // Claude Code draws its input box between two rules; the statusline is what follows the last rule
          const rules = all.map((l, i) => (/^[─━]{20,}/.test(l.trim()) ? i : -1)).filter((i) => i >= 0);
          const tail = (rules.length ? all.slice(rules.at(-1)! + 1) : all.slice(-6)).filter((l) => l.trim());
          return json({ kind: "pane", hsession: live.hsession, pane: live.pane, status: live.status, lines: tail.slice(0, 8) });
        }
        const p = (readProofs(400) as { session?: string; cwd?: string; engine?: string; engineName?: string; dest?: string; model?: string; creds?: string[]; at?: number }[]).find((x) => x.session === id);
        const ctx = p?.cwd ? lastContext(p.cwd, id) : null;
        return json({ kind: "turn", engine: p?.engineName ?? p?.engine ?? null, dest: p?.dest ?? null, model: p?.model ?? null, creds: p?.creds ?? [], ctx, at: p?.at ?? null });
      }
      if (url.pathname === "/api/proof" && req.method === "GET") return json(readProofs(Number(url.searchParams.get("limit") ?? 200)));
      // the sessions started for a subfolder, which ran at its repo's root (#68): the CLI's talk and --resume pick
      if (url.pathname === "/api/proof/started" && req.method === "GET") return json({ sessions: sessionsStartedFor(url.searchParams.get("dir") ?? "") });
      if (url.pathname === "/api/proof/run" && req.method === "POST") {
        const b = (await req.json().catch(() => ({}))) as { token?: string };
        const token = typeof b.token === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(b.token) ? b.token : undefined;
        return json(await runProof(PORT, token));
      }
      if (url.pathname === "/api/github" && req.method === "POST") {
        const b = (await req.json()) as { paths?: string[] };
        return json(githubUrls(Array.isArray(b.paths) ? b.paths.filter((x) => typeof x === "string") : []));
      }
      if (url.pathname === "/api/workspaces" && req.method === "GET")
        return json([{ id: "local", name: "This computer", kind: "local" }, ...listWorkspaces()]);
      if (url.pathname === "/api/config") {
        if (req.method === "PUT") {
          try {
            const c = writeConfig(await req.json());
            modelCache.clear(); // provider model names may have changed
            refreshClaude();
            dlog("app.config", null, c);
            return json(c);
          } catch (e) {
            return json({ error: (e as Error).message }, 400);
          }
        }
        return json(readConfig());
      }
      if (url.pathname === "/api/reset" && req.method === "POST") {
        const r = resetPurrbot((await req.json()) as never);
        dlog("app.reset", null, r);
        return json(r);
      }
      // Team control from the charter (Nat 2026-11-29): each member is awake (a live herdr agent in its folder) or asleep.
      // Wake: its herdr-sleep card if it has one (same argv, --channels too), else `claude --resume <newest>` in its
      // folder, in the charter's herdr session. Sleep: herdr-sleep (transcript kept; refuses a working agent).
      // Asleep members still answer in purrbot, one turn at a time. Only members on this machine; others: their agent.
      // status of members on THIS machine, asked by another purrbot's team page: herdr agents in any session here,
      // plus claude processes in the member's folder that herdr does not recognise
      if (url.pathname === "/api/local/status" && req.method === "POST") {
        const ms = (((await req.json().catch(() => ({}))) as { members?: { name: string; cwd: string }[] }).members ?? []).slice(0, 100);
        const here = herdrAgents(true);
        return json(
          ms.map((m) => {
            const a = here.find((x) => x.cwd && (x.cwd === m.cwd || x.cwd.split("/").pop() === m.cwd.split("/").pop()));
            if (a) return { name: m.name, awake: true, pane: a.pane, status: a.status, herdr: a.hsession };
            const pids = claudeIn(m.cwd);
            return { name: m.name, awake: pids.length > 0, pids, status: pids.length ? `running outside herdr (pid ${pids.join(", ")})` : null };
          }),
        );
      }
      // the same wake / sleep for one member on THIS machine, asked by another purrbot (its team page hands remote
      // members to the purrbot on their own machine: each machine only touches its own agents)
      const lm = url.pathname.match(/^\/api\/local\/(wake|sleep)$/);
      let localWs: ReturnType<typeof getWorkspace> = null;
      if (lm && req.method === "POST") {
        const m = (await req.json().catch(() => ({}))) as { name?: string; cwd?: string; session?: string; token?: string; tokenRef?: string; stateDir?: string; discord?: boolean };
        if (!m.name || !m.cwd) return json({ error: "name and cwd" }, 400);
        // names only (pass entries, account names): never a key
        const okName = (x?: string) => (x && /^[\w./@-]{1,120}$/.test(x) ? x : undefined);
        localWs = { id: "__local__", name: "local", bots: [{ id: "m", name: m.name, cwd: m.cwd, session: m.session, token: okName(m.token), tokenRef: okName(m.tokenRef), stateDir: m.stateDir?.startsWith("/") ? m.stateDir : undefined, discord: m.discord === true }] } as unknown as ReturnType<typeof getWorkspace>;
      }
      // answer Claude Code's first-run "trust this folder?" for a member waiting on it (Nat pressed Wake all and four sat
      // at the question, 2026-11-29). Only when the pane really shows that question; a person clicks it, nothing automatic.
      const tr = url.pathname.match(/^\/api\/workspaces\/([\w.-]+)\/bots\/([\w.-]+)\/trust$/);
      if (tr && req.method === "POST") {
        const b = getWorkspace(tr[1])?.bots.find((x) => x.id === tr[2]);
        if (!b) return json({ error: "no such member" }, 404);
        await herdrAgentsAsync();
        const w = herdrWaiting().find((a) => a.cwd && (a.cwd === b.cwd || a.cwd.startsWith(`${b.cwd}/`)));
        if (!w) return json({ error: "no pane of this member is waiting at a prompt" }, 409);
        const read = Bun.spawnSync(["herdr", ...herdrArgs(w.hsession), "pane", "read", w.pane, "--source", "recent-unwrapped", "--lines", "12"], { env: herdrEnv(), stdout: "pipe", timeout: 4000 }).stdout.toString();
        if (!/trust this folder/i.test(read)) return json({ error: `pane ${w.pane} is waiting, but not at the trust question: answer it there` }, 409);
        Bun.spawnSync(["herdr", ...herdrArgs(w.hsession), "pane", "send-keys", w.pane, "Down", "Enter"], { env: herdrEnv(), timeout: 4000 });
        return json({ did: `trusted ${b.cwd} in ${w.hsession} ${w.pane}` });
      }
      const tm = lm ? ["", "__local__", `bots/m/${lm[1]}`, "m", lm[1]] : url.pathname.match(/^\/api\/workspaces\/([\w.-]+)\/(live|wake-all|sleep-all|start|room-in|room-out|bots\/([\w.-]+)\/(wake|sleep))$/);
      if (tm && (!lm || localWs)) {
        const ws = localWs ?? getWorkspace(tm[1]);
        if (!ws) return json({ error: "no such workspace" }, 404);
        const ms = await machines();
        const isLocal = (b: WsBot) => !b.machine || b.machine.toLowerCase() === HOST_NAME;
        // every running herdr session on this machine (machines() "local" sees one), plus claude panes still at a
        // first-run prompt (no session id yet): those are awake and waiting for someone, not asleep
        const here = [...(await herdrAgentsAsync()), ...herdrWaiting().map((a) => ({ ...a, status: "needs you" }))];
        const sameDir = (cwd: string | undefined, b: WsBot) => Boolean(cwd) && (cwd === b.cwd || cwd!.split("/").pop() === b.cwd.split("/").pop());
        const liveOf = (b: WsBot) => {
          if (isLocal(b)) {
            const a = here.find((x) => sameDir(x.cwd, b));
            return { bot: b.id, name: b.name, machine: b.machine ?? HOST_NAME, local: true, awake: Boolean(a), pane: a?.pane ?? null, status: a?.status ?? null, session: a?.sessionId || null, herdr: a?.hsession ?? null, liveSession: a?.hsession ?? null, ws: a?.workspace ?? null, ...gitWhere(b.cwd) };
          }
          // every saved machine on that host (white has one per herdr session: laris-co, phonebooth-team, nsm ...);
          // the first one only missed pigment, awake in phonebooth-team (2026-11-29)
          const onHost = ms.filter((m) => m.label !== "local" && m.host.toLowerCase().includes(String(b.machine).toLowerCase()));
          const mc = onHost.find((m) => m.agents.some((x) => sameDir(x.cwd, b))) ?? onHost[0];
          const a = mc?.agents.find((x) => sameDir(x.cwd, b));
          // the purrbot on that machine (PURRBOT_PEERS), so Chat runs there, in the member's own session
          const peer = (process.env.PURRBOT_PEERS ?? "").split(",").map((x) => x.trim().replace(/\/$/, "")).find((u) => u && new URL(u).hostname.split(".")[0].toLowerCase() === String(b.machine).toLowerCase()) ?? null;
          return { bot: b.id, name: b.name, machine: String(b.machine), local: false, awake: Boolean(a), pane: a?.pane ?? null, status: a?.status ?? null, session: a?.session ?? null, herdr: mc?.label ?? null, liveSession: a ? (mc?.session ?? null) : null, peer };
        };
        // a long-run member's state as the keeper sees it (keep.ts): awake / waking / stopped / failed
        const keepRow = (b: WsBot) => (b.sleep === "longrun" ? keepOf(memberKey(ws.id, b.id)) : null);
        if (tm[2] === "live" && req.method === "GET") {
          const rows = ws.bots.map((b) => ({ ...liveOf(b), sleep: b.sleep ?? null, keep: keepRow(b) }));
          // a remote member that looks asleep may be running outside herdr's view (started by its full binary path):
          // ask the purrbot on its machine, which also checks processes in the member's folder
          const ask = new Map<string, { name: string; cwd: string; i: number }[]>();
          rows.forEach((r, i) => {
            const peer = (r as { peer?: string | null }).peer;
            if (!r.local && !r.awake && peer) ask.set(peer, [...(ask.get(peer) ?? []), { name: ws.bots[i].name, cwd: ws.bots[i].cwd, i }]);
          });
          await Promise.all(
            [...ask].map(async ([peer, ms]) => {
              const r = await fetch(`${peer}/api/local/status`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ members: ms.map(({ name, cwd }) => ({ name, cwd })) }), signal: AbortSignal.timeout(8000) }).catch(() => null);
              const d = r?.ok ? ((await r.json()) as { awake: boolean; pids?: number[]; status?: string | null }[]) : [];
              d.forEach((x, k) => {
                if (x?.awake) rows[ms[k].i] = { ...rows[ms[k].i], awake: true, status: x.status ?? `running outside herdr (pid ${(x.pids ?? []).join(", ")})` };
              });
            }),
          );
          return json(rows);
        }
        if (req.method !== "POST") return json({ error: "POST" }, 405);
        const label = (b: WsBot) => b.name.replace(/[^\w.-]/g, "-");
        // hint.pane: where the keeper last saw this member (keep.ts). herdr brings a pane back after a restart; when it
        // came back as a plain shell (herdr did not resume its claude), the member is started in it again
        const wake = async (b: WsBot, hint?: { pane?: string }) => {
          const l = liveOf(b);
          if (l.awake) return { ...l, did: "already awake" };
          if (!l.local) return { ...l, did: await viaPeer(b, "wake") };
          // herdr only sees an agent it recognises as claude: a bot started by its full versioned path
          // (~/.local/share/claude/versions/2.1.331) is invisible to it, and an Open then started a SECOND copy with
          // Discord on (pigment on white, 2026-11-29). Any claude process already in this folder means awake.
          // the herdr session it went to sleep from (purrbot records it: herdr-sleep's card does not), else the charter's
          const slept = sleptIn()[label(b)];
          const running = herdrSessions();
          // the charter's session wins; started headless when it is down, never swapped for another team's session
          const want = slept && running.includes(slept) ? slept : b.session ?? null;
          const hs = want ? (ensureHerdrSession(want) ? want : "") : running[0];
          if (!hs) return { ...l, did: want ? `herdr session ${want} would not start` : "no herdr session is running" };
          // a session purrbot just brought up holds panes herdr restored on its own, without the member's keys (token,
          // provider, Discord bot key). Close that pane and start it below the proper way, resuming the same conversation.
          const launchFile = [join(b.cwd, ".discord", "launch.sh"), join(b.cwd, "discord", "launch.sh")].find((f) => existsSync(f));
          const needsKeys = Boolean(paneAuthPrefix(b.cwd, b.token)) || Boolean(b.discord && b.tokenRef) || Boolean(launchFile);
          let reopened = false;
          if (isFresh(hs) && needsKeys) {
            const restored = paneIn(hs, b.cwd);
            if (restored) {
              Bun.spawnSync(["herdr", ...herdrArgs(hs), "pane", "close", restored], { env: herdrEnv(), stdout: "ignore", stderr: "ignore", timeout: 5000 });
              for (let i = 0; i < 20 && claudeIn(b.cwd).length; i++) Bun.sleepSync(250);
              dlog("team.wake", null, { bot: b.id, via: "restored-without-keys", closed: restored });
              reopened = true;
            }
          }
          const pids = claudeIn(b.cwd);
          if (pids.length) return { ...l, awake: true, did: `already running here outside herdr's view (pid ${pids.join(", ")}): not started again` };
          // a pane already in this folder (restored by herdr when its session came back up, or opened by hand): use it
          const there = paneIn(hs, b.cwd);
          const shell = Boolean(there && hint?.pane === there && !herdrAgents(true).some((a) => a.pane === there && a.hsession === hs) && !herdrWaiting().some((a) => a.pane === there && a.hsession === hs));
          if (there && !shell) return { ...l, awake: true, pane: there, did: `already open in ${hs} ${there}: not started again` };
          const reuse = shell ? there : null;
          // a Discord bot body: its own launch script brings the bot key (from pass) and its exact flags. herdr-sleep's
          // card does not carry the key, and a bot woken from it came up with the Discord plugin failed (pigment on white,
          // 2026-11-29, found by white's agent). Same rule as laris-team tools/space-sleep.sh: RESUME=1 <launch.sh>.
          const launch = [join(b.cwd, ".discord", "launch.sh"), join(b.cwd, "discord", "launch.sh")].find((f) => existsSync(f));
          if (launch) {
            // RESUME=1 (laris-team .discord/launch.sh) and RESUME_ID=<newest conversation> (discord/launch.sh scripts
            // resume only with an id: without it pigment would have started a fresh conversation, white's agent 2026-11-29)
            const rid = (await listSessions({ dir: b.cwd, limit: 1 }).catch(() => []))[0]?.sessionId;
            const ran = runInHerdr(hs, b.cwd, b.name, `RESUME=1${rid ? ` RESUME_ID=${rid}` : ""} '${launch}'`);
            dlog("team.wake", null, { bot: b.id, via: "launch.sh", ...ran });
            return { ...l, did: `woke with its launch script (Discord bot key) in ${hs}`, pane: ran.pane };
          }
          // a Discord bot from the charter (Nat's step 5: the charter starts the code, with its token): the Claude account
          // key and the bot key are read by pass on this machine, inside the pane; purrbot never sees them. A sleep card
          // carries neither: thor woken from its card came up with no account key and Discord failed (2026-11-29).
          if (b.discord && b.tokenRef) {
            const rid = (await listSessions({ dir: b.cwd, limit: 1 }).catch(() => []))[0]?.sessionId;
            const q = (x: string) => `'${x.replace(/'/g, "'\\''")}'`;
            const env = [
              ...(b.token ? [`CLAUDE_CODE_OAUTH_TOKEN="$(pass show ${q(`claude/token-${b.token}`)} | head -1)"`] : []),
              `DISCORD_BOT_TOKEN="$(pass show ${q(b.tokenRef)} | head -1)"`,
              `DISCORD_STATE_DIR=${q(b.stateDir ?? join(homedir(), ".claude", "channels", b.name))}`,
            ].join(" ");
            const ran = runInHerdr(hs, b.cwd, b.name, `${env} ${CLAUDE ?? "claude"} --dangerously-skip-permissions --channels=plugin:discord@claude-plugins-official${rid ? ` --resume ${rid}` : ""}${paneModel(b.cwd, rid ?? null, b.token)}`);
            dlog("team.wake", null, { bot: b.id, via: "charter", token: b.token ?? null, tokenRef: b.tokenRef, resume: rid ?? null, ...ran });
            return { ...l, did: `started from its charter (account ${b.token ?? "default"}, Discord on${rid ? `, resuming ${rid.slice(0, 8)}` : ""}) in ${hs}`, pane: ran.pane };
          }
          const hsTool = fleetTool("herdr-sleep");
          const card = existsSync(hsTool) ? Bun.spawnSync([hsTool, "list"], { stdout: "pipe", stderr: "pipe", timeout: 8000 }).stdout.toString() : "";
          const row = card.split("\n").find((x) => x.startsWith(`${label(b)} `) && /\basleep\b/.test(x));
          const cardSid = row?.trim().split(/\s+/)[2] ?? "";
          // a card is usable only if its session has a transcript here: a session that never had a turn was never
          // saved, and `claude --resume` then fails ("No conversation found", found in the charter test 2026-11-29)
          const known = (await listSessions({ dir: b.cwd, limit: 50 }).catch(() => [])).some((x) => x.sessionId.startsWith(cardSid));
          // a folder with its own credentials (prefs / Settings: a provider or a token) resumes the card's session through
          // runInHerdr, so the pane gets those credentials; herdr-sleep wake would start it with the herdr server's env
          const prefix = paneAuthPrefix(b.cwd, b.token);
          if (row && cardSid && known && prefix) {
            const sid = (await listSessions({ dir: b.cwd, limit: 50 }).catch(() => [])).find((x) => x.sessionId.startsWith(cardSid))?.sessionId ?? cardSid;
            const skip = folderSkips(b.cwd) ? " --dangerously-skip-permissions" : "";
            const ran = runInHerdr(hs, b.cwd, b.name, `${prefix}${CLAUDE ?? "claude"} --resume ${sid}${paneModel(b.cwd, sid, b.token)}${skip}`);
            dlog("team.wake", null, { bot: b.id, via: "card+credentials", resume: sid, ...ran });
            return { ...l, did: `woke from its sleep card with its own credentials in ${hs}`, pane: ran.pane };
          }
          if (row && cardSid && known) {
            const r = Bun.spawnSync([fleetTool("herdr-sleep"), "wake", label(b), "--session", hs], { stdout: "pipe", stderr: "pipe", timeout: 60000 });
            dlog("team.wake", null, { bot: b.id, via: "herdr-sleep", rc: r.exitCode });
            return { ...l, did: r.exitCode === 0 ? `woke from its sleep card in ${hs}` : `herdr-sleep wake failed: ${r.stderr.toString().trim().slice(0, 160)}` };
          }
          const newest = (await listSessions({ dir: b.cwd, limit: 1 }).catch(() => []))[0]?.sessionId;
          const skip = folderSkips(b.cwd) ? " --dangerously-skip-permissions" : "";
          const cmd = `${paneAuthPrefix(b.cwd, b.token)}${CLAUDE ?? "claude"}${newest ? ` --resume ${newest}` : ""}${paneModel(b.cwd, newest ?? null, b.token)}${skip}`;
          const ran = reuse ? runInPane(hs, reuse, cmd) : runInHerdr(hs, b.cwd, b.name, cmd);
          dlog("team.wake", null, { bot: b.id, via: "claude", resume: newest ?? null, reused: Boolean(reuse), ...ran });
          return { ...l, did: newest ? `started, resuming ${newest.slice(0, 8)} in ${hs}` : `started fresh in ${hs}`, pane: ran.pane };
        };
        const viaPeer = async (b: WsBot, what: "wake" | "sleep") => {
          const peer = (process.env.PURRBOT_PEERS ?? "").split(",").map((x) => x.trim().replace(/\/$/, "")).find((u) => u && new URL(u).hostname.split(".")[0].toLowerCase() === String(b.machine).toLowerCase());
          if (!peer) return `on ${b.machine}: no purrbot peer for that machine (PURRBOT_PEERS), ask its agent`;
          const r = await fetch(`${peer}/api/local/${what}`, { method: "POST", headers: { "content-type": "application/json", ...(process.env.PURRBOT_PEER_TOKEN ? { authorization: `Bearer ${process.env.PURRBOT_PEER_TOKEN}` } : {}) }, body: JSON.stringify({ name: b.name, cwd: b.cwd, session: b.session, token: b.token, tokenRef: b.tokenRef, stateDir: b.stateDir, discord: b.discord }), signal: AbortSignal.timeout(100000) }).catch((e) => e as Error);
          if (r instanceof Error) return `${b.machine}: ${r.message}`;
          const d = (await r.json().catch(() => ({}))) as { did?: string; error?: string };
          return `${b.machine} (its purrbot): ${d.did ?? d.error ?? `HTTP ${r.status}`}`;
        };
        const sleep = async (b: WsBot) => {
          const l = liveOf(b);
          if (!l.awake) return { ...l, did: "already asleep" };
          if (!l.local) return { ...l, did: await viaPeer(b, "sleep") };
          const hs = l.herdr ?? b.session ?? "";
          // other agents in the same herdr space (embedded-team + esp32 / kru32 / lora in one space): keep the space, or
          // closing it stops them too without a wake card (happened on white 2026-11-29)
          const space = String(l.pane).split(":")[0];
          const shared = herdrAgents(true).filter((a) => a.hsession === hs && a.pane.split(":")[0] === space && a.pane !== l.pane).length > 0;
          const hsTool = fleetTool("herdr-sleep");
          if (!existsSync(hsTool)) {
            // no herdr-sleep here (agentbox): close the pane, the transcript stays; Wake resumes its newest conversation
            const c = Bun.spawnSync(["herdr", ...herdrArgs(hs), "pane", "close", String(l.pane)], { env: herdrEnv(), stdout: "pipe", stderr: "pipe", timeout: 8000 });
            dlog("team.sleep", null, { bot: b.id, pane: l.pane, via: "pane close", rc: c.exitCode });
            if (c.exitCode === 0 && hs) saveSleptIn(label(b), hs);
            return { ...l, did: c.exitCode === 0 ? "asleep (pane closed, transcript kept)" : `could not close ${l.pane}: ${c.stderr.toString().trim().slice(0, 160)}` };
          }
          const r = Bun.spawnSync([hsTool, "sleep", `${l.pane}=${label(b)}`, "--no-bookmark", ...(shared ? ["--keep-space"] : []), ...(hs ? ["--session", hs] : [])], { stdout: "pipe", stderr: "pipe", timeout: 90000 });
          dlog("team.sleep", null, { bot: b.id, pane: l.pane, rc: r.exitCode });
          if (r.exitCode === 0 && hs) saveSleptIn(label(b), hs);
          return { ...l, did: r.exitCode === 0 ? "asleep (transcript kept, wake card written)" : `herdr-sleep refused: ${(r.stderr.toString() || r.stdout.toString()).trim().split("\n").pop()?.slice(0, 160)}` };
        };
        // a long-run member woken or put to sleep from this page: the keeper (keep.ts) follows. A wake the keeper itself
        // asked for (?by=keeper) leaves its entry alone: the keeper counts its own tries.
        const byKeeper = url.searchParams.get("by") === "keeper";
        const kept = (b: WsBot, state: "waking" | "stopped", note: string) => {
          if (b.sleep !== "longrun" || byKeeper || (b.machine && b.machine.toLowerCase() !== HOST_NAME)) return;
          setKeep(memberKey(ws.id, b.id), { sleep: "longrun", cwd: b.cwd, hsession: b.session ?? undefined, member: { ws: ws.id, bot: b.id, name: b.name }, state, note, at: new Date().toISOString(), tries: [], wakingSince: state === "waking" ? Date.now() : undefined });
        };
        const wakeKept = async (b: WsBot) => {
          const r = await wake(b, { pane: url.searchParams.get("pane") ?? undefined });
          kept(b, "waking", `woken from the team page: ${r.did}`);
          return r;
        };
        const sleepKept = async (b: WsBot) => {
          const r = await sleep(b);
          kept(b, "stopped", "put to sleep from the team page: Wake or Start team brings it back");
          return r;
        };
        try {
          if (tm[2] === "wake-all") return json(await Promise.all(ws.bots.map(wakeKept)));
          if (tm[2] === "sleep-all") return json(await Promise.all(ws.bots.map(sleepKept)));
          // Start team (Nat 2026-12-07: "what if we start with team charter?"): as the team file says. Long-run members
          // wake in their herdr session and are kept awake, also after a restart; ad hoc and short ones stay asleep and
          // wake for each message. Nothing awake is put to sleep here.
          if (tm[2] === "start") {
            const words: Record<Sleep, string> = { adhoc: "ad hoc: wakes for each message", short: "short: wakes for each message, warm 5 min after", longrun: "long run" };
            return json(
              await Promise.all(
                ws.bots.map(async (b) => {
                  if (b.sleep === "longrun") return { ...(await wakeKept(b)), sleep: b.sleep };
                  const l = liveOf(b);
                  const did = b.sleep ? (l.awake ? `${words[b.sleep]} (awake now, left as it is)` : words[b.sleep]) : "no sleep: in its team file, left as it is";
                  return { ...l, did, sleep: b.sleep ?? null };
                }),
              ),
            );
          }
          // the awake members on this machine side by side in one herdr space (herdr-room: real panes move, nothing
          // restarts), and back to spaces of their own. One room per herdr session (panes cannot cross sessions).
          if ((tm[2] === "room-in" || tm[2] === "room-out") && !existsSync(fleetTool("herdr-room"))) return json([{ did: "herdr-room is not installed on this machine" }]);
          if (tm[2] === "room-in" || tm[2] === "room-out") {
            const bySession = new Map<string, string[]>();
            for (const b of ws.bots) {
              const l = liveOf(b);
              if (l.local && l.awake && l.herdr) bySession.set(l.herdr, [...(bySession.get(l.herdr) ?? []), b.cwd]);
            }
            if (!bySession.size) return json([{ did: "no awake member on this machine" }]);
            const out = [];
            for (const [hs, cwds] of bySession) {
              const argv = [fleetTool("herdr-room"), tm[2] === "room-in" ? "in" : "out", ws.id, ...(tm[2] === "room-in" ? cwds : []), "--session", hs];
              const r = Bun.spawnSync(argv, { stdout: "pipe", stderr: "pipe", timeout: 60000 });
              dlog("team.room", null, { ws: ws.id, what: tm[2], session: hs, n: cwds.length, rc: r.exitCode });
              out.push({ session: hs, members: cwds.length, did: r.exitCode === 0 ? (tm[2] === "room-in" ? `room "${ws.id}" open in ${hs}` : `back to their own spaces in ${hs}`) : `herdr-room: ${(r.stderr.toString() || r.stdout.toString()).trim().split("\n").pop()?.slice(0, 160)}` });
            }
            return json(out);
          }
          const b = ws.bots.find((x) => x.id === tm[3]);
          if (!b) return json({ error: "no such bot" }, 404);
          return json(tm[4] === "wake" ? await wakeKept(b) : await sleepKept(b));
        } catch (e) {
          return json({ error: (e as Error).message }, 500);
        }
      }
      // Charter build: a new member goes into the charter as a commit on its own branch (charter-write.ts), and into this
      // workspace right away (when its folder exists here). POST {name, role?, body?, machine?, token?}
      // the charter itself, read-only (Nat 2026-11-29: "it should have team charter file display yaml?"): the team file and
      // each member's oracles/<name>/config.yaml as they are in the charter repo, with its HEAD commit
      // the workspace's own team file as a download (only that one file, never a path from the request)
      const cdl = url.pathname.match(/^\/api\/workspaces\/([\w.-]+)\/charter\/file$/);
      if (cdl && req.method === "GET") {
        const ws = getWorkspace(cdl[1]);
        const f = ws && ws.source.type !== "charter" && ws.source.path ? expandDir(ws.source.path) : "";
        if (!f || !existsSync(f) || statSync(f).isDirectory()) return json({ error: "this workspace has no team file" }, 404);
        const name = (f.split("/").pop() ?? "team-file").replace(/[^\w.-]/g, "_");
        return new Response(Bun.file(f), { headers: { "content-disposition": `attachment; filename="${name}"`, "cache-control": "no-store" } });
      }
      const cf = url.pathname.match(/^\/api\/workspaces\/([\w.-]+)\/charter$/);
      if (cf && req.method === "GET") {
        const ws = getWorkspace(cf[1]);
        if (!ws) return json({ error: "no such workspace" }, 404);
        // a team file (fleet YAML) is its own charter: show that one file as it is
        if (ws.source.type !== "charter") {
          const f = ws.source.path ? expandDir(ws.source.path) : "";
          if (!f || !existsSync(f) || statSync(f).isDirectory()) return json({ error: "this workspace has no team file" }, 404);
          const name = f.split("/").pop() ?? f;
          // an OpenBot import .zip printed as garbage text (Nat 2026-12-06): a file that is not text gets its kind, size
          // and a download link instead of its bytes
          const head = new Uint8Array(await Bun.file(f).slice(0, 8000).arrayBuffer());
          if (/\.(zip|gz|tgz|7z|rar)$/i.test(f) || head.includes(0)) {
            const kind = name.match(/\.(zip|gz|tgz|7z|rar)$/i)?.[1].toLowerCase() ?? "binary";
            return json({ repo: f, head: "team file", files: [{ path: name, kind, size: statSync(f).size, download: `/api/workspaces/${cf[1]}/charter/file` }] });
          }
          return json({ repo: f, head: "team file", files: [{ path: name, text: readFileSync(f, "utf8") }] });
        }
        const root = ws.source.path;
        const team = readTeams(root).teams.find((t) => t.name === ws.teams[0]?.name);
        if (!team) return json({ error: "team not found in the charter" }, 404);
        const files: { path: string; text: string }[] = [];
        const add = (rel: string) => {
          const f = join(root, rel);
          if (existsSync(f) && statSync(f).size < 200_000) files.push({ path: rel, text: readFileSync(f, "utf8") });
        };
        add(join("teams", team.file));
        for (const m of team.members) add(join("oracles", m.name, "config.yaml"));
        const head = Bun.spawnSync(["git", "-C", root, "log", "-1", "--format=%h %ad %s", "--date=format:%Y-%m-%d %H:%M"], { stdout: "pipe" }).stdout.toString().trim();
        return json({ repo: root, head, files });
      }
      const cm = url.pathname.match(/^\/api\/workspaces\/([\w.-]+)\/charter\/members$/);
      if (cm && req.method === "POST") {
        const ws = getWorkspace(cm[1]);
        if (!ws) return json({ error: "no such workspace" }, 404);
        if (ws.source.type !== "charter") return json({ error: "not a charter workspace" }, 400);
        const m = (await req.json().catch(() => ({}))) as NewMember;
        const team = ws.teams[0]?.name;
        const teamFile = readTeams(ws.source.path).teams.find((t) => t.name === team)?.file;
        if (!teamFile) return json({ error: `team ${team} not in ${ws.source.path}` }, 400);
        try {
          const r = charterAddMember(ws.source.path, teamFile, m, `purrbot on ${HOST_NAME}`);
          let added: unknown = null;
          if (m.body && existsSync(m.body)) added = addExistingBot(ws.id, { cwd: m.body, name: m.name, title: m.role, token: m.token });
          dlog("charter.add", null, { ws: ws.id, name: m.name, branch: r.branch, commit: r.commit });
          return json({ ...r, inWorkspace: Boolean(added) });
        } catch (e) {
          return json({ error: (e as Error).message }, 400);
        }
      }
      // the "compile check" of a dropped team file (team-check.ts): its kind, errors (no import) and warnings
      if (url.pathname === "/api/workspaces/check" && req.method === "POST") {
        const { path } = (await req.json().catch(() => ({}))) as { path?: string };
        if (!path) return json({ error: "path?" }, 400);
        return json(checkTeamFile(path));
      }
      if (url.pathname === "/api/workspaces/import" && req.method === "POST") {
        try {
          return json(importWorkspace((await req.json()) as never));
        } catch (e) {
          return json({ error: (e as Error).message }, 400);
        }
      }
      if (url.pathname === "/api/bots" && req.method === "POST") {
        try {
          const made = traced("createBot()", {}, async () => createBot((await req.json()) as never));
          const r = await made;
          dlog("app.bot.created", null, { id: r.bot.id, workspace: r.workspace, folder: r.folder });
          // a bot made in a charter workspace goes into the charter too, as a commit on its own branch
          // (Nat 2026-11-29: "ตอนสร้าง bot ใหม่มันก็ต้องไปอัปเดตใน Charter File ด้วย")
          const ws = r.workspace ? getWorkspace(String(r.workspace)) : null;
          if (ws?.source.type === "charter") {
            try {
              const team = ws.teams[0]?.name;
              const file = readTeams(ws.source.path).teams.find((t) => t.name === team)?.file;
              const name = String(r.folder).split("/").pop() ?? r.bot.id;
              if (file) return json({ ...r, charter: charterAddMember(ws.source.path, file, { name, role: r.bot.title, body: String(r.folder), machine: HOST_NAME, token: r.bot.token }, `purrbot New bot on ${HOST_NAME}`) });
            } catch (e) {
              return json({ ...r, charter: { error: (e as Error).message } });
            }
          }
          return json(r);
        } catch (e) {
          return json({ error: (e as Error).message }, 400);
        }
      }
      // ── rooms (group / one-to-one chats with bots) and tasks (a job for one bot) — rooms.ts ──
      if (url.pathname === "/api/rooms" && req.method === "GET") return json(listRooms(url.searchParams.get("workspace") ?? undefined));
      if (url.pathname === "/api/rooms" && req.method === "POST") {
        try {
          return json(createRoom(await req.json()));
        } catch (e) {
          return json({ error: (e as Error).message }, 400);
        }
      }
      const rm = url.pathname.match(/^\/api\/rooms\/([\w-]+)(\/messages)?$/);
      if (rm) {
        try {
          if (!rm[2] && req.method === "GET") return getRoom(rm[1]) ? json(getRoom(rm[1])) : json({ error: "no such room" }, 404);
          if (!rm[2] && req.method === "PUT") return json(updateRoom(rm[1], await req.json()));
          if (rm[2] && req.method === "POST") {
            const b = (await req.json()) as { text?: string; from?: string };
            // a bot posting with curl names itself (from: its id); the browser posts as "you"
            const room = getRoom(rm[1]);
            const bot = b.from && room ? (getWorkspace(room.workspace)?.bots ?? []).find((x) => x.id === b.from || x.name === b.from) : undefined;
            return json(postToRoom(rm[1], bot ? { id: bot.id, name: bot.name } : { id: "you", name: "you" }, b.text ?? "", botTurn));
          }
        } catch (e) {
          return json({ error: (e as Error).message }, 400);
        }
      }
      if (url.pathname === "/api/tasks/stats" && req.method === "GET") return json(taskStats(url.searchParams.get("workspace") ?? undefined));
      if (url.pathname === "/api/tasks" && req.method === "GET") return json(listTasks(url.searchParams.get("workspace") ?? undefined));
      if (url.pathname === "/api/tasks" && req.method === "POST") {
        try {
          const b = (await req.json()) as Parameters<typeof createTask>[0] & { run?: boolean };
          const t = createTask(b);
          return json(b.run ? runTask(t.id, botTurn) : t);
        } catch (e) {
          return json({ error: (e as Error).message }, 400);
        }
      }
      const tkm = url.pathname.match(/^\/api\/tasks\/([\w-]+)(\/run)?$/);
      if (tkm) {
        try {
          if (tkm[2] && req.method === "POST") return json(runTask(tkm[1], botTurn));
          if (!tkm[2] && req.method === "GET") return getTask(tkm[1]) ? json(getTask(tkm[1])) : json({ error: "no such task" }, 404);
          if (!tkm[2] && req.method === "PUT") return json(updateTask(tkm[1], await req.json()));
        } catch (e) {
          return json({ error: (e as Error).message }, 400);
        }
      }
      // your data: what purrbot keeps, where, how big; and all of it (not the transcripts) as one JSON file
      if (url.pathname === "/api/data") return json(dataMap());
      if (url.pathname === "/api/data/import" && req.method === "POST") {
        try {
          return json(importData(await req.json()));
        } catch (e) {
          return json({ error: (e as Error).message }, 400);
        }
      }
      if (url.pathname === "/api/data/export")
        return new Response(JSON.stringify(exportData(), null, 2), { headers: { "content-type": "application/json", "content-disposition": `attachment; filename="purrbot-data-${new Date().toISOString().slice(0, 10)}.json"` } });
      if (url.pathname === "/api/workspaces/new" && req.method === "POST") {
        try {
          return json(createWorkspace(((await req.json()) as { name?: string }).name ?? ""));
        } catch (e) {
          return json({ error: (e as Error).message }, 400);
        }
      }
      const addm = url.pathname.match(/^\/api\/workspaces\/([\w-]+)\/add$/);
      if (addm && req.method === "POST") {
        try {
          return json(addExistingBot(addm[1], (await req.json()) as never));
        } catch (e) {
          return json({ error: (e as Error).message }, 400);
        }
      }
      const wbm = url.pathname.match(/^\/api\/workspaces\/([\w-]+)\/bots\/([\w-]+)$/);
      if (wbm && req.method === "PUT") {
        try {
          return json(updateBot(wbm[1], wbm[2], (await req.json()) as never));
        } catch (e) {
          return json({ error: (e as Error).message }, 400);
        }
      }
      const wsm = url.pathname.match(/^\/api\/workspaces\/([\w-]+)$/);
      if (wsm && req.method === "GET") return json(getWorkspace(wsm[1]) ?? { error: "no such workspace" }, getWorkspace(wsm[1]) ? 200 : 404);
      if (wsm && req.method === "DELETE") {
        deleteWorkspace(wsm[1]);
        return json({ ok: true });
      }
      if (url.pathname === "/api/teams") {
        const cp = url.searchParams.get("path");
        const r = traced("readTeams()", {}, () => (cp ? readTeams(cp.replace(/^~(?=\/|$)/, homedir())) : readTeams()));
        if (!url.searchParams.get("live")) return json(r);
        // the charter is the model; herdr is what runs. Each member is matched to a live agent by its folder name on
        // the charter's machine (any herdr session there); a session name that differs from the charter's is flagged.
        const ms = await machines();
        const hostOf = (m: string | null) => (m ?? "").toLowerCase();
        for (const t of r.teams)
          for (const m of t.members as (Member & { live?: unknown })[]) {
            const want = hostOf(m.machine);
            for (const mc of ms) {
              const onIt = mc.label === "local" ? !want || want === HOST_NAME : want && mc.host.toLowerCase().includes(want);
              if (!onIt) continue;
              const a = mc.agents.find((x) => x.cwd.split("/").pop() === m.name);
              if (a) {
                m.live = { machine: mc.label, pane: a.pane, status: a.status, session: a.session ?? null, herdrSession: mc.session ?? null, drift: m.session && mc.session && m.session !== mc.session ? `charter says ${m.session}, live is ${mc.session}` : null };
                break;
              }
            }
          }
        return json(r);
      }
      if (url.pathname === "/api/upload" && req.method === "POST") return json(await saveUpload(req, url));
      if (url.pathname === "/api/debug/routes") return json(routeStats());
      if (url.pathname === "/api/debug") return debugStream(req, url.searchParams.get("session"));
      if (url.pathname === "/api/debug/client" && req.method === "POST") {
        // the page's own telemetry: errors, websocket states, slow fetches
        const e = (await req.json().catch(() => ({}))) as { kind?: string; session?: string | null; data?: unknown };
        dlog(`app.${String(e.kind ?? "client").replace(/[^\w.-]/g, "").slice(0, 40)}`, e.session ?? null, e.data ?? {});
        return json({ ok: true });
      }
      const w = url.pathname.match(/^\/api\/sessions\/([0-9a-f-]{36})\/(writer|send|meta)$/);
      const rn = url.pathname.match(/^\/api\/sessions\/([0-9a-f-]{36})\/rename$/);
      if (rn && req.method === "POST") {
        const title = String(((await req.json()) as { title?: string }).title ?? "").trim().slice(0, 200);
        if (!title) return json({ error: "empty title" }, 400);
        const busy = sessionWriter(rn[1]);
        if (busy) return json({ error: `this session is being written by ${busy.by}; rename it when that ends` }, 409);
        await renameSession(rn[1], title);
        return json({ ok: true, title });
      }
      // a session's folder and title in one small call (the bell names a session too new for the page's list)
      if (w && w[2] === "meta") {
        const info = (await listSessions({ limit: 3000 })).find((x) => x.sessionId === w[1]);
        return info ? json({ cwd: info.cwd ?? "", title: info.customTitle || info.summary || info.firstPrompt || "" }) : json({ error: "no such session" }, 404);
      }
      if (w && w[2] === "writer") return json({ writer: traced("sessionWriter()", { id: w[1] }, () => sessionWriter(w[1])) });
      if (w && w[2] === "send" && req.method === "POST") {
        const text = String(((await req.json()) as { text?: string }).text ?? "").trim();
        return text ? await traced("sendToLive()", { id: w[1] }, () => sendToLive(w[1], text)) : json({ error: "empty" }, 400);
      }
      if (url.pathname === "/api/omp/models") return json(await traced("omp.models()", {}, () => ompModels()));
      if (url.pathname === "/api/models") {
        const dir = expandDir(url.searchParams.get("cwd") ?? undefined);
        try {
          return json(await traced("models()", { dir }, () => models(dir, parseAuth(url.searchParams.get("auth")))));
        } catch (e) {
          return json({ error: (e as Error).message }, 502);
        }
      }
      if (url.pathname === "/api/prefs") {
        if (req.method === "PUT") {
          const saved = writePrefs(await req.json());
          settleSkipped(); // a folder just set to Skip all: its waiting cards are allowed now
          return json(saved);
        }
        return json(readPrefs());
      }
      if (url.pathname === "/api/info") {
        return json({ host: HOST, port: PORT, machine: HOST_NAME, version: VERSION, sites: [...SITES], claude: CLAUDE ?? "bundled", claudeVersion: CLAUDE_VERSION, configFile: configFile(), charter: process.env.PURRBOT_CHARTER ?? null, uploads: process.env.PURRBOT_UPLOADS ?? null, gateway: process.env.ANTHROPIC_BASE_URL ? new URL(process.env.ANTHROPIC_BASE_URL).host : null, terminals: termStatus() });
      }
      // the other purrbots on the tailnet, tried from here over https (tailnet.ts); the hosted Connect page lists them
      if (url.pathname === "/api/peers" && req.method === "GET") return json({ tailnet: await tailnetPeers(req.headers.get("origin"), PORT, DEFAULT_PORT) });
      if (url.pathname === "/api/sessions" && req.method === "GET") return await sessions(url);
      const m = url.pathname.match(/^\/api\/sessions\/([0-9a-f-]{36})$/);
      if (m && req.method === "GET") return await history(m[1], req.headers.get("if-none-match"));
      if (url.pathname === "/api/turn" && req.method === "POST") return await turn(req, await req.json());
      // the claude -p engine's permission prompt (mcp/approve.ts): the same card as the SDK engines
      if (url.pathname === "/api/approvals/ask" && req.method === "POST") {
        const b = (await req.json()) as { turn?: string; tool?: string; input?: Record<string, unknown>; toolUseId?: string };
        const t = b.turn ? turnAsk.get(b.turn) : undefined;
        if (!t || !b.tool) return json({ behavior: "deny", message: "that turn is not running in purrbot" });
        const r = await t.canUse(b.tool, b.input ?? {}, { signal: t.signal, toolUseID: b.toolUseId });
        return json({ behavior: r.behavior, updatedInput: r.updatedInput, message: r.message });
      }
      if (url.pathname === "/api/approvals" && req.method === "GET") {
        const sid = url.searchParams.get("session");
        return json([...approvals.values()].filter((a) => !sid || a.session === sid).map(({ id, session, cwd, tool, input, at }) => ({ id, session, cwd, tool, input, at })));
      }
      const apm = url.pathname.match(/^\/api\/approvals\/([0-9a-f-]{36})$/);
      if (apm && req.method === "POST") {
        const ap = approvals.get(apm[1]);
        if (!ap) return json({ error: "that approval is no longer waiting" }, 404);
        const b = (await req.json()) as { allow?: boolean; always?: boolean; reason?: string };
        ap.resolve({ allow: Boolean(b.allow), always: Boolean(b.always), reason: b.reason });
        return json({ ok: true });
      }
      // a local image named in a reply (/tmp/x.png ...): shown inline in the chat; images only, loopback server
      if (url.pathname === "/api/file" && req.method === "GET") {
        const fp = expandDir(url.searchParams.get("path") ?? "");
        if (!/\.(png|jpe?g|gif|webp|avif|svg)$/i.test(fp)) return json({ error: "images only" }, 400);
        const f = Bun.file(fp);
        if (!(await f.exists())) return json({ error: "not found" }, 404);
        if (f.size > 40 * 1024 * 1024) return json({ error: "too large" }, 413);
        return new Response(f, { headers: { "cache-control": "no-store" } });
      }
      if (url.pathname === "/api/turn/stop" && req.method === "POST") {
        const b = (await req.json()) as { turnId?: string; sessionId?: string };
        const a = (b.turnId && turns.get(b.turnId)) || (b.sessionId && turns.get(b.sessionId));
        dlog("turn.stop", b.sessionId ?? null, { turnId: b.turnId, found: Boolean(a) });
        if (a) a.abort();
        return json({ stopped: Boolean(a) });
      }
      if (url.pathname === "/api/brain") {
        try {
          if (req.method === "GET") {
            const dir = expandDir(url.searchParams.get("cwd") ?? "");
            return json({ ...brainStatus(dir), ...(brainPending(dir) ?? {}) });
          }
          const b = (await req.json()) as { cwd?: string; on?: boolean };
          if (req.method === "PUT") return json(setBrainOn(expandDir(b.cwd ?? ""), Boolean(b.on)));
        } catch (e) {
          return json({ error: (e as Error).message }, 400);
        }
      }
      if (url.pathname === "/api/brain/search" && req.method === "POST") {
        try {
          const b = (await req.json()) as { cwd?: string; q?: string; k?: number };
          return json(await brainSearch(expandDir(b.cwd ?? ""), String(b.q ?? ""), Math.min(20, Math.max(1, Number(b.k ?? 5)))));
        } catch (e) {
          return json({ error: (e as Error).message }, 400);
        }
      }
      if (url.pathname === "/api/brain/overview") {
        const dir = expandDir(url.searchParams.get("cwd") ?? "");
        return json({ ...(brainOverview(dir) ?? {}), ...(brainPending(dir) ?? {}) });
      }
      if (url.pathname === "/api/brain/node") {
        try {
          return json(brainNode(expandDir(url.searchParams.get("cwd") ?? ""), Number(url.searchParams.get("i") ?? -1)));
        } catch (e) {
          return json({ error: (e as Error).message }, 400);
        }
      }
      if (url.pathname === "/api/brain/graph") {
        try {
          return json(brainGraph(expandDir(url.searchParams.get("cwd") ?? "")));
        } catch (e) {
          return json({ error: (e as Error).message }, 400);
        }
      }
      if (url.pathname === "/api/brain/build" && req.method === "POST" && url.searchParams.get("stream")) {
        // the same build, streamed as NDJSON: every line maw brain prints, then the result
        const b = (await req.json()) as { cwd?: string; name?: string; title?: string; model?: string; workspace?: string };
        const folder = expandDir(b.cwd ?? "");
        const ws = b.workspace ? getWorkspace(b.workspace) : null;
        const enc = new TextEncoder();
        return new Response(
          new ReadableStream({
            async start(ctrl) {
              const send = (o: unknown) => ctrl.enqueue(enc.encode(JSON.stringify(o) + "\n"));
              try {
                const r = await brainBuild(
                  { name: b.name || folder.split("/").pop() || "bot", title: b.title, folder, model: b.model, team: ws?.name, mates: ws?.bots.filter((x) => x.cwd !== folder).slice(0, 12).map((x) => ({ name: x.name, title: x.title })) },
                  (line) => send({ type: "log", line: line.slice(0, 300) }),
                );
                send({ type: "done", status: r });
              } catch (e) {
                send({ type: "error", message: (e as Error).message });
              }
              ctrl.close();
            },
          }),
          { headers: { "content-type": "application/x-ndjson" } },
        );
      }
      if (url.pathname === "/api/brain/build" && req.method === "POST") {
        try {
          const b = (await req.json()) as { cwd?: string; name?: string; title?: string; model?: string; workspace?: string };
          const folder = expandDir(b.cwd ?? "");
          if (!existsSync(folder)) return json({ error: `no such folder: ${folder}` }, 400);
          const ws = b.workspace ? getWorkspace(b.workspace) : null;
          const r = await traced("brainBuild()", { folder }, () =>
            brainBuild({
              name: b.name || folder.split("/").pop() || "bot",
              title: b.title,
              folder,
              model: b.model,
              team: ws?.name,
              mates: ws?.bots.filter((x) => x.cwd !== folder).slice(0, 12).map((x) => ({ name: x.name, title: x.title })),
            }),
          );
          return json(r);
        } catch (e) {
          return json({ error: (e as Error).message }, 400);
        }
      }
      // Orchestra: the bot's tree (main + worktrees), and sync = ask every worktree, collect, hand to main
      if (url.pathname === "/api/orchestra/tree") {
        const bot = findBot(url.searchParams.get("ws") ?? "", url.searchParams.get("bot") ?? "");
        if (!bot) return json({ error: "no such bot in that workspace" }, 404);
        const t = await botTree(url.searchParams.get("ws")!, bot, (id) => sessionWriter(id));
        return json({ ...t, report: syncReport(t) });
      }
      if (url.pathname === "/api/orchestra/sync" && req.method === "POST") {
        const b = (await req.json()) as { ws?: string; bot?: string; ask?: string; minutes?: number };
        const bot = findBot(b.ws ?? "", b.bot ?? "");
        if (!bot) return json({ error: "no such bot in that workspace" }, 404);
        const s = await startSync(b.ws!, bot, { ask: b.ask, minutes: b.minutes }, syncDeps);
        dlog("orchestra.sync", s.main, { id: s.id, bot: bot.id, worktrees: s.reports.length });
        return json(s);
      }
      if (url.pathname === "/api/orchestra/send" && req.method === "POST") {
        const b = (await req.json()) as { ws?: string; bot?: string; to?: string; text?: string; replyTo?: unknown; from?: string };
        const bot = findBot(b.ws ?? "", b.bot ?? "");
        const rt = b.replyTo as { hsession?: string; pane?: string; session?: string; turn?: string } | undefined;
        const rtSession = rt?.session && /^[0-9a-f-]{36}$/.test(rt.session) ? rt.session : rt?.turn ? turnSession.get(String(rt.turn)) : undefined;
        if (rt?.turn && !rtSession) return json({ error: "replyTo turn is not known (has that turn started?)" }, 400);
        const replyTo = rtSession
          ? { session: rtSession }
          : rt?.pane && /^[\w:]+$/.test(rt.pane)
            ? { pane: rt.pane, hsession: rt.hsession && /^[\w.-]+$/.test(rt.hsession) ? rt.hsession : undefined }
            : undefined;
        const text = String(b.text ?? "").trim();
        if (!bot) return json({ error: "no such bot in that workspace" }, 404);
        if (!text) return json({ error: "empty" }, 400);
        // ⌘J to "all" from Nat: like sync - every worktree answers, purrbot collects the answers and hands them to
        // main, and main sums up and sends next steps (Nat: "no one make action" when each only answered in place)
        // Nat's ⌘J to "all": every worktree gets it with the exact command to send its answer to main itself
        // (Nat: "guide all to purrbot send to bce88ac2 ... it can!"); main gets each report as a turn
        if (String(b.to) === "all" && !replyTo) {
          const sent = await sendTo(b.ws!, bot, "all", text.slice(0, 4000), syncDeps, undefined, typeof b.from === "string" ? b.from : "Nat", {
            worktreesOnly: true,
            guide: (mainId) =>
              mainId
                ? `(Do what is asked. Then send your answer to ${bot.name}'s main session yourself, with exactly this command:\n` +
                  `purrbot send ${bot.id} "<your answer, a few lines>" --to ${mainId} --ws ${b.ws} --no-reply\n` +
                  "Main collects every worktree's answer, sums up for Nat and sends next steps.)"
                : "(Answer here in this session: Nat reads it in purrbot.)",
          });
          return json({ sent });
        }
        try {
          const sent = await sendTo(b.ws!, bot, String(b.to ?? "main"), text.slice(0, 8000), syncDeps, replyTo, typeof b.from === "string" ? b.from : undefined);
          dlog("orchestra.send", null, { bot: bot.id, to: b.to, sent: sent.map((x) => `${x.session.slice(0, 8)}:${x.how}`) });
          return json({ sent });
        } catch (e) {
          return json({ error: (e as Error).message }, 400);
        }
      }
      if (url.pathname === "/api/orchestra/reply" && req.method === "POST") {
        const b = (await req.json()) as { session?: string; text?: string };
        if (!b.session || !/^[0-9a-f-]{36}$/.test(b.session) || !String(b.text ?? "").trim()) return json({ error: "reply needs {session, text}" }, 400);
        void deliverToSession(b.session, String(b.text).slice(0, 12000), syncDeps);
        return json({ ok: true, queued: true });
      }
      const om = url.pathname.match(/^\/api\/orchestra\/sync\/([a-z0-9]{6})(\/report)?$/);
      if (om && !om[2]) return syncs.has(om[1]) ? json(syncs.get(om[1])) : json({ error: "no such sync" }, 404);
      if (om && om[2] && req.method === "POST") {
        const b = (await req.json()) as { session?: string; text?: string };
        const s = addReport(om[1], String(b.session ?? ""), String(b.text ?? ""), syncDeps);
        return s ? json({ ok: true, waiting: s.reports.filter((r) => r.at === null).length, delivered: s.delivered }) : json({ error: "no such sync or session" }, 404);
      }
      if (url.pathname.startsWith("/api/")) return json({ error: "not found" }, 404);
      const file = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
      if (!file.includes("..")) {
        const f = Bun.file(join(PUBLIC, file));
        // only hashed chunks (assets/) never change; the shell and plain public files (sounds, icons) revalidate,
        // or a changed file under the same name never reaches the browser (the awaken wait loop did that)
        if (await f.exists())
          return new Response(f, { headers: { "cache-control": file.startsWith("assets/") ? "public, max-age=31536000, immutable" : "no-cache" } });
      }
      // a missing chunk is a 404, not the app shell (HTML as a module script is a confusing error)
      if (url.pathname.startsWith("/assets/")) return new Response("not found", { status: 404 });
      // single-page app: unknown paths get the app shell
      const shell = Bun.file(join(PUBLIC, "index.html"));
      if (await shell.exists()) return new Response(shell, { headers: { "cache-control": "no-cache" } });
      return new Response("purrbot: run `bun run build` first", { status: 503 });
    } catch (err) {
      return json({ error: String((err as Error)?.message ?? err) }, 500);
    }
  }
}
console.log(`purrbot on http://${server.hostname}:${server.port}`);
// What every live session is doing (GET /api/session-states, read by the MQTT plugin): its herdr pane plus purrbot's
// own turns and approvals, in the Office's words (web/src/office/model.ts stateOf): asks you > working > live and idle.
type SessionState = { session: string; state: "need" | "work" | "idle"; title?: string; bot?: string; cwd?: string; pane?: string; hsession?: string };
async function sessionStates(): Promise<SessionState[]> {
  const asks = new Set([...approvals.values()].map((a) => a.session).filter((x): x is string => Boolean(x)));
  const out = new Map<string, SessionState>();
  for (const a of await herdrAgentsAsync()) {
    const state = asks.has(a.sessionId) || a.status === "blocked" ? "need" : chatBusy.has(a.sessionId) || a.status === "working" ? "work" : "idle";
    out.set(a.sessionId, { session: a.sessionId, state, title: a.title.replace(/^[^\p{L}\p{N}]+/u, "").trim() || undefined, bot: a.cwd ? botKeyOf(a.cwd).name : undefined, cwd: a.cwd || undefined, pane: a.pane, hsession: a.hsession });
  }
  for (const id of chatBusy.local) if (!out.has(id)) out.set(id, { session: id, state: asks.has(id) ? "need" : "work" });
  for (const id of asks) if (!out.has(id)) out.set(id, { session: id, state: "need" });
  return [...out.values()];
}
// the plugins that are on (config.json "plugins"), each as its own process; they stop when purrbot does
void startPlugins({ port: PORT, machine: HOST_NAME });
// New chat's repo list (repos.ts): ghq walks the whole tree (6 s on m5), so walk once, a little after start, and a
// person opening New chat gets the list at once
setTimeout(warmRepos, 15_000).unref?.();
// long-run sessions stay awake across restarts of herdr, the machine or the container (keep.ts): a pass every 30 s.
// It only acts on sessions someone set to long run here; PURRBOT_KEEPER=0 turns it off.
if (process.env.PURRBOT_KEEPER !== "0")
  startKeeper({
    agents: () => herdrAgents(true),
    waiting: () => herdrWaiting(),
    starting: (id) => Boolean(summoned.has(id) && wakingIn(id)),
    wake: async (id, hs, pane) => {
      const r = await wakeSession(id, { hsession: hs, show: false, pane });
      return r.ok ? { ok: true, hsession: r.hsession, pane: r.pane } : { ok: false, error: r.error };
    },
    sleep: async (id) => {
      const r = sleepSession(id);
      return r.ok ? { ok: true } : { ok: false, error: r.error };
    },
    ensureHerdr: (hs) => ensureHerdrSession(hs),
    generation: (hs) => herdrGeneration(hs),
    // team members whose team file says sleep: longrun (workspaces.ts), woken through the team page's own route, so
    // the keeper starts a member exactly as Wake does: its herdr session, its keys, its newest conversation
    members: () => longRunMembers(HOST_NAME),
    wakeMember: async (ws, bot, pane) => {
      const q = `by=keeper${pane ? `&pane=${encodeURIComponent(pane)}` : ""}`;
      const r = await fetch(`http://127.0.0.1:${PORT}/api/workspaces/${encodeURIComponent(ws)}/bots/${encodeURIComponent(bot)}/wake?${q}`, { method: "POST", signal: AbortSignal.timeout(120_000) }).catch((e) => e as Error);
      if (r instanceof Error) return { ok: false, error: r.message };
      const d = (await r.json().catch(() => ({}))) as { did?: string; error?: string; pane?: string | null; awake?: boolean; herdr?: string | null };
      // started (a pane came back) or already running in its folder: both hold; anything else is a failed wake
      return r.ok && (d.pane || d.awake) ? { ok: true, pane: d.pane ?? undefined } : { ok: false, error: d.error ?? d.did ?? `HTTP ${r.status}` };
    },
    quietMs: (id, cwd) => {
      if (!cwd) return null;
      try {
        return Date.now() - statSync(claudeFile(cwd, id)).mtimeMs;
      } catch {
        return null;
      }
    },
  });
// where a phone or another machine opens it (Nat: "can show not 127 but show like ip / or tailscale"): every
// `tailscale serve` entry that proxies to this port, and this machine's tailnet IP. Nothing printed when there is none.
try {
  const st = Bun.spawnSync(["tailscale", "serve", "status", "--json"], { stdout: "pipe", stderr: "pipe", timeout: 3000 });
  const web = (JSON.parse(st.stdout.toString() || "{}") as { Web?: Record<string, { Handlers?: Record<string, { Proxy?: string }> }> }).Web ?? {};
  let served = 0;
  for (const [hostPort, v] of Object.entries(web))
    if (Object.values(v.Handlers ?? {}).some((h) => (h.Proxy ?? "").replace(/\/$/, "").endsWith(`:${server.port}`)))
      console.log(`         tailnet https://${hostPort.replace(/:443$/, "")}`), served++;
  const ip = Bun.spawnSync(["tailscale", "ip", "-4"], { stdout: "pipe", stderr: "pipe", timeout: 3000 }).stdout.toString().trim().split("\n")[0];
  if (ip && served) console.log(`         tailnet IP ${ip}`);
  else if (ip) console.log(`         tailnet IP ${ip}, not served yet: tailscale serve --bg --https=${Number(server.port) + 1} http://127.0.0.1:${server.port}`);
} catch {}
for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => { endAll(); process.exit(0); });
