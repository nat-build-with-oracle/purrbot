// purrbot server: plain HTTP on 127.0.0.1.
//   GET  /api/sessions          -> listSessions()            (load: pick a session)
//   GET  /api/sessions/:id      -> getSessionMessages()      (load: its history; the end of a huge one, transcript-tail.ts)
//   POST /api/turn              -> query() one turn, NDJSON  (start a new session, or resume one)
//   GET  /api/info              -> server facts for the footer
//   GET  /api/peers             -> the other purrbots on the tailnet (tailnet.ts; the hosted Connect page)
//   WS   /api/term?session=&cwd= -> Terminal view: `claude --resume <id>` in a PTY (terminals.ts)
// One query() per turn: start = no resume, continue = resume: sessionId. No background sessions.
import { withGone } from "./sessions/folder-gone";
import { logProof, turnProof } from "./sessions/proof";
import { noteOrigin, noteOwner, originFields, originOf } from "./sessions/origin";
import { registerSessionIndex, SessionIndex } from "./sessions/index";
import { watchSessions } from "./sessions/watch";
import { emit } from "./core/bus";
import { whoOf } from "./http/http";
import { memoryPrompt, remember, speakerLine } from "./sessions/bot-memory";
import { fencePrefix, freeTurnSlot, overDisk, sweepFenced, takeTurnSlot, userLimits } from "./engines/user-limits";
import { adminAnswers, scratchOf, scratchRefusal, USER_DENIED_TOOLS, USER_TOOLS, userSandbox, userTurnArgs, userTurnEnv } from "./engines/user-sandbox";
import { userPermission } from "./workspaces/config";
import { deps as roleDeps, ruleFor, unclassified } from "./http/roles";
import { loadRecall, saveRecall } from "./core/brain";
import { existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, closeSync, realpathSync, renameSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { homedir, userInfo } from "node:os";
import { join } from "node:path";
import { listSessions, query, tagSession, type SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { listWithoutProbes } from "./engines/probe-sessions";
import { fillCwd } from "./sessions/session-cwd";
import { claudeFile, recordSession, subNote, turnHome } from "./sessions/session-home";
import { warmRepos } from "./workspaces/repos";
import { approvalHook, closeWarm, openWarm, parkWarm, poolLog, releaseWarm, takeWarm, warmTurn, type Warm } from "./engines/pool";
import { parseArgs, withThinkingSummary } from "./engines/cli";
import { brainSearch, brainStatus, type Recall, recallPrompt } from "./core/brain";
import { readConfig } from "./workspaces/config";
import { dataDir } from "./core/datadir";
import { dlog, envNames, otelEnv, traced } from "./core/debug";
import { envFor, herdrEnv, paneResume, parseAuth } from "./core/env";
import { startPlugins } from "./host/plugin-manager";
import { botKeyOf } from "../web/src/lib/bots";
import { type SyncDeps } from "./core/orchestra";
import { cliTurn } from "./engines/cli-claude";
import { blocks } from "./engines/turn-blocks";
import { acpTurn, ompAcpTurn } from "./engines/acp";
import { engineHistory, engineSessionOf, engineTranscript, listEngineSessions, recorded } from "./engines/engine-sessions";
import { pickEngine } from "./engines/registry";
import { listOmpSessions, ompBin, ompHistory, ompSessionFile, ompTurn } from "./engines/omp";
import { settleTasks, type BotTurn } from "./workspaces/rooms";
import { ensureHerdrSession, herdrAgents, invalidateHerdrCache, herdrAgentsAsync, herdrWaiting, herdrArgs, herdrSessions, PANE, runInHerdr, runInPane, showInWezterm, spaceLabel } from "./herdr/herdr";
import { shell } from "./http/http";
import { status } from "elysia";
import type { TurnEvent, TurnRequest } from "./models/chat";
import { expandDir } from "./core/paths";
import { sessionRoutes } from "./routes/sessions";
import { herdrRoutes } from "./routes/herdr";
import { systemRoutes } from "./routes/system";
import { eventRoutes } from "./routes/events";
import { configRoutes } from "./routes/config";
import { pluginRoutes } from "./routes/plugins";
import { roomRoutes } from "./routes/rooms";
import { teamRoutes } from "./routes/team";
import { brainRoutes } from "./routes/brain";
import { chatRoutes } from "./routes/chat";
import { debugRoutes } from "./routes/debug";
import { timingRoutes } from "./routes/timings";
import { orchestraRoutes } from "./routes/orchestra";
import { staticRoutes } from "./routes/static";
import { termRoutes } from "./routes/term";
import { userRoutes } from "./routes/users";
import { signinRoutes } from "./routes/signin";
import { mcpRoutes } from "./routes/mcp";
import { docs } from "./http/openapi";
import { autoHead } from "elysia/auto-head";
import { engineFor, engineOfSleep, herdrGeneration, keepOf, memberKey, startKeeper, type Sleep } from "./sessions/keep";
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
import { botForPath, getWorkspace, longRunMembers, memberIn, sessionTag } from "./workspaces/workspaces";
import { readPrefs } from "./workspaces/prefs";
import { lastLine } from "./sessions/last-line";
import { sessionMessages } from "./sessions/transcript-tail";
import { contentFor } from "./sessions/uploads";
import { tokensOf, TurnClock } from "./sessions/timings";
import { endAll, type TermSocketData, termHandlers, termRunning, termType } from "./herdr/terminals";

const HOST = "127.0.0.1";
const DEFAULT_PORT = 4747;
const PORT = Number(process.env.PURRBOT_PORT ?? DEFAULT_PORT);
// package.json's version, in /api/info: `purrbot status` and `purrbot doctor` compare it with the CLI's own
const VERSION = (JSON.parse(readFileSync(join(import.meta.dir, "..", "package.json"), "utf8")) as { version?: string }).version ?? null;
// herdr-sleep / herdr-room: on PATH, else the user's own ~/.local/bin. Not purrbot's HOME: a purrbot with its own
// HOME (a demo) has no ~/.local/bin, and Open failed with ENOENT (found 2026-11-29 on the demo instance).
function fleetTool(name: string): string {
  return Bun.which(name) ?? join(userInfo().homedir, ".local", "bin", name);
}

const PUBLIC = join(import.meta.dir, "..", "dist");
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

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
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
  return lastLine(f, (l) => {
    if (!l.includes('"usage"')) return null;
    try {
      const u = JSON.parse(l)?.message?.usage;
      return u && typeof u.input_tokens === "number" ? u.input_tokens + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) : null;
    } catch {
      return null;
    }
  }, 1024 * 1024);
}

