// Orchestra (server/core/orchestra.ts): a bot's tree (main + worktrees), a sync and its reports, a ⌘J send's results.
import { t, type UnwrapSchema } from "elysia";

const SID = "11111111-2222-3333-4444-555555555555";

// who is writing a session right now: a chat turn, the Terminal view, or a herdr pane; null = idle
export const OrchestraWriter = t.Nullable(
  t.Object({
    by: t.Union([t.Literal("chat"), t.Literal("terminal"), t.Literal("herdr")]),
    pane: t.Optional(t.String({ examples: ["w1:p2"] })),
    hsession: t.Optional(t.String({ description: "the herdr session of that pane", examples: ["demo"] })),
  }),
  { description: "Who is writing the session now; null when idle." },
);
export type OrchestraWriter = UnwrapSchema<typeof OrchestraWriter>;

export const OrchestraNode = t.Object(
  {
    cwd: t.String({ description: "real path of one checkout of the bot's repo", examples: ["/home/you/Code/demo-app"] }),
    main: t.Boolean({ description: "the bot's own checkout (not a worktree)" }),
    branch: t.Nullable(t.String()),
    git: t.Nullable(
      t.Object({
        changed: t.Number(),
        ahead: t.Nullable(t.Number({ description: "null: no upstream" })),
        behind: t.Nullable(t.Number()),
        last: t.Nullable(t.String({ description: "the last commit: hash, subject, age" })),
      }),
      { description: "null: no git or no folder" },
    ),
    sessions: t.Array(
      t.Object({
        id: t.String({ examples: [SID] }),
        title: t.String({ description: "custom title, summary, first prompt or the id's first 8 chars (80 chars)" }),
        at: t.Number({ description: "last modified, ms" }),
        writer: OrchestraWriter,
      }),
      { description: "newest first, at most 6" },
    ),
    last: t.Nullable(t.String({ description: "worktrees only: the newest session's last assistant words" })),
  },
  { description: "One checkout of a bot's repo with its sessions." },
);
export type OrchestraNode = UnwrapSchema<typeof OrchestraNode>;

export const OrchestraTree = t.Object(
  {
    bot: t.Object({ id: t.String({ examples: ["alpha"] }), name: t.String({ examples: ["Alpha"] }), cwd: t.String() }),
    main: t.Nullable(t.String({ description: "the bot's main session", examples: [SID] })),
    nodes: t.Array(OrchestraNode, { description: "main checkout first, then worktrees by newest activity" }),
    report: t.String({ description: "the text a sync hands to main" }),
  },
  { description: "Every checkout of a bot's repo that has a session." },
);
export type OrchestraTree = UnwrapSchema<typeof OrchestraTree>;

export const OrchestraSyncReport = t.Object(
  {
    session: t.String({ examples: [SID] }),
    branch: t.Nullable(t.String()),
    cwd: t.String(),
    where: t.Object({ machine: t.String(), herdr: t.Optional(t.String()), pane: t.Optional(t.String()), terminal: t.Optional(t.Boolean()) }),
    via: t.Union([t.Literal("turn"), t.Literal("live"), t.Literal("busy"), t.Literal("error")]),
    text: t.Nullable(t.String({ description: "null until it reports" })),
    at: t.Nullable(t.Number({ description: "ms it reported; null = still waiting" })),
  },
  { description: "One worktree's report in a sync." },
);
export type OrchestraSyncReport = UnwrapSchema<typeof OrchestraSyncReport>;

const Delivered = t.Union([t.Null(), t.Object({ to: t.String(), at: t.Number() }), t.Object({ error: t.String() })], {
  description: "null until the reports went to main; then where they went, or why not",
});

export const OrchestraSync = t.Object(
  {
    id: t.String({ description: "6 chars", examples: ["k3x9qa"] }),
    bot: t.Object({ ws: t.String(), id: t.String(), name: t.String() }),
    main: t.Nullable(t.String()),
    mainCwd: t.String(),
    ask: t.String(),
    started: t.Number({ description: "ms" }),
    deadline: t.Number({ description: "ms" }),
    reports: t.Array(OrchestraSyncReport),
    delivered: Delivered,
  },
  { description: "A sync: every worktree asked, its reports collected and handed to main." },
);
export type OrchestraSync = UnwrapSchema<typeof OrchestraSync>;

export const OrchestraSyncAck = t.Object({ ok: t.Boolean(), waiting: t.Number({ description: "reports still missing" }), delivered: Delivered });
export type OrchestraSyncAck = UnwrapSchema<typeof OrchestraSyncAck>;

export const OrchestraSent = t.Object(
  {
    sent: t.Array(
      t.Object({
        session: t.String({ description: "\"\" = the bot had no session yet and its first one starts" }),
        branch: t.Nullable(t.String()),
        how: t.Union([t.Literal("turn"), t.Literal("live"), t.Literal("busy"), t.Literal("queued"), t.Literal("error")]),
        note: t.Optional(t.String()),
      }),
    ),
  },
  { description: "Where a ⌘J line went, per session." },
);
export type OrchestraSent = UnwrapSchema<typeof OrchestraSent>;

export const OrchestraQueued = t.Object({ ok: t.Boolean(), queued: t.Boolean() });
export type OrchestraQueued = UnwrapSchema<typeof OrchestraQueued>;

export const orchestraModels = { OrchestraTree, OrchestraSync, OrchestraSyncAck, OrchestraSent, OrchestraQueued };
