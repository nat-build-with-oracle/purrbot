// The purrbot HTTP API's requests and answers, as the server builds them (server.ts and the modules it calls).
// No server imports: the SDK runs anywhere. Each type names its route and the server function that answers it; where
// web/src/api.ts or another client keeps a looser copy, the comment says how it differs.
//
// Conventions
//   key?: T     the key can be missing: the server builds it from `undefined`, which JSON.stringify drops
//   T | null    the server writes null
//   // unsure:  a point the server code alone does not settle
//   "body required": the handler calls `await req.json()` with no catch, so an empty or non-JSON body is a 500
//
// Every JSON answer goes through server.ts json(). An error answer is { error: string } with a status (PurrError).

/* ═════════════════════════════════════ shared ═════════════════════════════════════ */

// Any route's error body. server.ts
export type ApiError = { error: string };

// Errors any /api route can answer with, besides its own:
//   401 "not paired: run `purrbot pair` on the computer"   pair.ts. A remote request (tailscale serve,
//       a Cloudflare tunnel, any non-loopback address; pair.ts) that has no trusted tailnet login, no
//       `Authorization: Bearer <pair token>` and no purrbot_pair cookie (pair.ts).
//   403 "origin not allowed"   server.ts. A browser Origin that is not loopback, not the page's own host and not
//       one of PURRBOT_SITES (server.ts). No Origin header (curl, Bun fetch) always passes.
//   404 "not found"            server.ts. Unknown /api path, or a known path with a method it does not handle.
//   500 <message>              server.ts. Anything thrown, including a bad body on "body required" routes.
export type GlobalErrorStatus = 401 | 403 | 404 | 500;

// How a session lives between messages. same as keep.ts `Sleep` (web/src/api.ts the same)
export type Sleep = "adhoc" | "short" | "longrun";

// A turn's permission mode. server.ts maps anything else to "default" (ask). web/src/api.ts the same
export type Permission = "default" | "acceptEdits" | "bypassPermissions";

// Credentials for a turn. same as env.ts `Auth`; env.ts parseAuth() turns anything else into "server".
// token name: /^[\w.-]{1,64}$/ (env.ts); provider id: /^[a-z0-9][a-z0-9-]{0,30}$/ (env.ts)
export type AuthChoice = "server" | "folder" | `token:${string}` | `provider:${string}`;

// Who writes a session now (one writer per session). server.ts sessionWriter();
// same shape as orchestra.ts `Writer` (web/src/api.ts `Writer` lacks hsession)
export type SessionWriter = { by: "chat" | "terminal" | "herdr"; pane?: string; hsession?: string } | null;

/* ═════════════════════════════════════ server, peers, machines ═════════════════════════════════════ */

// GET /api/info -> ServerInfo[terminals][n]. terminals.ts termStatus()
export type TerminalStatus = {
  key: string; // a session id, "new:<cwd>" (a fresh session) or "herdr:<pane>" (an attach) (server.ts)
  running: boolean;
  exitCode: number | null;
  attached: boolean; // a Terminal view is attached now
  startedAt: number; // ms
};

// GET /api/info (any method). server.ts.
// bin/cli/doctor.ts `ServerInfo` is a looser subset of this (every key optional).
export type ServerInfo = {
  host: string; // always "127.0.0.1" (server.ts)
  port: number;
  machine: string; // PURRBOT_MACHINE, else the hostname's first label, lower-cased (server.ts)
  version: string | null; // package.json version (server.ts)
  sites: string[]; // hosted page origins CORS lets in (PURRBOT_SITES; server.ts)
  claude: string; // the claude binary path, or "bundled" (server.ts)
  claudeVersion: string | null; // first word of `claude --version` ("" when it prints nothing); null when claude is "bundled"
  configFile: string; // absolute path of config.json (config.ts)
  charter: string | null; // PURRBOT_CHARTER env
  uploads: string | null; // PURRBOT_UPLOADS env
  gateway: string | null; // host of the server's own ANTHROPIC_BASE_URL
  terminals: TerminalStatus[];
};

// GET /api/working (any method) -> string[]: ids of sessions a chat turn is writing now, on this server or another
// purrbot server on this machine (lock files). server.ts
export type WorkingSessions = string[];

// GET /api/peer?machine=<name> (any method). server.ts
export type PeerQuery = { machine?: string }; // compared lower-cased with this server's machine name
// The machine is this one (or no machine asked), or a peer purrbot from PURRBOT_PEERS whose first host label matches.
export type PeerLookup =
  | { local: true; host: string } // host = this server's machine name
  | { local: false; machine: string; url: string | null }; // machine lower-cased; url null = no peer set for it

// GET /api/peers -> PeersResponse[tailnet][peers][n]. same as tailnet.ts `Peer` (bin/cli/doctor.ts is looser)
export type TailnetPeer = {
  name: string; // the tailnet's HostName, else the first label of its address
  machine: string | null; // the machine name that purrbot reports in /api/info (older ones send none)
  url: string; // https://<machine>.<tailnet>[:port]
  state: "ok" | "pair" | "site"; // ok = usable from the asking page; pair = asks for pairing; site = that page's origin is not allowed there
};
// GET /api/peers. server.ts, tailnet.ts (cached 15 s per Origin). tailnet null = no tailscale, or not Running.
// tailnet.ts `Tailnet` is the inner object.
export type PeersResponse = { tailnet: { online: number; peers: TailnetPeer[] } | null };

// GET /api/machines -> Machine[agents][n]. machines.ts `Agent` (not exported), built at machines.ts
export type MachineAgent = {
  pane: string; // herdr pane id, "w..:p.."
  status: string; // herdr agent_status ("idle", "working", "blocked", ...), "" when herdr gave none
  title: string; // terminal title, at most 80 chars
  cwd: string; // "" when herdr gave none
  agent: string; // herdr's agent kind: "claude", ... // unsure: the full list is herdr's
  session?: string; // the Claude session id the pane runs (only a uuid)
};
// machines.ts `Machine` (not exported). machines.ts: first row is { label: "local", host: "this Mac" }
// (no session key), then every enabled `herdr machine list` row.
export type Machine = { label: string; host: string; session?: string; agents: MachineAgent[]; ok: boolean };
// machines.ts `PeerMachine`: a peer purrbot's machines, label "<peer>__<label>"; an unreachable peer is one row
// { label: "<peer>__unreachable", host: "<url> (HTTP 401)" or "<url> (<error>)", agents: [], ok: false } (machines.ts)
export type PeerMachine = Machine & { via: string }; // via = the peer's base URL
// GET /api/machines. server.ts (this machine's rows first, then the peers'; each list cached 10 s)
export type MachinesResponse = (Machine | PeerMachine)[];

