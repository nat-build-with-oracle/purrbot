// Workspaces, their bots, the charter's teams and the keeper's list (server/routes/team.ts). The shapes follow
// server/workspaces/workspaces.ts (Workspace, WsBot), server/workspaces/teams.ts (Team, Member),
// server/herdr/team-check.ts (TeamCheck), server/workspaces/identity.ts (Identity) and server/sessions/keep.ts (Keep).
// The web and the SDK import these types (web/src/lib/api.ts, sdk/types.ts); they keep no copies.
import { t, type UnwrapSchema } from "elysia";

const SleepKind = t.Union([t.Literal("adhoc"), t.Literal("short"), t.Literal("longrun")], {
  description: "How a member lives between messages: ad hoc and short wake for each message, a long run is kept awake.",
});

export const WorkspaceSource = t.Object(
  {
    type: t.Union([t.Literal("fleet"), t.Literal("charter"), t.Literal("openbot"), t.Literal("manual")]),
    path: t.String({ description: "The team file or charter repo it came from; empty for a workspace made by hand.", examples: ["/home/you/Code/demo-app/team.yaml"] }),
  },
  { description: "Where a workspace was imported from." },
);
export type WorkspaceSource = UnwrapSchema<typeof WorkspaceSource>;

export const WsBot = t.Object(
  {
    id: t.String({ examples: ["alpha"] }),
    name: t.String({ examples: ["Alpha"] }),
    title: t.Optional(t.String()),
    team: t.Optional(t.String()),
    chief: t.Optional(t.Boolean()),
    soul: t.Optional(t.String({ description: "Appended to Claude Code's system prompt on every turn (at most 2000 characters)." })),
    model: t.Optional(t.String({ examples: ["sonnet"] })),
    cwd: t.String({ description: "The bot's folder on its machine.", examples: ["/home/you/Code/demo-app"] }),
    token: t.Optional(t.String({ description: "A maw token NAME, never the key." })),
    machine: t.Optional(t.Nullable(t.String({ description: "The machine it lives on; null or absent = this one." }))),
    aliases: t.Optional(t.Array(t.String(), { description: "Other names it answers to." })),
    mainSession: t.Optional(t.String({ description: "The host session the bot's page talks to." })),
    session: t.Optional(t.String({ description: "The herdr session Wake starts it in." })),
    tokenRef: t.Optional(t.String({ description: "The pass entry NAME of its Discord bot key." })),
    stateDir: t.Optional(t.String({ description: "Its Discord state folder." })),
    discord: t.Optional(t.Boolean({ description: "A Discord bot body: Wake starts it with --channels." })),
    sleep: t.Optional(SleepKind),
    quietMin: t.Optional(t.Number({ description: "A long run falls asleep after this many quiet minutes." })),
  },
  { description: "A bot (team member) of a workspace." },
);
export type WsBot = UnwrapSchema<typeof WsBot>;

export const Workspace = t.Object(
  {
    id: t.String({ examples: ["demo-team"] }),
    name: t.String({ examples: ["Demo team"] }),
    kind: t.Literal("team"),
    source: WorkspaceSource,
    importedAt: t.String({ description: "ISO time it was imported or made." }),
    teams: t.Array(t.Object({ name: t.String(), brief: t.Optional(t.String()) })),
    bots: t.Array(WsBot),
  },
  { description: "An imported or hand-made team: its own world of bots." },
);
export type Workspace = UnwrapSchema<typeof Workspace>;

export const WorkspaceItem = t.Object(
  {
    id: t.String({ examples: ["local"] }),
    name: t.String({ examples: ["This computer"] }),
    kind: t.Union([t.Literal("local"), t.Literal("team")]),
    source: t.Optional(WorkspaceSource),
    importedAt: t.Optional(t.String()),
    bots: t.Optional(t.Number({ description: "How many bots (team workspaces only)." })),
  },
  { description: "One row of the workspace list: first `local` (This computer), then every team." },
);
export type WorkspaceItem = UnwrapSchema<typeof WorkspaceItem>;

export const TeamCheck = t.Object(
  {
    type: t.Nullable(t.Union([t.Literal("fleet"), t.Literal("openbot")], { description: "What to import it as; null when nothing in it can be imported." })),
    path: t.String({ description: "The file to import (for a zip holding a team file: the unpacked YAML)." }),
    from: t.Optional(t.String({ description: "The zip it came out of." })),
    bots: t.Number(),
    teams: t.Number(),
    lines: t.Array(t.Object({ level: t.Union([t.Literal("error"), t.Literal("warning")]), where: t.String(), text: t.String() })),
    ok: t.Boolean({ description: "True when there is no error." }),
  },
  { description: "The compile-style check of a team file before it is imported: errors stop the import, warnings do not." },
);
export type TeamCheck = UnwrapSchema<typeof TeamCheck>;

