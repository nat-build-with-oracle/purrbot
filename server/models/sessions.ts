// Shapes of the /api/sessions routes (server/routes/sessions.ts), registered on that plugin with `.model()`.
// The web (web/src/lib/api.ts) and the SDK (sdk/types.ts) import these types; they keep no copies. Responses are normalized against these (a key not listed
// here is dropped), so every field a handler can return is listed, generously optional / nullable.
import { t, type UnwrapSchema } from "elysia";

const ISO = (description: string) => t.String({ description, examples: ["2026-12-11T09:30:00.000Z"] });

// One row of GET /api/sessions: Claude Code's (SDK listSessions, `SDKSessionInfo`) or omp's (omp.ts `OmpSessionInfo`).
export const Session = t.Object(
  {
    sessionId: t.String({ examples: ["11111111-2222-3333-4444-555555555555"] }),
    summary: t.String({ description: "custom title, auto summary or first prompt", examples: ["Fix the login page"] }),
    lastModified: t.Number({ description: "ms since epoch", examples: [1765445400000] }),
    fileSize: t.Optional(t.Number({ description: "transcript bytes; Claude Code only" })),
    customTitle: t.Optional(t.String()),
    firstPrompt: t.Optional(t.String()),
    gitBranch: t.Optional(t.String()),
    cwd: t.Optional(t.Nullable(t.String({ description: "the session's folder; filled from the transcript when the SDK gave none", examples: ["/home/you/Code/demo-app"] }))),
    tag: t.Optional(t.String({ description: "purrbot:<workspace>:<bot> for a session filed under a team bot", examples: ["purrbot:alpha:demo-app"] })),
    createdAt: t.Optional(t.Number({ description: "ms since epoch (0 for an omp row whose header had no time)" })),
    engine: t.Optional(t.String({ description: '"omp" on omp rows, an engine plugin\'s id on its rows (purrbot keeps their transcripts); none on Claude Code rows', examples: ["omp"] })),
    origin: t.Optional(
      t.Union([t.Literal("human"), t.Literal("agent"), t.Literal("unknown")], {
        description: "who started it through purrbot: human (web, iOS, Discord) or agent (CLI, SDK, rooms, helpers); unknown = no record (older, or never run through purrbot)",
        examples: ["human"],
      }),
    ),
    humanAt: t.Optional(t.Number({ description: "ms since epoch: the last time a human spoke in it through purrbot" })),
    owner: t.Optional(t.String({ description: "the purrbot user (login) whose session it is; none = the admins' only", examples: ["mai"] })),
    gone: t.Optional(t.Literal(true, { description: "its folder is no longer on disk (a worktree removed after its PR merged); the history stays" })),
  },
  { description: "One session in the list, newest first." },
);
export type Session = UnwrapSchema<typeof Session>;