// GET /api/session-states -> SessionState[]. same as server.ts `SessionState` (not exported); built at
// server.ts: every live herdr claude pane, plus purrbot's own running turns and waiting approvals.
export type SessionState = {
  session: string;
  state: "need" | "work" | "idle"; // need = an approval waits or herdr says "blocked"; work = a turn runs or herdr says "working"
  title?: string; // pane title without its leading spinner glyphs
  bot?: string; // pretty bot name from the folder (web/src/bots.ts botKeyOf().name)
  cwd?: string;
  pane?: string; // the next keys only for herdr panes; a purrbot-only turn or approval has just session + state
  hsession?: string;
};

/* ═════════════════════════════════════ herdr ═════════════════════════════════════ */

// GET /api/herdr?fresh=1 (any method). server.ts -> herdr.ts herdrAgents()
export type HerdrQuery = { fresh?: "1" }; // exactly "1" skips the 3 s cache (herdr.ts)
// One Claude Code session live in a herdr pane. same as herdr.ts `HerdrAgent`.
// (web/src/api.ts `HerdrAgent` has hsession optional)
// Claude panes still at a first-run prompt (no session id yet) are NOT in this list (herdr.ts).
export type LiveAgent = {
  sessionId: string;
  pane: string; // "w<id>:p<id>", unique only inside its herdr session
  hsession: string; // the herdr session ("default", "laris-co", ...)
  status: string; // herdr agent_status, "unknown" when missing. Seen: "idle", "working", "blocked" // unsure: full list is herdr's
  title: string; // terminal_title_stripped, "" when missing
  name?: string; // herdr agent name, absent when the pane has none
  cwd?: string;
  workspace?: string; // the herdr workspace's label
  branch?: string; // the herdr workspace's worktree branch, when herdr knows it
};
export type HerdrAgentsResponse = LiveAgent[];

// GET /api/agents: every agent on this machine, whatever holds it. server.ts, agents.ts listAgents().
export type { AgentFlag, AgentKind, AgentRow, AgentsQuery, AgentsResponse } from "../server/herdr/agents";
// GET /api/spaces: every herdr space with its worktree, branch, panes and RAM. server.ts, spaces.ts listSpaces().
export type { ClosedWorktree, Space, SpacePane, SpacesResponse } from "../server/herdr/spaces";

// POST /api/herdr/move: close the sessions' herdr panes so purrbot continues them, then file each under its team bot.
// server.ts, herdr.ts moveFromHerdr(). Body required.
export type HerdrMoveRequest = {
  sessionIds: string[]; // only uuids kept, at most 50
  workspace?: string; // the workspace to file under first ("local" = none preferred)
};
// web/src/api.ts has the same shape inline
export type HerdrMoveResult = {
  moved: { sessionId: string; pane: string; hsession: string }[];
  skipped: { sessionId: string; reason: string }[]; // "not open in herdr", "still working in herdr <hs> <pane>", "herdr pane close failed: ..."
  filed: { sessionId: string; workspace: string; bot: string; name: string }[]; // moved ones whose folder is a team bot
};

/* ═════════════════════════════════════ sessions ═════════════════════════════════════ */

// GET /api/sessions?limit=&dir=. server.ts listSessions()
export type SessionsQuery = {
  limit?: number; // default 50 (server.ts); Number() of the text // unsure: a non-number gives NaN to the SDK
  dir?: string; // one folder ("~" expanded): its own list, probe sessions included. Without dir, the list across all
  // folders leaves out ~/.oracle/probe-cwd sessions (probe-sessions.ts)
};
// One row: Claude Code's (SDK listSessions, @anthropic-ai/claude-agent-sdk sdk.d.ts `SDKSessionInfo`, SDK 0.3.309)
// or omp's (omp.ts `OmpSessionInfo`), merged and sorted newest first, cut to limit.
// web/src/api.ts `SessionInfo` is the same minus fileSize.
export type SessionInfo = {
  sessionId: string;
  summary: string; // custom title, auto summary or first prompt ("omp session" for an untitled omp one)
  lastModified: number; // ms
  fileSize?: number; // Claude Code only
  customTitle?: string;
  firstPrompt?: string;
  gitBranch?: string; // Claude Code only
  cwd?: string; // filled from the transcript when the SDK gave none (session-cwd.ts); can still be missing ("" for an omp row without one)
  tag?: string; // "purrbot:<workspace>:<bot>" for a session filed under a workspace bot (workspaces.ts)
  createdAt?: number; // ms (0 for an omp row whose header had no time)
  engine?: "omp"; // only on omp rows
};

// POST /api/sessions/:id/send: type text into the terminal or herdr pane that runs the session.
// server.ts -> server.ts sendToLive(). Body required.
export type SendToLiveRequest = { text: string }; // trimmed; "" -> 400 "empty"
// to: "terminal" (sent = whether the Terminal view took it) or "herdr <pane>" (sent always true). web/src/api.ts the same
// Errors: 409 "a chat turn is running" | "not live"; 502 "herdr agent prompt failed: <stderr>"
export type SendToLiveResult = { sent: boolean; to: string };

// POST /api/sessions/:id/keep: set how the session lives between messages. server.ts (body may be empty)
export type SetKeepRequest = {
  sleep?: Sleep | null; // missing or null = forget the choice (back to the folder's / Settings'); else 400 "sleep must be one of adhoc, short, longrun, or null"
  quietMin?: number; // longrun only: fall asleep after this many quiet minutes; 0 or missing = never (server.ts writes it every time)
  cwd?: string; // the session's folder; else the saved one, else the SDK's
  hsession?: string; // longrun only: the herdr session to wake it in
};
// longrun wakes it in herdr now: errors as SummonResult. adhoc / short / null close a herdr pane that holds it first:
// 409 "herdr pane <pane> is working: wait for it to finish, or stop it there", 500 "<herdr stderr>" | "herdr pane close failed"

// One saved choice in ~/.config/purrbot/keep.json. same as keep.ts `Keep`
export type Keep = {
  sleep: Sleep;
  since: string; // ISO time the choice was made
  cwd?: string;
  // long run only (keep.ts drops these when sleep is not "longrun"):
  hsession?: string;
  pane?: string;
  quietMin?: number;
  state?: "awake" | "waking" | "stopped" | "failed" | "slept";
  note?: string; // why, in words the page shows
  at?: string; // ISO time the state last changed
  gen?: string; // "<socket inode>:<ctime ms>" of the herdr server it was last seen under
  tries?: number[]; // wake attempts (ms) in the last 15 min
  wakingSince?: number; // ms
  member?: { ws: string; bot: string; name: string }; // a team member's entry (key "member:<ws>/<bot>")
};
// KeepView[team]. server.ts (present only when the folder is a team member whose team file names a sleep)
// workspace = its id, name = the workspace's name, member = the bot's name, keep = the "member:<ws>/<bot>" entry
export type KeepTeam = { workspace: string; name: string; member: string; sleep: Sleep; keep: Keep | null };
// POST (and GET) /api/sessions/:id/keep. server.ts keepView(). web/src/api.ts `KeepView` is looser
// (team optional, team.sleep nullable, keep a subset).
export type KeepView = {
  sleep: Sleep; // in force now: chosen ?? fallback
  chosen: Sleep | null; // saved for this session
  fallback: Sleep; // the team file's, else the folder's / Settings' engine ("pool" -> "short", else "adhoc")
  keep: Keep | null; // this session's entry, else a long-run team member's entry
  team: KeepTeam | null;
  live: { hsession: string; pane: string; status: string } | null; // a herdr pane holds it now (3 s cache)
};