export const TeamMember = t.Object(
  {
    name: t.String({ examples: ["alpha"] }),
    role: t.Optional(t.String()),
    lead: t.Boolean(),
    body: t.Nullable(t.String({ description: "Its folder on its machine." })),
    machine: t.Nullable(t.String()),
    local: t.Boolean({ description: "Runs on this computer (or no machine is pinned)." }),
    exists: t.Boolean({ description: "Its folder is here." }),
    token: t.Nullable(t.String({ description: "The Claude token NAME from its config." })),
    session: t.Nullable(t.String()),
    tokenRef: t.Nullable(t.String()),
    stateDir: t.Nullable(t.String()),
    discord: t.Boolean(),
    sleep: t.Nullable(SleepKind),
    quietMin: t.Nullable(t.Number()),
    live: t.Optional(
      t.Object(
        {
          machine: t.String(),
          pane: t.String(),
          status: t.String(),
          session: t.Nullable(t.String()),
          herdrSession: t.Nullable(t.String()),
          drift: t.Nullable(t.String({ description: "Set when the live herdr session is not the charter's." })),
        },
        { description: "With ?live=1: the live agent this member matched." },
      ),
    ),
  },
  { description: "A member of a charter team." },
);
export type TeamMember = UnwrapSchema<typeof TeamMember>;

export const Team = t.Object(
  {
    name: t.String({ examples: ["demo"] }),
    file: t.String({ examples: ["demo.yaml"] }),
    purpose: t.Optional(t.String()),
    repo: t.Optional(t.String()),
    lead: t.Optional(t.String()),
    machine: t.Optional(t.String()),
    session: t.Optional(t.String()),
    members: t.Array(TeamMember),
  },
  { description: "A team of the charter repo (teams/<team>.yaml)." },
);
export type Team = UnwrapSchema<typeof Team>;

export const TeamList = t.Object(
  { charter: t.String({ description: "The charter repo read." }), host: t.String(), teams: t.Array(Team), error: t.Optional(t.String()) },
  { description: "The teams of a charter." },
);
export type TeamList = UnwrapSchema<typeof TeamList>;

export const TeamCharter = t.Object(
  {
    repo: t.String({ description: "The charter repo, or the team file itself." }),
    head: t.String({ description: "The charter's HEAD commit, or `team file`." }),
    files: t.Array(
      t.Object({
        path: t.String(),
        text: t.Optional(t.String()),
        kind: t.Optional(t.String({ description: "A file that is not text: its kind (zip, gz, binary...)" })),
        size: t.Optional(t.Number()),
        download: t.Optional(t.String({ description: "Where to download a file that is not text." })),
      }),
    ),
  },
  { description: "A workspace's charter, read-only: the team file and each member's config, as they are." },
);
export type TeamCharter = UnwrapSchema<typeof TeamCharter>;

export const TeamCharterCommit = t.Object(
  {
    repo: t.String(),
    branch: t.String({ examples: ["purrbot/add-alpha-2026-12-11"] }),
    commit: t.String(),
    files: t.Array(t.String()),
    diff: t.String(),
    inWorkspace: t.Boolean({ description: "The member was added to this workspace too (its folder is here)." }),
  },
  { description: "A new member committed to the charter on a branch of its own (nothing pushed)." },
);
export type TeamCharterCommit = UnwrapSchema<typeof TeamCharterCommit>;

export const BotIdentity = t.Object(
  {
    source: t.Nullable(t.Union([t.Literal("repo"), t.Literal("local")], { description: "repo: <folder>/.purrbot/bot.json; local: this computer's prefs; null: the automatic cat." })),
    name: t.Optional(t.String()),
    color: t.Optional(t.String()),
    iconUrl: t.Optional(t.String()),
  },
  { description: "A bot's icon and display name." },
);
export type BotIdentity = UnwrapSchema<typeof BotIdentity>;

export const BotCreated = t.Object(
  {
    bot: WsBot,
    workspace: t.String({ description: "Its workspace id, or `local`." }),
    folder: t.String({ examples: ["/home/you/.purrbot-bots/local/alpha-oracle"] }),
    key: t.String({ examples: ["oracle:alpha-oracle"] }),
    charter: t.Optional(t.Unknown({ description: "A charter workspace: the charter commit (branch, commit, files, diff), or `{ error }`." })),
  },
  { description: "A new bot: its folder is made, and it is added to the workspace." },
);
export type BotCreated = UnwrapSchema<typeof BotCreated>;

export const TeamKeep = t.Object(
  {
    sleep: SleepKind,
    since: t.String({ description: "When this choice was made (ISO)." }),
    cwd: t.Optional(t.String()),
    hsession: t.Optional(t.String()),
    pane: t.Optional(t.String()),
    quietMin: t.Optional(t.Number()),
    state: t.Optional(t.String({ description: "A long run as the keeper sees it: awake, waking, stopped, failed or slept.", examples: ["awake"] })),
    note: t.Optional(t.String()),
    at: t.Optional(t.String()),
    gen: t.Optional(t.String()),
    tries: t.Optional(t.Array(t.Number())),
    wakingSince: t.Optional(t.Number()),
    member: t.Optional(t.Object({ ws: t.String(), bot: t.String(), name: t.String() })),
  },
  { description: "One saved Sleep choice (keep.ts), for a session or a team member." },
);
export type TeamKeep = UnwrapSchema<typeof TeamKeep>;

export const teamModels = { WorkspaceSource, WsBot, Workspace, WorkspaceItem, TeamCheck, TeamMember, Team, TeamList, TeamCharter, TeamCharterCommit, BotIdentity, BotCreated, TeamKeep };