// One row of GET /api/sessions/table (sessions/table.ts): a session, whose it is, and which project / folder it ran in.
export const SessionTableRow = t.Object(
  {
    sessionId: t.String({ examples: ["11111111-2222-3333-4444-555555555555"] }),
    title: t.String({ description: "custom title, else the summary, else the first prompt", examples: ["Fix the login page"] }),
    who: t.String({ description: 'the owner\'s login, the person who started it, "you" (this computer / an admin), "agent · <via>", or "-" (no record)', examples: ["you"] }),
    whoKind: t.Union([t.Literal("owner"), t.Literal("human"), t.Literal("agent"), t.Literal("unknown")], { description: "what `who` is", examples: ["human"] }),
    via: t.Optional(t.String({ description: "the way the first turn came in: web, cli, sdk, discord, direct, lite ...", examples: ["cli"] })),
    project: t.String({ description: "the repo root: the folder cut before /wt/, /.claude/worktrees/ or /.purrbot-users/; empty when the row has no folder", examples: ["/home/you/Code/demo-app"] }),
    projectName: t.String({ description: "the project's last path part", examples: ["demo-app"] }),
    folder: t.String({ description: '"wt/<x>", ".claude/worktrees/<x>", ".purrbot-users/<login>", or "(root)"', examples: ["wt/login-fix"] }),
    cwd: t.Nullable(t.String({ description: "the session's folder as listed" })),
    engine: t.String({ description: "claude, omp, or an engine plugin's id", examples: ["claude"] }),
    branch: t.Optional(t.String({ description: "git branch when the session started" })),
    createdAt: t.Optional(t.Number({ description: "ms since epoch" })),
    lastModified: t.Number({ description: "ms since epoch: last used" }),
  },
  { description: "One row of the Sessions page." },
);
export type SessionTableRow = UnwrapSchema<typeof SessionTableRow>;
// GET /api/sessions/table: the rows and when they were built (sessions/table-cache.ts keeps it, answers from it at once)
export const SessionTableSnapshot = t.Object(
  {
    builtAt: t.Number({ description: "ms since epoch: when these rows were read" }),
    buildMs: t.Optional(t.Number({ description: "ms that read took" })),
    refreshing: t.Optional(t.Boolean({ description: "true: the rows are older than 30 s and a rebuild runs now; ask again with refresh=1 to wait for it" })),
    rows: t.Array(SessionTableRow),
  },
  { description: "The Sessions page's table, newest first." },
);
export type SessionTableSnapshot = UnwrapSchema<typeof SessionTableSnapshot>;
// the who part of a row (sessions/table.ts sessionWho)
export type SessionWho = Pick<SessionTableRow, "who" | "whoKind" | "via">;

// One drawable block of a message (app.ts blocks()). One loose object, not a union: every kind's fields optional.
export const Block = t.Object(
  {
    type: t.Optional(t.String({ description: "text, thinking, tool_use, tool_result, image, or the transcript's own type", examples: ["text"] })),
    text: t.Optional(t.String()),
    id: t.Optional(t.String({ description: "tool_use id" })),
    name: t.Optional(t.String({ description: "tool_use tool name" })),
    input: t.Optional(t.Unknown({ description: "tool_use input, as the model sent it" })),
    toolUseId: t.Optional(t.String({ description: "tool_result: the tool_use it answers" })),
    isError: t.Optional(t.Boolean()),
    images: t.Optional(t.Array(t.Object({ type: t.Optional(t.String()), src: t.Nullable(t.String()), note: t.Optional(t.String()) }))),
    src: t.Optional(t.Nullable(t.String({ description: "image: a data URL, or null when too large" }))),
    note: t.Optional(t.String()),
  },
  { description: "A small block of a message the page can draw." },
);
export type Block = UnwrapSchema<typeof Block>;

export const HistoryMessage = t.Object(
  {
    role: t.String({ description: "user, assistant, system, or recall (a saved brain recall after the user message it was made for)", examples: ["assistant"] }),
    uuid: t.String({ examples: ["aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"] }),
    model: t.Optional(t.String({ examples: ["claude-sonnet-4-5"] })),
    blocks: t.Array(Block),
    recall: t.Optional(t.Object({ ms: t.Number(), hits: t.Array(t.Unknown({ description: "{ where, score, text }" })) })),
  },
  { description: "One message of a session's transcript." },
);
export type HistoryMessage = UnwrapSchema<typeof HistoryMessage>;

// Who writes a session now (one writer per session). app.ts sessionWriter()
export const Writer = t.Nullable(
  t.Object({
    by: t.Union([t.Literal("chat"), t.Literal("terminal"), t.Literal("herdr")]),
    pane: t.Optional(t.String({ examples: ["w1:p2"] })),
    hsession: t.Optional(t.String({ examples: ["default"] })),
  }),
  { description: "Who writes this session now, or null." },
);
export type Writer = UnwrapSchema<typeof Writer>;

export const SessionMeta = t.Object(
  { cwd: t.String({ examples: ["/home/you/Code/demo-app"] }), title: t.String({ examples: ["Fix the login page"] }) },
  { description: "A session's folder and title." },
);
export type SessionMeta = UnwrapSchema<typeof SessionMeta>;