// GET /api/keep: every saved choice, by session id or "member:<ws>/<bot>". server.ts -> keep.ts readKeep()
export type KeepMap = Record<string, Keep>;

// POST /api/sessions/:id/fork: copy the transcript to a new session id (works while the original has a writer).
// server.ts (body may be empty)
export type ForkRequest = { title?: string }; // at most 120 chars
// web/src/api.ts the same. The copy keeps the original's tag (workspace / bot).
// Errors: 409 "an omp session: Fork and Run in herdr copy Claude Code transcripts only ...", 404 "no such session", 500 <message>
export type ForkResult = { sessionId: string; cwd: string | null };

// POST /api/sessions/:id/file: tag the session to the team bot of the oracle in its path. server.ts. Body required.
export type FileSessionRequest = { workspace?: string }; // the workspace to look in first; "local" = none preferred
// web/src/api.ts the same.
// Errors: 409 "this session is running somewhere; file it when it is idle", 404 "no team workspace has this oracle as a bot"
export type FileSessionResult = { workspace: string; bot: string; name: string };

// POST /api/sessions/:id/summon: the SAME session into a herdr pane (`claude --resume`), kept awake as a long run.
// server.ts -> server.ts wakeSession() (body may be empty)
export type SummonRequest = {
  hsession?: string; // herdr session to use (started headless when it is not running); else near the bot's other panes, the first running one, or "default"
  show?: boolean; // false = do not raise WezTerm (default true)
  quietMin?: number; // fall asleep after this many quiet minutes; 0 = never; missing = keep the saved value (server.ts)
};
// web/src/api.ts has a subset. workspace: only when a pane was opened (summoned "new").
// Errors: 409 "a chat turn is running: wake it when it ends" | "the <terminal|herdr> view is writing this session: close it first"
//   | "an omp session: only Claude Code sessions run in herdr" | "no herdr session is running, and the default one did not start";
//   404 "no such session"; 500 <message>
export type SummonResult = { summoned: "new" | "already"; hsession: string; pane: string; workspace?: string; sessionId: string; sleep: "longrun" };

// POST /api/sessions/:id/release: close the herdr pane that holds the session (transcript kept); a long-run choice
// is forgotten. server.ts -> server.ts sleepSession(). No body read.
// Errors: 409 "herdr pane <pane> is working: wait for it to finish, or stop it there"; 500 "<herdr stderr>" | "herdr pane close failed"
export type ReleaseResult =
  | { released: "closed"; hsession: string; pane: string }
  | { released: "free"; note: "no herdr pane holds this session" };

/* ═════════════════════════════════════ /api/turn ═════════════════════════════════════ */

// TurnRequest[attachments][n]. server.ts; used by uploads.ts contentFor(): at most 10, only files POST
// /api/upload staged (others are skipped silently); png/jpeg/gif/webp and PDF go inline, anything else is named by path.
export type TurnAttachment = { path: string; mediaType: string };

// POST /api/turn. Declared body server.ts; engine read through a cast at server.ts. Body required.
// web/src/api.ts runTurn() body is a subset (no engine).
export type TurnRequest = {
  prompt: string; // trimmed; "" -> 400 "empty prompt" (server.ts)
  cwd?: string; // "~" expanded, default $HOME (server.ts); not a folder -> 400 "no such folder: <path>".
  // A subfolder of a git repo: a new session (or one whose transcript is filed at the root) runs at the repo root
  // and is told the folder it was asked for (session-home.ts); init.cwd says where it ran.
  sessionId?: string; // resume it; another writer -> 409 TurnRejected (server.ts)
  model?: string; // none or "default": purrbot names one (server.ts startModel); omp takes only provider/id[:thinking]
  auth?: AuthChoice; // none: the workspace bot's token, else Settings' defaultAuth (server.ts)
  args?: string; // extra Claude Code flags, quoted like a shell (cli.ts). Errors -> 400: `unexpected argument "x" (flags only, e.g. --model sonnet)`,
  // `--resume is managed by purrbot` (cli.ts lists the managed flags), "unclosed quote in arguments". "--model x" here also sets the model.
  debug?: boolean; // OTEL + claude --debug lines into /api/debug; turns the "pool" engine into "oneshot" (server.ts)
  attachments?: TurnAttachment[];
  workspace?: string; // with bot: that workspace bot's soul (system-prompt append), model, token and hub note;
  bot?: string; // a new session is tagged purrbot:<workspace>:<bot> after the turn (server.ts)
  permissionMode?: Permission; // none: the folder's prefs.perm, then Settings, then "default" (server.ts)
  turnId?: string; // the caller's id for the turn (first 64 chars): Stop finds the turn before its session id exists;
  // also PURRBOT_TURN in the turn's env, and orchestra replyTo.turn (server.ts)
  engine?: "cli" | "pool" | "oneshot" | "omp"; // else: an omp session stays omp, the session's Sleep (adhoc=cli, short=pool),
  // the team file's sleep, prefs.engine[cwd], Settings, "cli" (server.ts)
};

// POST /api/turn 409 (before any stream). server.ts
// error: "this session is being written by herdr pane <pane>" | "... by chat" | "... by terminal"
export type TurnRejected = { error: string; writer: NonNullable<SessionWriter> };
// Other POST /api/turn errors before the stream: 400 "empty prompt", 400 "no such folder: <path>" (server.ts),
// 400 <credentials / args error> (server.ts), e.g. `could not read token "<name>" from pass`,
// `no provider "<id>" in Settings → Providers` (env.ts)

// An image in a block. server.ts imageBlock(): a data URL when the base64 is under 4 MB, else src null + note
export type TurnImage =
  | { type: "image"; src: string }
  | { type: "image"; src: null; note: "image too large to show" | "image" };

// A message body cut into blocks the page can draw. server.ts blocks(); server.ts `Block` (not exported) is
// the loose input shape. web/src/api.ts `Block` is looser (every field optional).
// A message whose content is a plain string becomes one text block; a body with no content array gives [].
export type TurnBlock =
  | { type: "text"; text: string }
  | { type: "thinking"; text: string } // the thinking text (SDK field `thinking`)
  | { type: "tool_use"; id: string; name: string; input: unknown }
  | {
      type: "tool_result";
      toolUseId: string;
      isError: boolean;
      text: string; // text parts joined by "\n", at most 4000 chars
      images: { type: "image"; src: string }[]; // only images small enough to inline
    }
  | TurnImage
  // any other block type passes as its type only: "redacted_thinking", "server_tool_use", "document", ... (server.ts)
  | { type: string };