// the model a session's last answer came from (its transcript in ~/.claude/projects), or null when it never answered.
// Read from the end: its last 1 MB usually holds it, a session that ends in big tool results may need more (null would
// make purrbot pick a model for a session that already has one). Never the whole file: over 2 GB that read fails.
export function lastModel(cwd: string, sessionId: string): string | null {
  if (!/^[0-9a-f-]{36}$/.test(sessionId)) return null;
  const f = claudeFile(cwd, sessionId);
  if (!existsSync(f)) return null;
  return lastLine(f, (l) => [...l.matchAll(/"model":"([^"]+)"/g)].map((m) => m[1]).filter((m) => m !== "<synthetic>").at(-1) ?? null, 256 * 1024 * 1024);
}

const probeState = { rowsPerChat: 1 }; // rows it took to reach a full page of real chats last time (probe-sessions.ts)
// The list across all folders comes from the session index (sessions/index.ts): kept between calls, fresh by the
// transcript watcher (sessions/watch.ts). A folder's own list is still read as asked (the SDK reads one folder only).
const INDEX_ROWS = 3000;
export const sessionIndex = new SessionIndex(() => sessionsInner({ limit: INDEX_ROWS }));
async function sessions(q: { limit?: number; dir?: string } = {}) {
  if (q.dir) return traced("sessions()", { dir: q.dir }, () => sessionsInner(q));
  return traced("sessions(index)", {}, async () => {
    const snap = await sessionIndex.list();
    // who started each one is read now (origins.json is cached by mtime), so it is never older than the rows
    return snap.rows.slice(0, q.limit ?? 50).map((r) => withGone({ ...r, ...originFields(r.sessionId) }));
  });
}
async function sessionsInner(q: { limit?: number; dir?: string }) {
  const dir = q.dir || undefined;
  const limit = q.limit ?? 50;
  // a folder's own list is as asked; the list across all folders leaves out the automated probe sessions (probe-sessions.ts).
  // Rows the SDK lists without a folder get the one their transcript holds (session-cwd.ts), before the probe check.
  const withCwd = <T extends { sessionId: string; cwd?: string | null }>(rows: T[]) => traced("fillCwd()", { rows: rows.length }, () => fillCwd(rows));
  const list = dir
    ? await traced("sdk.listSessions()", { dir, limit }, async () => withCwd(await listSessions({ dir: expandDir(dir), limit })))
    : await traced("sdk.listSessions()", { dir: "(all)", limit }, () => listWithoutProbes(limit, async (n) => withCwd(await listSessions({ limit: n })), probeState));
  // omp sessions live in their own store; merged in by time, marked engine: "omp"
  const omp = traced("omp.listSessions()", { dir: dir ?? "(all)" }, () => listOmpSessions(dir ? expandDir(dir) : undefined, limit));
  // an engine plugin's sessions: the transcripts purrbot keeps for them (engine-sessions.ts), marked with the engine
  const plugins = traced("engine.listSessions()", { dir: dir ?? "(all)" }, () => listEngineSessions(dir ? expandDir(dir) : undefined, limit));
  // who started each one (origin.ts): what the web's Home and History sort "yours" from the rest by
  return [...list, ...omp, ...plugins]
    .sort((a, b) => b.lastModified - a.lastModified)
    .slice(0, limit)
    .map((r) => withGone({ ...r, ...originFields(r.sessionId) }));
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
/** a transcript's version, size + mtime (null: no transcript file) */
function transcriptVersion(id: string): string | null {
  const f = findTranscript(id);
  const st = f ? statSync(f, { throwIfNoEntry: false }) : undefined;
  return st ? `${st.size}-${Math.floor(st.mtimeMs)}` : null;
}
async function parsedHistory(id: string): Promise<{ version: string | null; out: unknown[] }> {
  const version = transcriptVersion(id);
  const hit = version ? loaded.get(id) : undefined;
  if (hit && hit.version === version) return { version, out: await hit.out };
  const out = traced("sdk.getSessionMessages()", { id }, () => sessionMessages(id, findTranscript(id))).then((messages) =>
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

// A session's messages and the version the page sends back (If-None-Match); notModified = that version is current
// (the route answers 304 with the etag, and sets the etag header on a 200).
async function history(id: string, ifNoneMatch?: string | null): Promise<{ etag: string | null; notModified: boolean; messages: unknown[] }> {
  const om = ompHistory(id) ?? engineHistory(id);
  if (om) return { etag: null, notModified: false, messages: om.map((m) => ({ role: m.type, uuid: m.uuid, model: m.message.model, blocks: blocks(m.message) })) };
  // 304 before any parse: the version is the file's size + mtime, so an unchanged transcript is answered from a stat.
  // Only HISTORY_KEEP parses stay in memory; Oracle Chat asks for 18 sessions at once, so a check that parsed first
  // re-read every transcript on every page load (a 513 MB one took 3 s; the list took 3-6 s, m5 2026-12-18).
  const recallVersion = loadRecall(id).length;
  const before = transcriptVersion(id);
  if (before && ifNoneMatch === `"${before}-r${recallVersion}"`) return { etag: ifNoneMatch, notModified: true, messages: [] };
  const { version, out } = await parsedHistory(id);
  const etag = version ? `"${version}-r${recallVersion}"` : null;
  if (etag && ifNoneMatch === etag) return { etag, notModified: true, messages: [] };
  return { etag, notModified: false, messages: historyBody(id, out) };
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
    return res;
  }
  return out;
}

// approvals waiting for the human: a tool call Claude Code wants to make, held until Allow / Deny (or 15 min)
// "Always allow <tool>" lasts for the SESSION, not just the turn it was clicked in (EP3 recording 2026-11-29: the next
// turn of the same session asked for Write again). Kept in memory: a server restart forgets it, as the card says.
const sessionAllow = new Map<string, Set<string>>();
// adminOnly: a user's turn asking for a tool that writes, runs or fetches: an admin answers, not the user (user-sandbox.ts)
type Approval = { id: string; session: string | null; cwd: string; tool: string; input: unknown; at: number; adminOnly?: boolean; resolve: (a: { allow: boolean; always?: boolean; reason?: string }) => void };
const approvals = new Map<string, Approval>();
function newApproval(session: string | null, tool: string, input: unknown, cwd = "", adminOnly = false): Approval {
  const ap = { id: crypto.randomUUID(), session, cwd, tool, input, at: Date.now(), ...(adminOnly ? { adminOnly } : {}), resolve: () => {} } as Approval;
  approvals.set(ap.id, ap);
  emit({ type: "approvals.changed", ids: session ? [session] : [] });
  return ap;
}
function waitApproval(ap: Approval, signal: AbortSignal) {
  return new Promise<{ allow: boolean; always?: boolean; reason?: string }>((resolve) => {
    const done = (a: { allow: boolean; always?: boolean; reason?: string }) => {
      clearTimeout(timer);
      approvals.delete(ap.id);
      emit({ type: "approvals.changed", ids: ap.session ? [ap.session] : [] });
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
function turnIdOf(body: { turnId?: string | null }) {
  let t = turnIds.get(body);
  if (!t) turnIds.set(body, (t = typeof body.turnId === "string" && body.turnId ? body.turnId.slice(0, 64) : crypto.randomUUID()));
  return t;
}
// turn id -> session id, once the turn has started (for replyTo: {turn})
export const turnSession = new Map<string, string>();

// the route (routes/chat.ts) validated the body against TurnRequest; early refusals are status() answers in its map
async function turn(req: Request, body: TurnRequest) {
  const arrived = Date.now(); // timings (#146): the turn starts when its request comes in
  const prompt = (body.prompt ?? "").trim();
  // who runs this turn (identity.ts): a person with role user runs fenced in (user-sandbox.ts), every turn
  const person = whoOf(req);
  if (!prompt) return status(400, { error: "empty prompt" });
  const asked = expandDir(body.cwd);
  if (!existsSync(asked) || !statSync(asked).isDirectory()) return status(400, { error: `no such folder: ${asked}` });
  // fenced: a person with role user, and ANY turn in a person's own folder, an admin's too (review 4 #1: files they left
  // there steered or ran an admin turn). Everything below that limits a user's turn keys on this.
  const scratch = scratchOf(asked);
  const userTurn = Boolean(person && person.role === "user") || Boolean(scratch);
  const fence = userTurn ? userSandbox() : null;
  // a new session asked for a folder inside a repo starts at the repo's root, so its transcript sits with the repo's
  // other sessions in ~/.claude/projects (session-home.ts); the model is told the folder it was asked for
  // a user's turn stays in their own scratch folder (roles.ts put it there): never lifted to the repo root
  const home = userTurn ? { cwd: asked, sub: "" } : turnHome(asked, body.sessionId ?? undefined);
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
    return status(400, { error: (e as Error).message });
  }
  // a workspace bot brings its soul (appended to the system prompt) and its default model
  const wsBot = body.workspace && body.bot ? getWorkspace(body.workspace)?.bots.find((b) => b.id === body.bot) : undefined;
  // engine: "cli" (default, Nat 2026-11-29) runs plain `claude -p` (cli-claude.ts), one process per turn, approvals by
  // permission mode only; "pool" keeps this session's process warm for 5 min after the turn; "oneshot" = one SDK process
  // per turn. A debug turn always runs one-shot (its debug file belongs to one process).
  // which engine: the turn's own (tests, hub) > an omp session stays omp, an engine plugin's stays on that plugin >
  // the session's Sleep choice > the folder's (prefs.engine) > Settings. Picked before the model: omp and engine
  // plugins choose their own model. An engine plugin (registry.ts) runs its ACP agent the way omp's runs.
  const cfgEngine =
    body.engine ??
    (body.sessionId && ompSessionFile(body.sessionId) ? "omp" : undefined) ??
    (body.sessionId ? engineSessionOf(body.sessionId)?.engine : undefined) ??
    engineFor(body.sessionId) ?? // the session's Sleep choice (keep.ts): ad hoc = claude -p, short = the warm pool
    engineOfSleep((wsBot ?? memberIn(cwd)?.bot)?.sleep) ?? // else its team file's sleep: for the member in this folder
    readPrefs().engine?.[cwd] ??
    readConfig().engine ??
    "cli"; // plain `claude -p` per turn by default (Nat 2026-11-29: "default to claude -p"); the SDK pool is a choice
  // a user's turn is always `claude -p` (the one engine that takes the sandbox settings)
  const picked = userTurn ? { id: "cli" } : pickEngine(cfgEngine, Boolean(body.debug));
  if ("error" in picked) return status(409, { error: picked.error });
  const engine = picked.id;
  const enginePlugin = picked.plugin;
  const ownModel = engine === "omp" || Boolean(enginePlugin?.ownModel);
  dlog("turn.engine", body.sessionId ?? null, { engine });
  let model = body.model || args.model || wsBot?.model;
  // with no model chosen, Claude Code resumes a session on the model its last answer used. A session that answered on
  // Z.ai (glm-5.4) and now runs on Claude failed with "There's an issue with the selected model (glm-5.4)" (fah-fun,
  // 2026-11-29), and the other way round would too. Pick the credentials' own default instead.
  // omp and engine plugins pick their own model, as before: they get only a model chosen for this turn.
  const onClaude = !ownModel && !enginePlugin && !env.ANTHROPIC_BASE_URL;
  if (!model && body.sessionId && !ownModel && !enginePlugin) {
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
    if (w) return status(409, { error: `this session is being written by ${w.by === "herdr" ? `herdr pane ${w.pane}` : w.by}`, writer: w });
  }
  // ask: every call that needs permission becomes an approval card the human answers (canUseTool);
  // acceptEdits: file edits in the folder pass; bypassPermissions: everything passes (Skip all)
  // no mode sent (CLI, another bot, hub): the folder's own choice (prefs.perm), then Settings, then ask
  const askedMode = body.permissionMode || readPrefs().perm?.[cwd] || readConfig().defaultPermission || "default";
  // a user's turn: Settings > People's mode (ask or accept edits), and ask when there is no sandbox here
  const permissionMode = userTurn
    ? fence?.on ? userPermission() : "default"
    : askedMode === "acceptEdits" ? "acceptEdits" : askedMode === "bypassPermissions" ? "bypassPermissions" : "default";
  if (userTurn) {
    // (without a sandbox: the same tool limits, and every Bash asks an admin)
    args.extraArgs = fence?.on ? userTurnArgs(cwd, wsBot?.cwd ?? scratch?.bot ?? cwd) : { tools: USER_TOOLS.join(","), "disallowed-tools": USER_DENIED_TOOLS.join(","), "disable-slash-commands": null, "strict-mcp-config": null, "setting-sources": "user" };
    env = userTurnEnv(env, cwd);
    dlog("turn.user", body.sessionId ?? null, { who: person?.login ?? "local", scratch: scratch?.login ?? null, sandbox: fence, permissionMode });
  }
  // thinking comes back as words: Claude Code's default display sends the thinking blocks empty (only a signature), so
  // every "thinking" row on the page opened blank (Nat 2026-12-13, Oracle Chat). Typed arguments still win.
  if (onClaude) args.extraArgs = withThinkingSummary(args.extraArgs);
  // review 4 #2: a fenced turn's disk, processes and time (user-limits.ts). One at a time per person; leftovers of
  // their last turn are swept first; a folder over its cap refuses until an admin clears it.
  const slot = userTurn ? `fence:${scratch?.login || person?.login || cwd}` : null;
  if (slot) {
    const big = overDisk(cwd);
    if (big) return status(429, { error: big });
    if (!takeTurnSlot(slot)) return status(429, { error: "one chat at a time: wait for your other answer to finish" });
    sweepFenced(cwd);
  }
  let slotHeld = Boolean(slot);
  const freeSlot = () => {
    if (slotHeld && slot) freeTurnSlot(slot);
    slotHeld = false;
  };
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
  // not for a person with role user: their turn is sandboxed away from the hub, and the commands and the workspace's
  // internals are none of their business (lead, round 3)
  const hubNote = wsBot && !userTurn
    ? [
        `You run inside purrbot (workspace "${body.workspace}", you are bot "${wsBot.id}"). To talk to other sessions use the hub, not panes:`,
        `- purrbot send <bot> "<text>" --ws ${body.workspace}            ask a bot's main session${team.length ? ` (bots: ${team.join(", ")})` : ""}`,
        `- purrbot send ${wsBot.id} "<text>" --to all --ws ${body.workspace}   your own main + every worktree session`,
        `- purrbot tree ${wsBot.id} --ws ${body.workspace}                  your sessions: branch, git, who is writing`,
        `- purrbot sync ${wsBot.id} --ws ${body.workspace}                  ask every worktree for a report, delivered to main`,
        "Answers to what you send come back to this session as a new turn after your turn ends; do not wait or poll. Do not use `purrbot ask` for this.",
      ].join("\n")
    : "";
  // one bot, many people (bot-memory.ts): who speaks now, and what the bot remembers from everyone's chats
  const speaker = person ? { login: person.login, name: person.user ? person.name : "the admin", role: person.role } : { login: "local", name: "the admin", role: "admin" };
  const botMemory = wsBot && body.workspace ? [speakerLine(speaker.name, speaker.role), memoryPrompt(body.workspace, wsBot.id, speaker.login, { others: permissionMode !== "bypassPermissions", forUser: userTurn })].filter(Boolean).join("\n\n") : "";
  const append = [wsBot?.soul, botMemory, recall ? recallPrompt(recall.hits) : "", hubNote, subNote(home, asked)].filter(Boolean).join("\n\n");
  const abort = new AbortController();
  const started = Date.now();
  // every hop of this message, stamped (#146): the end row goes in proof-log next to the start row, by trace
  const clock = new TurnClock({ trace: body.trace, engine, cwd, ...(home.sub ? { asked } : {}), queuedAt: body.queuedAt, from: userTurn ? person?.login : body.from, via: body.via, origin: originOf(body.origin), login: speaker.login, at: arrived });
  const debugOn = Boolean(body.debug);
  if (debugOn) Object.assign(env, otelEnv(PORT));
  // the hub: a bot that runs `purrbot send` inside this turn is named by its turn (its session id is known
  // once the turn starts), so a reply can come back to its own session as a new turn
  // (not in a user's turn: its env stays the short allowlist of user-sandbox.ts)
  if (!userTurn) Object.assign(env, { PURRBOT_URL: `http://127.0.0.1:${PORT}`, PURRBOT_TURN: turnIdOf(body) }, body.sessionId ? { PURRBOT_SESSION: body.sessionId } : {}, wsBot ? { PURRBOT_BOT_NAME: wsBot.name } : {});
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
    // a folder's or the server's Skip all never reaches a user's turn (security review #2)
    // a folder's Skip all and the server-wide Always allow never reach a user's turn (security review #2)
    if ((alwaysAllow.has(toolName) && !(userTurn && adminAnswers(toolName))) || (id && sessionAllow.get(id)?.has(toolName)) || (!userTurn && folderSkips(cwd))) return { behavior: "allow" as const, updatedInput: input };
    const ap = newApproval(id ?? body.sessionId ?? null, toolName, input, cwd, userTurn && adminAnswers(toolName));
    sendLive?.({ type: "approval", id: ap.id, tool: toolName, input, toolUseId: opts.toolUseID, ...(ap.adminOnly ? { forAdmin: true } : {}) });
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
  if (enginePlugin) {
    // an engine plugin's ACP agent (registry.ts, acp.ts); purrbot keeps the transcript (engine-sessions.ts)
    q = recorded(
      engine,
      cwd,
      prompt,
      acpTurn({ engine, label: enginePlugin.label, cmd: enginePlugin.cmd, extraEnv: enginePlugin.env, model: model ?? undefined, cwd, env, prompt, resume: body.sessionId ?? null, permissionMode, signal: abort.signal, canUse: canUse as never, onStderr, log: body.sessionId ?? null }),
    );
  } else if (engine === "omp") {
    // ACP (approval cards, warm 5 min) by default; PURRBOT_OMP_PRINT=1 falls back to plain omp -p
    q = process.env.PURRBOT_OMP_PRINT
      ? ompTurn({ model, cwd, env, prompt, resume: body.sessionId ?? null, permissionMode, append, signal: abort.signal, onStderr, log: body.sessionId ?? null })
      : ompAcpTurn({ model, cwd, env, prompt, resume: body.sessionId ?? null, permissionMode, signal: abort.signal, canUse: canUse as never, onStderr, log: body.sessionId ?? null });
  } else if (engine === "cli") {
    q = cliTurn({
      hub: { url: `http://127.0.0.1:${PORT}`, turn: turnIdOf(body) },
      ...(userTurn ? { fence: { prefix: fencePrefix(), sweep: (pgid: number) => sweepFenced(cwd, pgid) } } : {}),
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
  if (id) {
    chatBusy.add(id);
    emit({ type: "turn.started", id });
    emit({ type: "working.changed", ids: [...chatBusy] });
  }
  // a fenced turn's wall clock: stopped like Stop (its process group goes with it, cli-claude.ts)
  const wallClock = userTurn
    ? setTimeout(() => {
        dlog("turn.wallclock", id, { min: userLimits().turnMin });
        abort.abort();
      }, userLimits().turnMin * 60_000)
    : null;
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(ctrl) {
      const send = (o: unknown) => {
        clock.see(o as TurnEvent);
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
            if (!id) {
              chatBusy.add((id = m.session_id));
              emit({ type: "turn.started", id });
              emit({ type: "working.changed", ids: [...chatBusy] });
            }
            turns.set(m.session_id, abort);
            turnSession.set(turnId, m.session_id);
            if (turnSession.size > 500) turnSession.delete(turnSession.keys().next().value!);
            send({ type: "init", sessionId: m.session_id, model: m.model, cwd: m.cwd, claudeCode: m.claude_code_version, trace: clock.trace });
            {
              const pr = turnProof({ engine, ...(enginePlugin ? { engineName: `${enginePlugin.label} · engine plugin (ACP)` } : {}), env, session: m.session_id, turn: turnId, model: m.model, claude: m.claude_code_version, auth: parseAuth(body.auth) });
              dlog("turn.proof", m.session_id, pr);
              logProof({ ...pr, session: m.session_id, cwd, ...(home.sub ? { asked } : {}), trace: clock.trace });
            }
            // who ran a NEW session (origin.ts by): a person's login, the tailnet login, or local / pair for this computer
            noteOrigin(m.session_id, originOf(body.origin), body.via, Date.now(), body.sessionId ? null : person ? (person.how === "local" || person.how === "pair" ? person.how : person.login) : "local");
            // a person's new chat is theirs (roles.ts): only they and the admins see it
            if (!body.sessionId && person?.user) noteOwner(m.session_id, person.login, { cwd, ws: body.workspace ?? undefined, bot: wsBot?.id });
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
            // the bot remembers this talk (bot-memory.ts): who, which session, what was asked and answered
            if (wsBot && body.workspace && !(m as { is_error?: boolean }).is_error)
              remember(body.workspace, wsBot.id, { ...speaker, session: m.session_id, answered: String((m as { result?: unknown }).result ?? "") });
            // ~/.purrbot/projects/<repo>/: an omp transcript is linked there, and every engine's turn goes in its index
            try {
              recordSession({ engine, session: m.session_id, cwd, file: engine === "omp" ? ompSessionFile(m.session_id) : enginePlugin ? engineTranscript(cwd, m.session_id) : claudeFile(cwd, m.session_id), model: model ?? undefined, dest: env.ANTHROPIC_BASE_URL ? new URL(env.ANTHROPIC_BASE_URL).host : "claude" });
            } catch (e) {
              dlog("turn.purrbot-home.error", m.session_id, { message: (e as Error).message });
            }
            const usage = tokensOf((m as { usage?: unknown }).usage);
            send({
              type: "result",
              subtype: m.subtype,
              isError: Boolean((m as { is_error?: boolean }).is_error),
              sessionId: m.session_id,
              ms: m.duration_ms,
              turns: m.num_turns,
              costUsd: m.total_cost_usd,
              denied: m.permission_denials?.map((d) => d.tool_name),
              ...("duration_api_ms" in m && m.duration_api_ms ? { apiMs: m.duration_api_ms } : {}),
              ...(usage ? { tokens: usage } : {}),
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
        clock.end({ stopped: abort.signal.aborted, failed: turnFailed });
        // a new session started for a workspace bot is tagged, so that workspace lists it (after the turn: one writer)
        if (wsBot && id && !body.sessionId)
          await tagSession(id, sessionTag(body.workspace!, wsBot.id)).catch((e) => dlog("turn.tag-failed", id, String(e)));
        if (warm) (turnFailed ? closeWarm(warm, "turn failed") : parkWarm(warm));
        if (id) {
          chatBusy.delete(id);
          emit({ type: "turn.ended", id });
          emit({ type: "working.changed", ids: [...chatBusy] });
        }
        if (wallClock) clearTimeout(wallClock);
        freeSlot();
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
  // a stream (NDJSON, one TurnEvent per line), not one JSON value: stays a Response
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

// herdr refuses to type a message into a pane it calls blocked, but not into a question with boxes (herdr.ts paneStatus):
// there "please add 2 more tests" became the answer in the line for words of one's own, and the next message sent it
// (tried 2026-12-29, herdr 0.9.5)
const waitsAtMenu = (pane: string, hsession?: string) =>
  herdrAgents().some((a) => a.pane === pane && (a.hsession || "default") === (hsession || "default") && a.status === "blocked");

// Text from the Chat view for a session that a terminal or a herdr pane already runs: type it there.
// ok false carries the status the route answers with (409 no live writer or a question first, 502 herdr refused).
async function sendToLive(id: string, text: string): Promise<{ ok: true; sent: boolean; to: string } | { ok: false; status: 409 | 502; error: string }> {
  const w = sessionWriter(id);
  if (!w || w.by === "chat") return { ok: false, status: 409, error: w ? "a chat turn is running" : "not live" };
  if (w.by === "terminal") {
    dlog("term.type", id, { text: text.slice(0, 500) });
    return { ok: true, sent: termType(id, text), to: "terminal" };
  }
  if (waitsAtMenu(w.pane!, w.hsession)) return { ok: false, status: 409, error: "it waits at a question in its pane: answer that first" };
  dlog("herdr.prompt", id, { pane: w.pane, text: text.slice(0, 500) });
  const r = Bun.spawnSync(["herdr", ...herdrArgs(w.hsession ?? ""), "agent", "prompt", w.pane!, text], { env: herdrEnv(), stdout: "pipe", stderr: "pipe", timeout: 8000 });
  if (r.exitCode !== 0) return { ok: false, status: 502, error: `herdr agent prompt failed: ${r.stderr.toString().trim().slice(0, 200)}` };
  return { ok: true, sent: true, to: `herdr ${w.pane}` };
}

// Wake a session for a long run (Summon, Wake, !stay, and the keeper after a restart): the SAME session in a herdr pane,
// `claude --resume <id>` in its folder. Live already -> that pane (brought to the front when asked). Another writer ->
// refused (one writer). No herdr session running -> the default one is started first.
async function wakeSession(id: string, o: { hsession?: string; show?: boolean; pane?: string } = {}): Promise<
  { ok: true; summoned: "new" | "already"; hsession: string; pane: string; workspace?: string } | { ok: false; status: 403 | 404 | 409 | 500; error: string }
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
  const own = engineSessionOf(id);
  if (own) return { ok: false, status: 409, error: `a ${own.engine} session: only Claude Code sessions run in herdr` };
  const info = await sessionIndex.get(id);
  if (!info?.cwd) return { ok: false, status: 404, error: "no such session" };
  const theirs = scratchRefusal(info.cwd);
  if (theirs) return { ok: false, status: 403, error: theirs };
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
function sleepSession(id: string): { ok: true; released: "closed" | "free"; hsession?: string; pane?: string } | { ok: false; status: 409 | 500; error: string } {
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
    if (waitsAtMenu(to.pane, to.hsession)) return false;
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

// a session's folder never changes: remember it (the index's lookup by id, sessions/index.ts)
const cwdBySession = new Map<string, string>();
async function cwdOfSession(id: string) {
  if (!cwdBySession.has(id)) {
    const cwd = (await sessionIndex.get(id))?.cwd;
    if (cwd) cwdBySession.set(id, cwd);
  }
  return cwdBySession.get(id);
}

// The HTTP shell (http.ts): pair gate, CORS, same-origin, audit and timing as Elysia hooks. Routes not yet moved to
// Elysia fall through to the old router, route() below. (onRequest also answers an allowed site's CORS preflight.)
// What the feature plugins (routes/*.ts) need from this file's state: decorated into each as `purr`.
const purr = {
  claude: () => CLAUDE,
  sessions,
  history,
  sessionWriter,
  sendToLive,
  wakeSession,
  sleepSession,
  wakingIn,
  keepView,
  folderSkips,
  paneModel,
  lastContext,
  findTranscript,
  cwdOfSession,
  host: HOST,
  port: PORT,
  defaultPort: DEFAULT_PORT,
  machine: HOST_NAME,
  version: VERSION,
  claudeVersion: () => CLAUDE_VERSION,
  working: () => [...new Set([...chatBusy, ...readdirSync(locks()).filter((f) => /^[0-9a-f-]{36}$/.test(f) && chatBusy.has(f))])],
  sessionStates,
  gitWhere,
  models,
  configChanged: () => (modelCache.clear(), refreshClaude()),
  settleSkipped,
  botTurn,
  fleetTool,
  sleptIn,
  saveSleptIn,
  claudeIn,
  turn,
  turns,
  turnAsk,
  turnSession,
  approvals,
  syncDeps,
  termData,
};
export type Purr = typeof purr;
// the routes' session lookups (routes/sessions.ts sessionIndexOf) use this server's index
registerSessionIndex(purr, sessionIndex);
// transcripts written and herdr panes that move are told on the bus (sessions/watch.ts); PURRBOT_WATCH=0 turns it off
if (process.env.PURRBOT_WATCH !== "0") {
  const w = watchSessions(sessionIndex);
  dlog("watch.start", null, { transcripts: w.transcripts });
}

// The whole HTTP app: its type is what the web and sdk clients see through Eden (`import type { App }`), and what
// /openapi documents. `.listen()` stays separate so the type is the app's, not the listening server's.
export const app = shell({ machine: HOST_NAME, websocket: termHandlers })
  .use(sessionRoutes(purr))
  .use(herdrRoutes(purr))
  .use(systemRoutes(purr))
  .use(eventRoutes())
  .use(configRoutes(purr))
  .use(pluginRoutes(purr))
  .use(roomRoutes(purr))
  .use(teamRoutes(purr))
  .use(brainRoutes)
  .use(orchestraRoutes(purr))
  .use(chatRoutes(purr))
  .use(userRoutes(purr))
  .use(signinRoutes(purr))
  .use(mcpRoutes(purr))
  .use(debugRoutes)
  .use(timingRoutes)
  .use(termRoutes(purr))
  .use(staticRoutes(PUBLIC))
  // HEAD answers like GET without the body (the old router read most paths for any method)
  .use(autoHead());
export type App = typeof app;
// /openapi + /openapi/json (server/http/openapi.ts), added after App is taken: the plugin's own type is loose
// (`Elysia<any, ...>`), and inside the chain it would turn every route type in App into `any`
app.use(docs(VERSION));
// what the role table's guards read from this server (roles.ts)
roleDeps.approvalSession = (id) => approvals.get(id)?.session;
roleDeps.approvalAdminOnly = (id) => Boolean(approvals.get(id)?.adminOnly);
roleDeps.bot = (ws, bot) => getWorkspace(ws)?.bots.find((b) => b.id === bot);
// the role table as it applies to this app's routes (roles.ts): every route, its role and why; and the unclassified
app.get("/api/roles", () => {
  const routes = (app as unknown as { routes: { method: string; path: string }[] }).routes;
  const keys = [...new Set(routes.filter((r) => r.method !== "HEAD").map((r) => `${r.method} ${r.path}`))].sort((a, b) => a.split(" ")[1].localeCompare(b.split(" ")[1]));
  return {
    routes: keys.map((k) => {
      const [m, ...p] = k.split(" ");
      const r = ruleFor(m, p.join(" "));
      return { route: k, role: r?.role ?? "admin", why: r?.why ?? "not classified: admins only", guard: Boolean(r?.guard), filter: Boolean(r?.filter) };
    }),
    unclassified: unclassified(routes),
  };
});
// a route nobody classified is admins only; say so at start, so it gets a row in roles.ts
{
  const left = unclassified((app as unknown as { routes: { method: string; path: string }[] }).routes);
  if (left.length) console.warn(`purrbot: ${left.length} route(s) not in server/http/roles.ts (admins only until classified): ${left.join(", ")}`);
}
app.listen({ hostname: HOST, port: PORT });
const server = app.server!;

// What a terminal websocket runs (GET /api/term, routes/term.ts upgrades): claude in a folder, a resumed session, or
// a herdr pane attached. A refusal comes back as {status, error}.
type TermRefusal = { status: number; error: string };
function termData(q: URLSearchParams): TermSocketData | TermRefusal {
  const refuse = (status: number, error: string): TermRefusal => ({ status, error });
  const sessionId = q.get("session");
  if (sessionId && !/^[0-9a-f-]{36}$/.test(sessionId)) return refuse(400, "bad session id");
  const own = sessionId ? engineSessionOf(sessionId) : null;
  if (own) return refuse(409, `a ${own.engine} session: it continues in chat only, not in a terminal`);
  const cwd = expandDir(q.get("cwd") ?? undefined);
  if (!existsSync(cwd) || !statSync(cwd).isDirectory()) return refuse(400, `no such folder: ${cwd}`);
  const theirs = scratchRefusal(cwd);
  if (theirs) return refuse(403, theirs);
  const cols = Number(q.get("cols") ?? 100);
  const rows = Number(q.get("rows") ?? 30);
  const pane = q.get("pane");
  if (sessionId && chatBusy.has(sessionId)) dlog("lock.refused", sessionId, { want: "terminal", writer: { by: "chat" } });
  if (sessionId && chatBusy.has(sessionId))
    return refuse(409, "a chat turn is running on this session; open the terminal when it ends");
  if (sessionId) releaseWarm(sessionId, "the Terminal view opened it"); // one writer: the warm process lets go
  let data: TermSocketData;
  if (pane) {
    if (!PANE.test(pane)) return refuse(400, "bad pane id");
    const hs = herdrAgents().find((a) => a.pane === pane && (!q.get("hsession") || a.hsession === q.get("hsession")))?.hsession ?? "";
    const argv = ["herdr", ...herdrArgs(hs), "agent", "attach", pane, ...(q.get("takeover") ? ["--takeover"] : [])];
    data = { key: `herdr:${pane}`, cwd, argv, env: herdrEnv(), label: argv.join(" "), cols, rows };
  } else {
    let env: Record<string, string>;
    try {
      env = envFor(cwd, parseAuth(q.get("auth")));
    } catch (e) {
      return refuse(400, (e as Error).message);
    }
    let extra: string[];
    try {
      const parsed = parseArgs(q.get("args"));
      extra = parsed.argv;
      const m = q.get("model");
      if (m && !parsed.model) extra = ["--model", m, ...extra];
    } catch (e) {
      return refuse(400, (e as Error).message);
    }
    if (q.get("debug")) Object.assign(env, otelEnv(PORT));
    const bin = CLAUDE ?? "claude";
    const tb = q.get("workspace") && q.get("bot")
      ? getWorkspace(q.get("workspace")!)?.bots.find((b) => b.id === q.get("bot"))
      : undefined;
    if (tb?.soul && !sessionId) extra = ["--append-system-prompt", tb.soul, ...extra];
    if (tb?.model && !extra.includes("--model")) extra = ["--model", tb.model, ...extra];
    // an omp session opens in omp (claude cannot resume it); claude's extra flags do not apply there
    const argv = sessionId && ompSessionFile(sessionId) ? [ompBin(), "--resume", sessionId] : [bin, ...(sessionId ? ["--resume", sessionId] : []), ...extra];
    data = { key: sessionId ?? `new:${cwd}`, cwd, argv, env, label: ["claude", ...argv.slice(1)].join(" "), cols, rows };
  }
  dlog("term.request", sessionId, { argv: data.argv.map((a, i) => (i === 0 ? a : a)), cwd, cols, rows, env: envNames(data.env) });
  return data;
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