// One saved choice in keep.json (keep.ts `Keep`). Read from a file: strings stay plain strings.
export const SessionKeep = t.Object(
  {
    sleep: t.String({ description: "adhoc, short or longrun", examples: ["longrun"] }),
    since: t.Optional(ISO("when this choice was made")),
    cwd: t.Optional(t.String()),
    hsession: t.Optional(t.String()),
    pane: t.Optional(t.String()),
    quietMin: t.Optional(t.Number({ description: "fall asleep after this many quiet minutes" })),
    state: t.Optional(t.String({ description: "awake, waking, stopped, failed or slept", examples: ["awake"] })),
    note: t.Optional(t.String()),
    at: t.Optional(ISO("when the state last changed")),
    gen: t.Optional(t.String()),
    tries: t.Optional(t.Array(t.Number())),
    wakingSince: t.Optional(t.Number()),
    member: t.Optional(t.Object({ ws: t.String(), bot: t.String(), name: t.String() })),
  },
  { description: "A saved Sleep choice (and its long-run state)." },
);
export type SessionKeep = UnwrapSchema<typeof SessionKeep>;

export const KeepView = t.Object(
  {
    sleep: t.String({ description: "in force now: chosen, else fallback (adhoc, short, longrun)", examples: ["adhoc"] }),
    chosen: t.Nullable(t.String({ description: "saved for this session" })),
    fallback: t.String({ description: "the team file's, else the folder's / Settings' engine (pool -> short, else adhoc)" }),
    keep: t.Nullable(SessionKeep),
    team: t.Nullable(
      t.Object({
        workspace: t.String({ examples: ["alpha"] }),
        name: t.String(),
        member: t.String({ examples: ["demo-app"] }),
        sleep: t.String(),
        keep: t.Nullable(SessionKeep),
      }),
    ),
    live: t.Nullable(t.Object({ hsession: t.String(), pane: t.String(), status: t.String() })),
  },
  { description: "How a session lives between messages: its Sleep choice, the fallback, and a herdr pane that holds it." },
);
export type KeepView = UnwrapSchema<typeof KeepView>;