// POST /api/turn 200: NDJSON (application/x-ndjson), one TurnEvent per line. server.ts.
// Leaving (aborting the fetch) only detaches; the turn runs to its end (server.ts). Only POST /api/turn/stop ends it.
// Nothing else is written: other SDK messages (system/* except init, tool_progress, rate limits, ...) go to /api/debug only.
// web/src/api.ts `TurnEvent` is a looser copy (no isError / costUsd on result).
export type TurnEvent =
  // first, when the folder's brain is on and its search worked (hits may be []). server.ts
  | { type: "recall"; ms: number; hits: { where: string; score: number; text: string }[] } // text at most 400 chars
  // the session is known. server.ts. model "omp" and claudeCode "omp" | "omp acp" on the omp engine (omp.ts, omp-acp.ts)
  | { type: "init"; sessionId: string; model: string; cwd: string; claudeCode: string }
  | { type: "delta"; text: string } // answer text as it is written. server.ts
  | { type: "thinking_delta"; text: string } // server.ts
  // a content block started. server.ts. tool = the tool's name ("tool" on the omp print engine, omp.ts)
  | { type: "phase"; phase: "thinking" | "writing" }
  | { type: "phase"; phase: "tool"; tool: string }
  // a whole SDK message (with partial messages on, often one block each). server.ts
  | { type: "assistant"; blocks: TurnBlock[] }
  | { type: "user"; blocks: TurnBlock[] } // tool results
  // a tool call waits for a person (ask / acceptEdits modes). Answer with POST /api/approvals/:id. server.ts
  | { type: "approval"; id: string; tool: string; input: Record<string, unknown>; toolUseId?: string }
  | { type: "approval_done"; id: string; allow: boolean } // server.ts
  // the turn ended. server.ts (SDK result: sdk.d.ts SDKResultError / SDKResultSuccess).
  // isError can be true with subtype "success": Claude Code's API error answers ("Not logged in", "Invalid API key",
  // "API Error", "Credit balance is too low"); server.ts treats both as a failed turn.
  | {
      type: "result";
      subtype: "success" | "error_during_execution" | "error_max_turns" | "error_max_budget_usd" | "error_max_structured_output_retries" | (string & {});
      isError: boolean;
      sessionId: string;
      ms: number; // duration_ms
      turns: number; // num_turns
      costUsd: number; // total_cost_usd (0 on omp acp) // unsure: assumed present in every `claude -p` stream-json result
      denied?: string[]; // tool names refused; `?.` in server.ts // unsure: missing only if a Claude Code build omits permission_denials
    }
  // the engine threw (claude -p exited before a result, cli-claude.ts; omp, omp.ts; the SDK). server.ts.
  // The stream ends after it; a result may never come.
  | { type: "error"; message: string };

// POST /api/turn/stop. server.ts. Body required.
export type StopTurnRequest = { turnId?: string; sessionId?: string }; // turnId first, then the session id
export type StopTurnResult = { stopped: boolean }; // false = no running turn by that id here

/* ═════════════════════════════════════ approvals ═════════════════════════════════════ */

// GET /api/approvals?session=<id>: tool calls waiting for Allow / Deny (15 min, then denied). server.ts
export type ApprovalsQuery = { session?: string };
// server.ts `Approval` (not exported) minus resolve
export type PendingApproval = {
  id: string; // uuid
  session: string | null; // null while a brand-new session has no id yet
  cwd: string; // the turn's folder
  tool: string;
  input: unknown; // the tool's input object
  at: number; // ms
};

// POST /api/approvals/ask: the `claude -p` engine's permission prompt (mcp/approve.ts). server.ts. Body required.
export type ApprovalAskRequest = { turn: string; tool: string; input?: Record<string, unknown>; toolUseId?: string };
// Always 200. An unknown turn or no tool -> { behavior: "deny", message: "that turn is not running in purrbot" }.
// It waits for the person (canUse, server.ts): Skip all / "always" answer at once.
export type ApprovalAskResult =
  | { behavior: "allow"; updatedInput: Record<string, unknown> }
  | { behavior: "deny"; message: string }; // "The human said no." | "No answer in 15 minutes." | "The turn was stopped." | the person's reason

// POST /api/approvals/:id (extra: how a client answers a card). server.ts. Body required.
// 404 "that approval is no longer waiting". always = allow this tool for the rest of the session (in memory).
export type ApprovalAnswerRequest = { allow: boolean; always?: boolean; reason?: string };
export type ApprovalAnswerResult = { ok: true };

/* ═════════════════════════════════════ proof ═════════════════════════════════════ */

// GET /api/proof?limit= -> ProofRow[] newest first (default 200; unparsable lines dropped). server.ts, proof.ts.
// No exported type: one proof-log.jsonl line = { at } + turnProof() (proof.ts) + session/cwd/asked (server.ts, proof.ts).
// Any text field holding a credential value of that turn's env is written as null (proof.ts).
export type ProofQuery = { limit?: number };
export type ProofRow = {
  at: number; // ms
  engine: "cli" | "pool" | "oneshot" | "omp" | (string & {});
  engineName: string; // "claude -p", "Claude Agent SDK · query() (warm pool)", "Claude Agent SDK · query() (one-shot)", or the engine id ("omp")
  process: string | null; // the claude child's argv (no env), at most 220 chars; null when none was found
  viaP: boolean; // ran as `claude -p`
  sdkStdio: boolean | null; // argv carried --permission-prompt-tool=stdio; null when no child was found
  dest: string | null; // "api.anthropic.com (Claude, default)" or the gateway host ("+ (Z.ai)") // unsure: typed string, null only via the credential scrub
  creds: string[]; // credential variable NAMES present: CLAUDE_CODE_OAUTH_TOKEN, ANTHROPIC_AUTH_TOKEN, ANTHROPIC_API_KEY
  model: string | null; // the model init reported
  claudeCode: string | null; // claude_code_version
  provider?: string | null; // provider id for auth provider:<id>, else null. Missing in rows before 309bc31 (2026-12-09)
  keyRef?: string | null; // that provider's pass entry NAME. Missing in rows before 309bc31
  session: string;
  cwd: string; // where the turn ran
  asked?: string; // the folder it was asked for, when a subfolder's new session ran at the repo root (since fa1983b, 2026-12-10)
};

// GET /api/proof/started?dir=<path>. server.ts, proof.ts: the sessions whose FIRST turn was asked for this
// folder while running at its repo root (#68). dir is compared by realpath, with no "~" expansion: send an absolute path.
export type ProofStartedQuery = { dir: string };
export type ProofStartedResult = { sessions: string[] };

/* ═════════════════════════════════════ debug (SSE) ═════════════════════════════════════ */

