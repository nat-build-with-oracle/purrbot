// Chat turns and what hangs off them (routes/chat.ts): the turn request and its NDJSON events, Stop, the permission
// cards (approvals), uploads. Registered on the chat plugin with `.model()`; the types are for the web and the sdk.
import { t, type UnwrapSchema } from "elysia";

// a file POST /api/upload staged: its path and media type go into TurnRequest.attachments
export const Attachment = t.Object(
  {
    path: t.String({ description: "where /api/upload put the file (only staged files are read)", examples: ["/home/you/.cache/purrbot/uploads/20261211093000-ab12c-shot.png"] }),
    mediaType: t.String({ examples: ["image/png"] }),
  },
  { description: "A staged upload for a turn: png/jpeg/gif/webp and PDF go inline, anything else is named by path. At most 10." },
);
export type Attachment = UnwrapSchema<typeof Attachment>;

// POST /api/turn. Every field is optional to the schema: an empty prompt is the route's own 400, and clients send
// null for "none" (the web's runTurn sends sessionId: null for a new chat), so the strings take null too.
const optStr = (description: string, examples?: string[]) => t.Optional(t.Nullable(t.String({ description, ...(examples ? { examples } : {}) })));
export const TurnRequest = t.Object(
  {
    prompt: optStr("what to say; trimmed, empty is a 400 \"empty prompt\"", ["List the files in this folder"]),
    cwd: optStr("the folder (\"~\" expanded, default home); not a folder is a 400. A subfolder's new session runs at its repo root", ["/home/you/Code/demo-app"]),
    sessionId: optStr("resume this session; another writer on it is a 409", ["11111111-2222-3333-4444-555555555555"]),
    model: optStr("none or \"default\": purrbot names one", ["sonnet"]),
    auth: optStr("credentials: server | folder | token:<name> | provider:<id>; none: the workspace bot's token, else Settings", ["token:alpha"]),
    args: optStr("extra Claude Code flags, quoted like a shell; a managed or bad flag is a 400", ["--model sonnet"]),
    debug: t.Optional(t.Nullable(t.Boolean({ description: "OTEL and claude --debug lines into /api/debug; the pool engine runs one-shot" }))),
    attachments: t.Optional(t.Nullable(t.Array(Attachment))),
    workspace: optStr("with bot: that workspace bot's soul, model, token and hub note", ["demo-app"]),
    bot: optStr("the workspace bot this turn is", ["alpha"]),
    permissionMode: optStr("default (ask) | acceptEdits | bypassPermissions; anything else is default. None: the folder's choice, then Settings", ["acceptEdits"]),
    turnId: optStr("the caller's id for the turn (first 64 chars), so Stop finds it before the session id exists", ["turn-demo-1"]),
    engine: optStr("cli | pool | oneshot | omp, or an engine plugin's id (GET /api/engines; one that is off answers 409). Any other name is pool. None: the session's, the folder's, Settings', cli", ["cli"]),
    origin: optStr("who is typing: human (the web composer, the iOS app, a person on Discord) or agent (the CLI, the SDK, rooms, helpers). None or anything else: agent. Recorded per session (GET /api/sessions origin)", ["human"]),
    via: optStr("the client, for the record ([a-z0-9:_-], up to 40)", ["web"]),
  },
  { description: "One chat turn: start a new session or resume one." },
);
export type TurnRequest = UnwrapSchema<typeof TurnRequest>;

// who holds a session (app.ts sessionWriter)
export const TurnWriter = t.Object({
  by: t.String({ description: "chat | terminal | herdr" }),
  pane: t.Optional(t.Nullable(t.String())),
  hsession: t.Optional(t.Nullable(t.String())),
});
export const TurnRejected = t.Object(
  { error: t.String({ examples: ["this session is being written by herdr pane w1:p2"] }), writer: t.Optional(TurnWriter) },
  { description: "409 before any stream: another writer has this session (writer says who), or the turn's engine is an engine plugin that is off or not ready (no writer)." },
);
export type TurnRejected = UnwrapSchema<typeof TurnRejected>;

// ── the NDJSON stream: one TurnEvent per line (a type for the web and the sdk; the stream itself is not validated) ──
const TurnImage = t.Object({ type: t.Literal("image"), src: t.Nullable(t.String()), note: t.Optional(t.String()) });
export const TurnBlock = t.Union(
  [
    t.Object({ type: t.Literal("text"), text: t.String() }),
    t.Object({ type: t.Literal("thinking"), text: t.String() }),
    t.Object({ type: t.Literal("tool_use"), id: t.String(), name: t.String(), input: t.Unknown() }),
    t.Object({ type: t.Literal("tool_result"), toolUseId: t.String(), isError: t.Boolean(), text: t.String(), images: t.Array(TurnImage) }),
    TurnImage,
    t.Object({ type: t.String() }),
  ],
  { description: "A message body cut into blocks the page can draw." },
);
export type TurnBlock = UnwrapSchema<typeof TurnBlock>;