export const SessionRenamed = t.Object({ ok: t.Boolean(), title: t.String({ examples: ["Fix the login page"] }) });
export const SessionSent = t.Object({
  sent: t.Boolean({ description: "the Terminal view took it (always true for herdr)" }),
  to: t.String({ description: '"terminal" or "herdr <pane>"', examples: ["herdr w1:p2"] }),
});
export const SessionShown = t.Object({
  hsession: t.String(),
  workspace: t.Optional(t.String()),
  pane: t.Optional(t.String()),
  how: t.String({ description: "raised, opened or failed (WezTerm)" }),
});
export const SessionSummoned = t.Object({
  summoned: t.String({ description: "new (a pane was opened) or already (it was live)", examples: ["new"] }),
  hsession: t.String({ examples: ["default"] }),
  pane: t.String({ examples: ["w1:p2"] }),
  workspace: t.Optional(t.String()),
  sessionId: t.String(),
  sleep: t.String({ examples: ["longrun"] }),
});
export const SessionForked = t.Object({ sessionId: t.String(), cwd: t.Nullable(t.String()) });
export const SessionForkedHerdr = t.Object({ sessionId: t.String(), hsession: t.String(), workspace: t.String(), pane: t.String() });
export const SessionFiled = t.Object({ workspace: t.String({ examples: ["alpha"] }), bot: t.String(), name: t.String() });
export const SessionReleased = t.Object({
  released: t.String({ description: "closed (a pane was closed) or free (none held it)", examples: ["closed"] }),
  hsession: t.Optional(t.String()),
  pane: t.Optional(t.String()),
  note: t.Optional(t.String()),
});
const AskOption = t.Object({
  n: t.Number({ examples: [1] }),
  label: t.String({ examples: ["Switch automatically"] }),
  sub: t.Optional(t.String({ description: "the grey line under it" })),
  text: t.Optional(t.Boolean({ description: "a \"Type something else\" choice: it takes words" })),
  on: t.Optional(t.Boolean({ description: "a question with several answers: whether this box is ticked. All its options have it, no others do" })),
});
export const SessionAsk = t.Object(
  {
    pane: t.Optional(t.String()),
    hsession: t.Optional(t.String()),
    ask: t.Nullable(
      t.Object({
        question: t.Array(t.String(), { description: "the menu's heading and question lines: the same while its clock runs and its boxes are ticked" }),
        options: t.Array(AskOption),
        cursor: t.Number({ description: "the option the cursor is on; one more than the last: the line that sends the boxes" }),
        sends: t.Optional(t.Boolean({ description: "a question with several answers: answer it with `several`" })),
        left: t.Optional(t.Number({ description: "seconds until Claude Code answers it with a no by itself", examples: [112] })),
      }),
    ),
  },
  { description: "the Claude Code menu a session's herdr pane waits at (model switch, permission, a question of the model); ask null: none" },
);
const HealthCheck = t.Object({
  key: t.String({ description: "quota, login, model, menu, context, stalled, update", examples: ["quota"] }),
  level: t.String({ description: "ok, warn or bad", examples: ["bad"] }),
  text: t.String({ examples: ["5-hour limit reached · resets 7pm (Asia/Bangkok)"] }),
  vars: t.Optional(t.Record(t.String(), t.String(), { description: "the text's pieces, for a client that writes its own words" })),
  from: t.String({ description: "where the proof was read: transcript, screen or herdr" }),
  proof: t.String({ description: "the line the check was decided on, as read" }),
  at: t.Optional(t.String({ description: "when that line was written (ISO)" })),
});
export const SessionHealth = t.Object(
  {
    level: t.String({ description: "the worst check: ok, warn or bad" }),
    checks: t.Array(HealthCheck),
    pane: t.Optional(t.String({ description: "the herdr pane that holds the session" })),
    hsession: t.Optional(t.String()),
    status: t.Optional(t.String({ description: "herdr's agent_status for that pane; blocked also while a question with boxes stands there" })),
    screen: t.Optional(t.Array(t.String(), { description: "the pane's last screen lines (lines=N), when a pane holds it" })),
    at: t.String({ description: "when the checks ran (ISO)" }),
  },
  { description: "why a session may not answer: each check with its proof (Oracle Chat Paper S41)" },
);
export const SessionAsked = t.Object({ did: t.String({ examples: ["choose 2", "choose 1, 3", "cancel"] }), label: t.Optional(t.String()), pane: t.String() });
export const SessionStatus = t.Object(
  {
    kind: t.String({ description: "pane (a herdr pane holds it) or turn (the last turn's proof)", examples: ["turn"] }),
    hsession: t.Optional(t.String()),
    pane: t.Optional(t.String()),
    status: t.Optional(t.String({ description: "herdr agent status" })),
    lines: t.Optional(t.Array(t.String(), { description: "the pane's statusline rows" })),
    engine: t.Optional(t.Nullable(t.String())),
    dest: t.Optional(t.Nullable(t.String())),
    model: t.Optional(t.Nullable(t.String())),
    creds: t.Optional(t.Array(t.String())),
    ctx: t.Optional(t.Nullable(t.Number({ description: "context tokens of the last turn" }))),
    at: t.Optional(t.Nullable(t.Number({ description: "ms since epoch" }))),
  },
  { description: "What runs a session now: its herdr pane's statusline, else the last turn's proof." },
);

export const sessionModels = {
  Session,
  SessionTableRow,
  SessionTableSnapshot,
  Block,
  HistoryMessage,
  Writer,
  SessionMeta,
  SessionKeep,
  KeepView,
  SessionRenamed,
  SessionSent,
  SessionShown,
  SessionSummoned,
  SessionForked,
  SessionForkedHerdr,
  SessionFiled,
  SessionReleased,
  SessionStatus,
  SessionAsk,
  SessionAsked,
  SessionHealth,
};