// GET /api/debug?session=<id> (any method): Server-Sent Events. server.ts -> debug.ts debugStream().
// First every kept event that matches (a ring of the last 4000, debug.ts), then live ones; a ": ping" comment every 15 s.
// Each event is one frame `data: <JSON DebugEvent>\n\n` (no event: / id: lines).
// With session: that session's events AND every event whose session is null (debug.ts). Without: everything.
export type DebugQuery = { session?: string };
// Known kinds (rg over dlog() calls); sdk.<type>[.<subtype>] = a raw SDK message, otel.<event> = Claude Code telemetry
// (debug mode), app.<kind> = POST /api/debug/client from the page.
export type DebugKind =
  | "call" | "app.http" | "turn.start" | "turn.engine" | "turn.home" | "turn.model.reset" | "turn.attachments" | "turn.proof"
  | "turn.detached" | "turn.error" | "turn.end" | "turn.stop" | "turn.tag-failed" | "turn.purrbot-home.error"
  | "sdk.stream_event" | "claude.stderr" | "claude.debug" | "cli.spawn" | "omp.spawn" | "omp.done" | "omp.acp.turn"
  | "omp.acp.exit" | "omp.acp.close" | "pool.turn" | "pool.park" | "pool.close" | "approval.ask" | "approval.answer"
  | "approval.auto" | "lock.refused" | "models.probe" | "models.answer" | "model.fable-skipped" | "app.brain.recall"
  | "app.brain.error" | "app.brain.build" | "app.config" | "app.reset" | "app.bot.created" | "term.request" | "term.spawn"
  | "term.attach" | "term.detach" | "term.type" | "term.end" | "term.exit" | "term.orphan-kill" | "session.summon"
  | "session.release" | "session.fork" | "session.fork.tag-failed" | "session.fork-herdr" | "session.filed" | "herdr.run"
  | "herdr.prompt" | "herdr.reply" | "herdr.move" | "herdr.move.filed" | "herdr.move.tag-failed" | "herdr.wezterm"
  | "herdr.wezterm.raise" | "herdr.session.started" | "herdr.autotrust" | "keep.wake" | "keep.sleep" | "keep.stopped"
  | "keep.herdr" | "keep.error" | "team.wake" | "team.sleep" | "team.room" | "charter.add" | "orchestra.sync"
  | "orchestra.send" | "plugin.call" | "otel.metric"
  | `sdk.${string}` | `otel.${string}` | `app.${string}`
  | (string & {});
// one SSE data frame. same as debug.ts `DebugEvent`
export type DebugEvent = { seq: number; t: number; session: string | null; kind: DebugKind; data: unknown };
// data of kind "call": one traced span (debug.ts); parent links spans into a tree
export type DebugCallData =
  | { span: string; parent: string | null; name: string; phase: "start"; info: Record<string, unknown> }
  | { span: string; parent: string | null; name: string; phase: "end"; ms: number; error?: string };
// data of kind "app.http": one API request (server.ts); session is null
export type DebugHttpData = { method: string; path: string; status: number; ms: number };
// data of kind "turn.start" (server.ts)
export type DebugTurnStartData = {
  prompt: string; // first 500 chars
  cwd: string;
  claude: string; // binary path or "sdk bundled"
  claudeVersion: string | null;
  resume: string | null;
  auth: AuthChoice;
  model: string; // "(default)" when none
  extraArgs: Record<string, string | null>;
  permissionMode: Permission;
  claudeDebug: boolean;
  env: { count: number; claude: string[]; tokenName: string | null }; // names only (debug.ts)
};
// data of "claude.stderr" / "claude.debug": one line (string, at most 2000 chars). "sdk.*": the SDK message as is.

/* ═════════════════════════════════════ workspaces ═════════════════════════════════════ */

// Workspace[source]. workspaces.ts
export type WorkspaceSource = { type: "fleet" | "charter" | "openbot" | "manual"; path: string }; // manual: path ""

// GET /api/workspaces -> [local, ...teams]. server.ts, workspaces.ts listWorkspaces()
// (whose declared return type omits `bots`, a count it does add). web/src/api.ts `WorkspaceItem` is a looser union.
export type WorkspaceListItem =
  | { id: "local"; name: "This computer"; kind: "local" }
  | { id: string; name: string; kind: "team"; source: WorkspaceSource; importedAt: string; bots: number };
export type WorkspaceList = WorkspaceListItem[];

// A bot of a workspace. same as workspaces.ts `WsBot` (web/src/api.ts the same minus tokenRef/stateDir/discord)
export type WorkspaceBot = {
  id: string;
  name: string;
  title?: string;
  team?: string;
  chief?: boolean;
  soul?: string; // appended to the system prompt of every turn (at most 2000 chars)
  model?: string;
  cwd: string;
  token?: string; // a maw token NAME
  machine?: string | null; // charter bots: the machine it lives on, null = any
  aliases?: string[];
  mainSession?: string; // the host session ⌘J / sync talk to
  session?: string; // the herdr session it is started in (a manual workspace's bots get the workspace id, workspaces.ts)
  tokenRef?: string; // pass entry NAME of its Discord bot key
  stateDir?: string;
  discord?: boolean;
  sleep?: Sleep;
  quietMin?: number;
};

// GET /api/workspaces/:id ([\w-]+). server.ts -> workspaces.ts getWorkspace(); 404 "no such workspace"
// (there is no stored "local" workspace: GET /api/workspaces/local is a 404). same as workspaces.ts `Workspace`
// // unsure: the file is JSON.parse'd as is, so a file written by another version can carry extra keys
export type Workspace = {
  id: string;
  name: string;
  kind: "team";
  source: WorkspaceSource;
  importedAt: string; // ISO
  teams: { name: string; brief?: string }[];
  bots: WorkspaceBot[];
};

// POST /api/workspaces/new -> Workspace (source { type: "manual", path: "" }, teams [{ name }], bots []).
// server.ts -> workspaces.ts createWorkspace(). 400 "a workspace needs a name" (a bad body: 400 with the parse error)
export type NewWorkspaceRequest = { name: string }; // trimmed, at most 80 chars; the id is its slug (made unique)

// POST /api/workspaces/:id/add -> WorkspaceBot (the new bot: id, name, title?, soul?, model?, token?, cwd, team?).
// server.ts -> workspaces.ts addExistingBot(). Nothing is written into the folder.
// 400: "no such workspace", "no such folder on this computer: <cwd>", "<workspace name> already has <folder>"
export type AddBotRequest = {
  cwd: string; // an existing absolute folder ("~" expanded)
  name?: string; // else .purrbot/bot.json name, else CLAUDE.md "# <name> · <title>", else from the folder name
  title?: string;
  soul?: string; // else CLAUDE.md's first paragraph
  model?: string;
  token?: string;
};

/* ═════════════════════════════════════ rooms and tasks ═════════════════════════════════════ */