export const TurnEvent = t.Union(
  [
    t.Object({ type: t.Literal("recall"), ms: t.Number(), hits: t.Array(t.Object({ where: t.String(), score: t.Number(), text: t.String() })) }),
    t.Object({ type: t.Literal("init"), sessionId: t.String(), model: t.String(), cwd: t.String(), claudeCode: t.String() }),
    t.Object({ type: t.Literal("delta"), text: t.String() }),
    t.Object({ type: t.Literal("thinking_delta"), text: t.String() }),
    t.Object({ type: t.Literal("phase"), phase: t.Union([t.Literal("thinking"), t.Literal("writing"), t.Literal("tool")]), tool: t.Optional(t.String()) }),
    t.Object({ type: t.Literal("assistant"), blocks: t.Array(TurnBlock) }),
    t.Object({ type: t.Literal("user"), blocks: t.Array(TurnBlock) }),
    t.Object({ type: t.Literal("approval"), id: t.String(), tool: t.String(), input: t.Unknown(), toolUseId: t.Optional(t.String()), forAdmin: t.Optional(t.Boolean({ description: "a user's turn: an admin answers this card" })) }),
    t.Object({ type: t.Literal("approval_done"), id: t.String(), allow: t.Boolean() }),
    t.Object({
      type: t.Literal("result"),
      subtype: t.String({ examples: ["success"] }),
      isError: t.Boolean(),
      sessionId: t.String(),
      ms: t.Number(),
      turns: t.Number(),
      costUsd: t.Number(),
      denied: t.Optional(t.Array(t.String())),
    }),
    t.Object({ type: t.Literal("error"), message: t.String() }),
  ],
  { description: "One line of the POST /api/turn stream (application/x-ndjson)." },
);
export type TurnEvent = UnwrapSchema<typeof TurnEvent>;

export const TurnStopped = t.Object({ stopped: t.Boolean({ description: "false: no running turn by that id here" }) });
export type TurnStopped = UnwrapSchema<typeof TurnStopped>;

// ── approvals ──
export const ApprovalPending = t.Object(
  {
    id: t.String({ examples: ["11111111-2222-3333-4444-555555555555"] }),
    session: t.Nullable(t.String({ description: "null while a brand-new session has no id yet" })),
    cwd: t.String({ examples: ["/home/you/Code/demo-app"] }),
    tool: t.String({ examples: ["Write"] }),
    input: t.Unknown({ description: "the tool's input" }),
    at: t.Number({ description: "ms since epoch" }),
  },
  { description: "A tool call waiting for Allow / Deny (15 min, then denied)." },
);
export type ApprovalPending = UnwrapSchema<typeof ApprovalPending>;

export const ApprovalAskAnswer = t.Object(
  {
    behavior: t.String({ description: "allow | deny", examples: ["allow"] }),
    updatedInput: t.Optional(t.Unknown()),
    message: t.Optional(t.String({ examples: ["The human said no."] })),
  },
  { description: "What the person answered, for the claude -p engine's permission prompt." },
);
export type ApprovalAskAnswer = UnwrapSchema<typeof ApprovalAskAnswer>;

export const UploadedFile = t.Object(
  {
    path: t.String({ examples: ["/home/you/.cache/purrbot/uploads/20261211093000-ab12c-shot.png"] }),
    mediaType: t.String({ examples: ["image/png"] }),
    name: t.String({ examples: ["shot.png"] }),
    size: t.Number({ description: "bytes" }),
  },
  { description: "A staged upload: put { path, mediaType } in TurnRequest.attachments." },
);
export type UploadedFile = UnwrapSchema<typeof UploadedFile>;

// one row of ~/.config/purrbot/proof-log.jsonl (sessions/proof.ts logProof: turnProof() plus session, cwd, asked).
// Names only, never a secret value. Every field but `at` is optional and extra keys pass through, because the log
// keeps rows written by older versions (provider and keyRef came later, asked later still).
const nstr = (o?: { description?: string; examples?: unknown[] }) => t.Optional(t.Nullable(t.String(o)));
export const ProofRow = t.Object(
  {
    at: t.Number({ description: "ms since epoch", examples: [1765445400000] }),
    engine: t.Optional(t.String({ description: "pool, oneshot, cli, omp, or an engine plugin's id", examples: ["pool"] })),
    engineName: t.Optional(t.String({ examples: ["Claude Agent SDK · query() (warm pool)"] })),
    process: nstr({ description: "the claude child's argv (no env), at most 220 chars; null when none was found", examples: ["claude --output-format stream-json --resume 11111111-2222-3333-4444-555555555555"] }),
    viaP: t.Optional(t.Boolean({ description: "it ran as claude -p" })),
    sdkStdio: t.Optional(t.Nullable(t.Boolean({ description: "the child takes permission prompts over stdio (Agent SDK)" }))),
    dest: t.Optional(t.String({ description: "where its API calls went", examples: ["api.anthropic.com (Claude, default)"] })),
    creds: t.Optional(t.Array(t.String(), { description: "credential NAMES it carried", examples: [["CLAUDE_CODE_OAUTH_TOKEN"]] })),
    model: nstr({ description: "the model the backend answered with", examples: ["claude-sonnet-5-5"] }),
    claudeCode: nstr({ description: "the Claude Code version", examples: ["3.1.0"] }),
    provider: nstr({ description: "the Settings provider id it ran as; null for other credentials", examples: ["zai"] }),
    keyRef: nstr({ description: "that provider's pass entry NAME", examples: ["providers/zai"] }),
    session: t.Optional(t.String({ examples: ["11111111-2222-3333-4444-555555555555"] })),
    cwd: t.Optional(t.String({ description: "where the turn ran", examples: ["/home/you/Code/demo-app"] })),
    asked: t.Optional(t.String({ description: "the folder it was asked for, when not where it ran (#68)", examples: ["/home/you/Code/demo-app/web"] })),
  },
  { additionalProperties: true, description: "What one turn really ran: engine, process, destination, credential names, model." },
);
export type ProofRow = UnwrapSchema<typeof ProofRow>;

export const chatModels = { Attachment, TurnRequest, TurnRejected, TurnEvent, TurnStopped, ApprovalPending, ApprovalAskAnswer, UploadedFile, ProofRow };