// One message in a room. same as rooms.ts `RoomMsg`
export type RoomMessage = {
  id: string; // 8 hex chars
  at: number; // ms
  from: string; // "you" or a bot id
  name: string;
  text: string;
  error?: boolean; // only ever true: a bot's failed turn ("could not answer: ...")
  on?: string; // the machine whose bot wrote it
};
// same as rooms.ts `Room`
export type Room = {
  id: string; // 8 hex chars
  name: string;
  workspace: string;
  members: string[]; // bot ids
  messages: RoomMessage[];
  sessions: Record<string, string>; // bot id -> its Claude Code session in this room
  seen: Record<string, number>; // bot id -> how many messages it has been sent
  busy: string | null; // bot id answering now
  createdAt: number; // ms
};
// GET /api/rooms?workspace= -> RoomSummary[], newest activity first. server.ts -> rooms.ts listRooms()
export type RoomsQuery = { workspace?: string }; // none = every room
export type RoomSummary = Omit<Room, "messages"> & { count: number; last: RoomMessage | null };

// POST /api/rooms -> Room (empty). server.ts -> rooms.ts createRoom().
// 400 "no such workspace", "pick at least one bot of this workspace" (a bad body: 400 with the parse error)
export type NewRoomRequest = {
  workspace: string;
  members: string[]; // bot ids of that workspace; others dropped
  name?: string; // default: the members' names joined
};

// POST /api/rooms/:id/messages ([\w-]+) -> RoomMessage (the posted one). server.ts -> rooms.ts postToRoom().
// The bots answer later, in the background: poll GET /api/rooms/:id. 400 "no such room", "empty message" (a bad body: 400 with the parse error)
export type PostRoomMessageRequest = {
  text: string;
  from?: string; // a bot of the room's workspace posting itself (id or name); else the message is from "you"
};

// same as rooms.ts `Task`
export type Task = {
  id: string; // 8 hex chars
  title: string; // at most 200 chars
  detail: string;
  workspace: string;
  bot: string; // bot id
  by: string; // "you", or the bot / room that made it (at most 60 chars)
  status: "todo" | "doing" | "done" | "failed";
  createdAt: number; // ms
  startedAt?: number;
  finishedAt?: number;
  result?: string; // the bot's answer, or the error
  sessionId?: string; // the session the task ran in
};
// GET /api/tasks?workspace= -> Task[] newest first. server.ts -> rooms.ts listTasks()
export type TasksQuery = { workspace?: string };

// POST /api/tasks -> Task: status "todo", or with run: true already "doing" (startedAt set; the turn runs in the
// background). server.ts -> rooms.ts createTask(), runTask().
// 400 "no such workspace", "no such bot in this workspace", "a task needs a title" (a bad body: 400 with the parse error)
export type NewTaskRequest = {
  workspace: string;
  bot: string; // id or name
  title: string;
  detail?: string;
  by?: string; // default "you"
  run?: boolean;
};

/* ═════════════════════════════════════ plugin library ═════════════════════════════════════ */

// same as plugin-manager.ts `Field` (web/src/api.ts `PluginField`)
export type PluginField = { key: string; label: string; type: "text" | "pass"; placeholder?: string; note?: string };
// same as plugin-manager.ts `Action` (web/src/api.ts `PluginAction`)
export type PluginActionDef = { id: string; label: string; note?: string };
// same as plugin-manager.ts `Status` (web/src/api.ts `PluginStatus`)
export type PluginStatus = {
  state: "off" | "starting" | "on" | "error";
  summary?: string;
  url?: string;
  error?: string;
  facts?: { label: string; value: string }[];
  copy?: string;
  actions?: string[]; // ids of the actions offered now
};
// same as plugin-manager.ts `PluginView` (Manifest minus entry, plus these). web/src/api.ts `PluginInfo` the same
export type PluginView = {
  id: string;
  name: string;
  version?: string;
  description?: string;
  warning?: string;
  fields: PluginField[];
  actions: PluginActionDef[];
  from: "library" | "home" | "missing"; // missing = on in config.json but not found
  dir: string | null;
  on: boolean;
  settings: Record<string, string>; // only keys plugin.json declares; a "pass" field holds a pass entry NAME
  status: PluginStatus;
  log: string[]; // last 60 lines
  since: number | null; // ms its process started
};
// GET /api/plugin-library. server.ts (plugin-manager.ts pluginViews(), pluginDirs())
// web/src/api.ts `PluginLibrary` the same with machine optional
export type PluginLibrary = { plugins: PluginView[]; dirs: string[]; machine: string };

// PUT /api/plugin-library/:id ([a-z0-9-]+) -> PluginView. server.ts -> plugin-manager.ts setPlugin() (body may be empty)
// 404 `no plugin "<id>"` (except switching off one that went away); 400 "on is true or false", "settings is an object of strings",
// `<name> has no setting "<key>"`, `<label> is text`, `<label> is the NAME of a pass entry (like cloudflare/tunnel-m5), never the secret itself`
export type SetPluginRequest = {
  on?: boolean;
  // REPLACES all settings: keys left out are dropped; "", null or undefined values are dropped too (plugin-manager.ts)
  settings?: Record<string, string | null>;
};

// POST /api/plugin-library/:id/action/:action -> answered by the running plugin. server.ts -> plugin-manager.ts.
// 404 `no plugin "<id>"`, `<name> has no action "<action>"`; 409 "<name> is off". No answer in 20 s -> 200 { ok: false }.
// (a PUT to this path runs the action too, server.ts)
export type PluginActionResult = { ok: boolean; message: string };

/* ═════════════════════════════════════ your data ═════════════════════════════════════ */

// GET /api/data (any method) -> DataMapEntry[] (5 rows: workspaces, rooms, tasks, settings, Claude Code transcripts).
// server.ts -> rooms.ts dataMap(). bin/cli/doctor.ts has the same row shape inline.
export type DataMapEntry = { what: string; path: string; files: number; bytes: number };

// GET /api/data/export (any method): a download (content-disposition: attachment; filename="purrbot-data-<date>.json"),
// pretty-printed JSON. server.ts -> rooms.ts exportData()
export type DataExport = {
  exportedAt: string; // ISO
  note: string;
  workspaces: Workspace[];
  rooms: (Room | null)[]; // null only if a room file went away between listing and reading
  tasks: Task[];
};

/* ═════════════════════════════════════ pairing ═════════════════════════════════════ */

// POST /api/pair: the pairing token, for `purrbot pair`. server.ts -> pair.ts pairToken() (body may be empty)
// 403 "only from the computer running purrbot" (a remote request, pair.ts)
export type PairTokenRequest = { renew?: boolean }; // true = a new token, which unpairs every device
export type PairTokenResult = { token: string; port: number };
// GET /api/pair (extra): the phone link and its QR. server.ts, pair.ts. link null = not on tailscale serve yet
export type PairLinkResult = { link: string | null; qr: string | null; port: number; here: boolean }; // qr: an SVG document; here = asked from this computer

/* ═════════════════════════════════════ brain ═════════════════════════════════════ */

// same as brain.ts `BrainStatus` (built by brain.ts brainStatus()). web/src/api.ts adds pending/newest.
export type BrainStatus = {
  here: boolean; // the folder exists. Typed optional in brain.ts but brainStatus() always sets it
  project: boolean; // .brain/brain.json is there
  built: boolean;
  on: boolean; // built and not turned off in .purrbot/bot.json
  points?: number;
  builtAt?: string; // maw brain's own time text (may end in "+0700" without a colon, brain.ts)
  seconds?: number; // last build's total seconds
  port?: number; // maw brain serve port
};
// GET /api/brain?cwd= -> BrainInfo. server.ts (cwd "" -> $HOME; "~" expanded) + brain.ts brainPending()
// (pending / newest only when the brain was built; newest only when a note changed since). Errors -> 400 <message>.
export type BrainQuery = { cwd?: string };
export type BrainInfo = BrainStatus & {
  pending?: number; // notes changed since the last build
  newest?: string; // the newest such note, "<input>/<path>.md"
};

// POST /api/brain/build[?stream=1] body. server.ts
export type BrainBuildRequest = {
  cwd?: string; // the bot's folder ("~" expanded; "" -> $HOME)
  name?: string; // default: the folder name
  title?: string;
  model?: string;
  workspace?: string; // its team name and up to 12 teammates go into the seed note
};
// brain.ts brainBuild() returns BrainStatus & { log }
export type BrainBuildResult = BrainStatus & { log: string[] };
// POST /api/brain/build?stream=<anything non-empty> : NDJSON (application/x-ndjson). server.ts. Body required.
// Note: any non-empty stream value streams ("stream=0" too). Without stream: JSON BrainBuildResult, or 400
// "no such folder: <folder>" / the build's error (server.ts).
export type BrainBuildEvent =
  | { type: "log"; line: string } // every line maw brain prints (and "source ...", "scan: ..." lines), at most 300 chars
  | { type: "done"; status: BrainBuildResult }
  | { type: "error"; message: string }; // e.g. "this bot's folder is not on this machine: <folder>", "only N chunks...: this bot has almost no notes yet ..."

// POST /api/brain/search. server.ts -> brain.ts brainSearch(). Errors (bad body, maw brain failed) -> 400
export type BrainSearchRequest = { cwd?: string; q?: string; k?: number }; // k clamped to 1..20, default 5; q cut to 1000 chars
// same as brain.ts `Recall`; hits under score 0.25 are dropped
export type BrainHit = { brain: string; where: string; score: number; text: string };
export type BrainSearchResult = { hits: BrainHit[]; ms: number };

/* ═════════════════════════════════════ orchestra ═════════════════════════════════════ */

// GET /api/orchestra/tree?ws=&bot= (any method). server.ts -> orchestra.ts botTree() + syncReport().
// bot = id, name, alias, or a name without "-oracle" / " oracle" (orchestra.ts). 404 "no such bot in that workspace"
export type OrchestraTreeQuery = { ws: string; bot: string };
// OrchestraNode[sessions][n]. orchestra.ts
export type OrchestraSession = {
  id: string;
  title: string; // custom title, summary, first prompt or the id's first 8 chars; at most 80 chars
  at: number; // lastModified, ms
  writer: SessionWriter;
};
// same as orchestra.ts `TreeNode` (web/src/api.ts `OrchNode` is a subset)
export type OrchestraNode = {
  cwd: string; // real path of one checkout of the bot's repo (main or a worktree)
  main: boolean;
  branch: string | null;
  git: { changed: number; ahead: number | null; behind: number | null; last: string | null } | null; // null: no git or no folder; ahead/behind null: no upstream
  sessions: OrchestraSession[]; // newest first, at most 6
  last: string | null; // worktrees only: the newest session's last assistant words (last 420 chars)
};
export type OrchestraTree = {
  bot: { id: string; name: string; cwd: string };
  main: string | null; // the bot's mainSession when it is among its sessions, else the main checkout's newest
  nodes: OrchestraNode[]; // main checkout first, then worktrees by newest activity
  report: string; // the text a sync hands to main (syncReport)
};

// POST /api/orchestra/sync -> SyncState at once (the asks go out in the background; poll GET /api/orchestra/sync/:id).
// server.ts -> orchestra.ts startSync(). Body required. 404 "no such bot in that workspace"
export type SyncRequest = {
  ws: string;
  bot: string;
  ask?: string; // default "Report in 3 short lines: what you are doing, what is done, what is stuck or needs Nat."
  minutes?: number; // deadline, default 6
};
// same as orchestra.ts `SyncReport`
export type SyncReport = {
  session: string;
  branch: string | null;
  cwd: string;
  where: { machine: string; herdr?: string; pane?: string; terminal?: boolean };
  via: "turn" | "live" | "busy" | "error"; // turn = one purrbot turn; live = typed into its pane, it answers with `purrbot report`
  text: string | null; // null until it reports
  at: number | null; // ms it reported; null = still waiting
};
// same as orchestra.ts `Sync`. In the first answer reports already holds one row per worktree (pushed before any
// await, orchestra.ts), with busy ones answered and the rest waiting.
// // unsure: the id is Math.random().toString(36).slice(2, 8): in rare cases shorter than 6 chars, and then the GET route
// (regex [a-z0-9]{6}, server.ts) cannot find it
export type SyncState = {
  id: string;
  bot: { ws: string; id: string; name: string };
  main: string | null;
  mainCwd: string;
  ask: string;
  started: number; // ms
  deadline: number; // ms
  reports: SyncReport[];
  delivered: null | { to: string; at: number } | { error: string }; // to: "main (turn)" | "main (live, <pane or writer>)"
};
// GET /api/orchestra/sync/:id (any method) -> SyncState | 404 "no such sync". server.ts (in memory only)

// POST /api/orchestra/sync/:id/report: a live worktree's answer. server.ts -> orchestra.ts addReport(). Body required.
// 404 "no such sync or session"
export type SyncReportRequest = { session: string; text: string }; // session: the id or its prefix (startsWith); text cut to 2000
export type SyncReportAck = { ok: true; waiting: number; delivered: SyncState["delivered"] };

// POST /api/orchestra/send (⌘J). server.ts -> orchestra.ts sendTo(). Body required.
// Errors: 400 "replyTo turn is not known (has that turn started?)", 404 "no such bot in that workspace", 400 "empty",
// 400 "no such session in this bot"
export type OrchestraSendRequest = {
  ws: string;
  bot: string;
  to?: "main" | "all" | (string & {}); // default "main"; else one session id (exact). "all" with no replyTo = worktrees only, each told to report to main
  text: string; // trimmed; at most 8000 chars (4000 for "all" with no replyTo)
  replyTo?: { session: string } | { turn: string } | { pane: string; hsession?: string }; // where answers go (session: a uuid; turn: a running TurnRequest.turnId; pane: /^[\w:]+$/)
  from?: string; // the sender's name in the line ("Nat" for "all")
};
// same as orchestra.ts `SendResult`. session "" = the bot had no session yet and its first one starts.
export type OrchestraSendResult = { session: string; branch: string | null; how: "turn" | "live" | "busy" | "queued" | "error"; note?: string };
export type OrchestraSendResponse = { sent: OrchestraSendResult[] };

// POST /api/orchestra/reply: an answer for a session, delivered in the background (waits up to 15 min while a chat turn
// writes it, then types it into its pane or runs one turn). server.ts, orchestra.ts. Body required.
// 400 "reply needs {session, text}"
export type OrchestraReplyRequest = { session: string; text: string }; // session: a full uuid; text cut to 12000
export type OrchestraReplyResult = { ok: true; queued: true };

/* ═════════════════════════════════════ extras (next to the routes above) ═════════════════════════════════════ */

// GET /api/sessions/:id: history. server.ts history(); SDK SessionMessage sdk.d.ts. web/src/api.ts `HistoryMessage`
// lacks the recall rows. A saved recall goes right after the user message it was made for.
export type HistoryMessage =
  | { role: "user" | "assistant" | "system"; uuid: string; model?: string; blocks: TurnBlock[] }
  | { role: "recall"; uuid: string; blocks: []; recall: { ms: number; hits: { where: string; score: number; text: string }[] } }; // uuid "recall-<n>"

// GET /api/sessions/:id/keep?cwd= -> KeepView. server.ts
// GET /api/sessions/:id/writer -> { writer }. server.ts
export type SessionWriterResult = { writer: SessionWriter };

// POST /api/upload?name=&type= with the raw file as the body -> UploadedFile (then use { path, mediaType } in
// TurnRequest.attachments). server.ts -> uploads.ts. "empty upload" / "file over 20 MB" are thrown: 500.
// same as uploads.ts `Attachment` (web/src/api.ts the same)
export type UploadQuery = { name?: string; type?: string };
export type UploadedFile = { path: string; mediaType: string; name: string; size: number };

/* ═════════════════════════════════════ route map ═════════════════════════════════════ */

// One entry per route: query, body, and the 200 answer (res). stream: how the answer arrives when it is not one JSON value.
// :id = a session uuid unless the comment above the route says otherwise.
export interface PurrbotRoutes {
  "GET /api/info": { res: ServerInfo };
  "GET /api/working": { res: WorkingSessions };
  "GET /api/peer": { query: PeerQuery; res: PeerLookup };
  "GET /api/peers": { res: PeersResponse };
  "GET /api/machines": { res: MachinesResponse };
  "GET /api/session-states": { res: SessionState[] };
  "GET /api/herdr": { query: HerdrQuery; res: HerdrAgentsResponse };
  "POST /api/herdr/move": { body: HerdrMoveRequest; res: HerdrMoveResult };
  "GET /api/sessions": { query: SessionsQuery; res: SessionInfo[] };
  "GET /api/sessions/:id": { res: HistoryMessage[] };
  "POST /api/sessions/:id/send": { body: SendToLiveRequest; res: SendToLiveResult };
  "GET /api/sessions/:id/keep": { query: { cwd?: string }; res: KeepView };
  "POST /api/sessions/:id/keep": { body: SetKeepRequest; res: KeepView };
  "POST /api/sessions/:id/fork": { body: ForkRequest; res: ForkResult };
  "POST /api/sessions/:id/file": { body: FileSessionRequest; res: FileSessionResult };
  "POST /api/sessions/:id/summon": { body: SummonRequest; res: SummonResult };
  "POST /api/sessions/:id/release": { res: ReleaseResult };
  "GET /api/sessions/:id/writer": { res: SessionWriterResult };
  "GET /api/keep": { res: KeepMap };
  "POST /api/turn": { body: TurnRequest; res: TurnEvent; stream: "ndjson" };
  "POST /api/turn/stop": { body: StopTurnRequest; res: StopTurnResult };
  "GET /api/approvals": { query: ApprovalsQuery; res: PendingApproval[] };
  "POST /api/approvals/ask": { body: ApprovalAskRequest; res: ApprovalAskResult };
  "POST /api/approvals/:id": { body: ApprovalAnswerRequest; res: ApprovalAnswerResult }; // :id = approval uuid
  "GET /api/proof": { query: ProofQuery; res: ProofRow[] };
  "GET /api/proof/started": { query: ProofStartedQuery; res: ProofStartedResult };
  "GET /api/debug": { query: DebugQuery; res: DebugEvent; stream: "sse" };
  "GET /api/workspaces": { res: WorkspaceList };
  "GET /api/workspaces/:id": { res: Workspace }; // :id = workspace id
  "POST /api/workspaces/new": { body: NewWorkspaceRequest; res: Workspace };
  "POST /api/workspaces/:id/add": { body: AddBotRequest; res: WorkspaceBot }; // :id = workspace id
  "GET /api/rooms": { query: RoomsQuery; res: RoomSummary[] };
  "POST /api/rooms": { body: NewRoomRequest; res: Room };
  "GET /api/rooms/:id": { res: Room }; // :id = room id; 404 "no such room" (server.ts)
  "POST /api/rooms/:id/messages": { body: PostRoomMessageRequest; res: RoomMessage }; // :id = room id
  "GET /api/tasks": { query: TasksQuery; res: Task[] };
  "POST /api/tasks": { body: NewTaskRequest; res: Task };
  "GET /api/plugin-library": { res: PluginLibrary };
  "PUT /api/plugin-library/:id": { body: SetPluginRequest; res: PluginView }; // :id = plugin id
  "POST /api/plugin-library/:id/action/:action": { res: PluginActionResult };
  "GET /api/data": { res: DataMapEntry[] };
  "GET /api/data/export": { res: DataExport };
  "GET /api/pair": { res: PairLinkResult };
  "POST /api/pair": { body: PairTokenRequest; res: PairTokenResult };
  "POST /api/upload": { query: UploadQuery; body: Blob; res: UploadedFile };
  "GET /api/brain": { query: BrainQuery; res: BrainInfo };
  "POST /api/brain/build": { body: BrainBuildRequest; res: BrainBuildResult };
  "POST /api/brain/build?stream=1": { body: BrainBuildRequest; res: BrainBuildEvent; stream: "ndjson" };
  "POST /api/brain/search": { body: BrainSearchRequest; res: BrainSearchResult };
  "GET /api/orchestra/tree": { query: OrchestraTreeQuery; res: OrchestraTree };
  "POST /api/orchestra/sync": { body: SyncRequest; res: SyncState };
  "GET /api/orchestra/sync/:id": { res: SyncState }; // :id = 6-char sync id
  "POST /api/orchestra/sync/:id/report": { body: SyncReportRequest; res: SyncReportAck };
  "POST /api/orchestra/send": { body: OrchestraSendRequest; res: OrchestraSendResponse };
  "POST /api/orchestra/reply": { body: OrchestraReplyRequest; res: OrchestraReplyResult };
}
