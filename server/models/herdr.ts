// Shapes of the herdr routes (server/routes/herdr.ts): live Claude Code panes, spaces with their RAM, every agent on the
// machine, the herdr layout / map / targets, and the move and show answers. Built by server/herdr/*.ts; fields copied
// straight from herdr's own JSON are Optional / Nullable where herdr may leave them out.
import { t, type UnwrapSchema } from "elysia";

const PANE = { description: 'herdr pane id "w<id>:p<id>", unique only inside its herdr session', examples: ["w1A:p2"] };
const SID = { description: "Claude Code session id", examples: ["11111111-2222-3333-4444-555555555555"] };
const HSESSION = { description: 'the herdr session ("default", or a named one)', examples: ["alpha"] };
const STATUS = { description: "herdr agent_status: idle, working, blocked, done, ...; unknown when herdr gave none", examples: ["idle"] };
/** a live session's status: herdr's word, but for a question with boxes, which herdr calls done */
const LIVE_STATUS = { ...STATUS, description: `${STATUS.description}. blocked also while a question with several answers waits there` };

// ── GET /api/herdr ──
export const HerdrAgent = t.Object(
  {
    sessionId: t.String(SID),
    pane: t.String(PANE),
    hsession: t.String(HSESSION),
    status: t.String(LIVE_STATUS),
    title: t.String({ description: "terminal title, \"\" when none" }),
    name: t.Optional(t.Nullable(t.String({ description: "herdr agent name" }))),
    cwd: t.Optional(t.Nullable(t.String({ examples: ["/home/you/Code/demo-app"] }))),
    workspace: t.Optional(t.Nullable(t.String({ description: "the herdr workspace's label", examples: ["demo-app"] }))),
    branch: t.Optional(t.Nullable(t.String({ description: "the workspace's worktree branch, when herdr knows it" }))),
  },
  { description: "One Claude Code session live in a herdr pane. Panes still at a first-run prompt (no session id) are not listed." },
);
export type HerdrAgent = UnwrapSchema<typeof HerdrAgent>;

// ── GET /api/spaces ──
export const SpaceRamPart = t.Object(
  { what: t.String({ description: "what the processes are, in a person's words", examples: ["claude (agent)"] }), rssMb: t.Number(), n: t.Number({ description: "how many processes" }) },
  { description: "Processes of one kind, their RAM summed." },
);
export const SpacePane = t.Object(
  {
    pane: t.String(PANE),
    agent: t.Nullable(t.String({ description: "claude, omp, codex...; null = a plain shell" })),
    status: t.String({ description: 'herdr agent_status, or "shell" for a pane with no agent' }),
    sessionId: t.String({ ...SID, description: 'Claude Code session id, "" when none' }),
    rssMb: t.Number({ description: "RAM of the pane's whole process tree" }),
    top: t.String({ description: "the biggest process under the pane, by name" }),
    parts: t.Array(SpaceRamPart),
    pid: t.Number({ description: "the agent's own process, 0 when none" }),
    agentMb: t.Number({ description: "RAM of the agent's own process" }),
    cwd: t.String(),
  },
  { description: "One pane of a herdr space and its RAM." },
);
export const Space = t.Object(
  {
    hsession: t.String(HSESSION),
    id: t.String({ description: "herdr workspace id", examples: ["w1A"] }),
    label: t.String({ examples: ["demo-app"] }),
    repo: t.String({ description: 'repo name, "" when the space is not in a git checkout', examples: ["demo-app"] }),
    checkout: t.String({ examples: ["/home/you/Code/demo-app"] }),
    linked: t.Boolean({ description: "a linked git worktree (wt/...), not the repo's main checkout" }),
    root: t.String({ description: "the repo's main checkout" }),
    number: t.Number({ description: "herdr's order in the sidebar" }),
    status: t.String({ description: 'herdr\'s status for the whole space, "" when none' }),
    branch: t.String(),
    dirty: t.Number({ description: "uncommitted files" }),
    panes: t.Array(SpacePane),
    rssMb: t.Number(),
  },
  { description: "One herdr space: its checkout, branch, panes and RAM." },
);
export type Space = UnwrapSchema<typeof Space>;
export const SpacesResponse = t.Object(
  {
    at: t.Number({ description: "epoch ms" }),
    spaces: t.Array(Space),
    closed: t.Array(t.Object({ repo: t.String(), path: t.String(), branch: t.String() }), { description: "worktrees on disk of a repo with an open space, with no open space of their own" }),
    outside: t.Array(t.Object({ pid: t.Number(), rssMb: t.Number(), cmd: t.String() }), { description: "claude/bun/node processes no pane holds, biggest first" }),
    top: t.Array(
      t.Object({ what: t.String(), where: t.String({ description: 'a "<herdr session> <pane>", or "outside herdr"' }), rssMb: t.Number(), n: t.Number(), pids: t.Array(t.Number()) }),
      { description: "the whole machine's RAM by what and where, biggest first" },
    ),
    totalMb: t.Number({ description: "physical memory of the machine" }),
  },
  { description: "Every herdr space on this machine, closed worktrees, and RAM outside herdr." },
);
export type SpacesResponse = UnwrapSchema<typeof SpacesResponse>;

// ── GET /api/agents ──
export const AgentRow = t.Object(
  {
    kind: t.Union([t.Literal("pane"), t.Literal("background"), t.Literal("headless")]),
    agent: t.String({ description: "claude, omp, codex, ...", examples: ["claude"] }),
    status: t.String({ description: "herdr agent_status, a background state (busy/blocked/done), or headless" }),
    flag: t.Union([t.Literal(""), t.Literal("STALLED"), t.Literal("BLOCKED"), t.Literal("GHOST"), t.Literal("WAITING"), t.Literal("DEADREC"), t.Literal("stale")]),
    ageMin: t.Nullable(t.Number({ description: "minutes since the transcript was written; null = not found" })),
    sessionId: t.String({ ...SID, description: '"" for a claude at its first-run prompt' }),
    hsession: t.Optional(t.String(HSESSION)),
    pane: t.Optional(t.Nullable(t.String({ description: "herdr pane id, or the background session's id" }))),
    name: t.Optional(t.Nullable(t.String())),
    cwd: t.Optional(t.Nullable(t.String())),
    title: t.Optional(t.String({ description: "the session's title (Agent SDK)" })),
    programmatic: t.Optional(t.Boolean({ description: "headless only: its turns came by an SDK app or claude -p" })),
  },
  { description: "One agent on this machine, whatever holds it." },
);
export const AgentsResponse = t.Object(
  {
    at: t.Number({ description: "epoch ms" }),
    daemon: t.Boolean({ description: "a `claude daemon run` process hosts background sessions" }),
    rows: t.Array(AgentRow),
    throwaway: t.Record(t.String(), t.Number(), { description: "scripted one-shot runs in temp folders, counted by folder kind" }),
  },
  { description: "Every agent on this machine: herdr panes, background sessions, headless turns." },
);
export type AgentsResponse = UnwrapSchema<typeof AgentsResponse>;

// ── the cached herdr reads (layout, map, targets) carry when they were read ──
const cached = { cachedAt: t.Number({ description: "epoch ms of the read" }), stale: t.Boolean({ description: "true = the last read, a fresh one runs behind it" }) };

// ── GET /api/herdr/layout ──
export const HerdrLayout = t.Object(
  {
    sessions: t.Array(
      t.Object({
        name: t.String(HSESSION),
        workspaces: t.Array(
          t.Object({
            id: t.String(),
            label: t.String(),
            branch: t.Nullable(t.String()),
            worktree: t.Boolean({ description: "a linked git worktree" }),
            cwd: t.String(),
            panes: t.Number(),
            status: t.String(STATUS),
            focused: t.Boolean(),
            bot: t.Boolean({ description: "the asking session's repo is in this workspace" }),
            agents: t.Array(
              t.Object({
                pane: t.String(PANE),
                kind: t.Optional(t.Nullable(t.String({ description: "herdr's agent kind: claude, ..." }))),
                status: t.String(STATUS),
                name: t.Nullable(t.String()),
                sessionId: t.Nullable(t.String(SID)),
                current: t.Boolean({ description: "this pane runs the asking session" }),
              }),
            ),
          }),
        ),
      }),
    ),
    ...cached,
  },
  { description: "Every running herdr session on this machine, its workspaces and the agents in them." },
);

// ── GET /api/herdr/map ──
export const HerdrMapAgent = t.Object({
  pane: t.String(PANE),
  kind: t.Optional(t.Nullable(t.String())),
  status: t.String(STATUS),
  title: t.String(),
  cwd: t.String(),
  sessionId: t.Nullable(t.String(SID)),
});
export const HerdrMapWorkspace = t.Object({
  id: t.String(),
  label: t.String(),
  status: t.String(STATUS),
  focused: t.Boolean(),
  panes: t.Number(),
  branch: t.Nullable(t.String()),
  agents: t.Array(HerdrMapAgent),
});
export const HerdrMapSession = t.Object({
  name: t.String(HSESSION),
  machine: t.String({ examples: ["alpha"] }),
  via: t.Nullable(t.String({ description: "the herdr machine label it was read through; null = this machine" })),
  host: t.Nullable(t.String()),
  running: t.Boolean(),
  error: t.Nullable(t.String({ examples: ["not answering"] })),
  workspaces: t.Array(HerdrMapWorkspace),
});
export const HerdrMap = t.Object(
  { machine: t.String({ examples: ["alpha"] }), sessions: t.Array(HerdrMapSession), ...cached },
  { description: "Every herdr session this machine knows (running or stopped) and every enabled remote machine, with what runs in each." },
);

// ── GET /api/herdr/targets ──
export const HerdrTarget = t.Object({
  ref: t.String({ description: '"<machine>:<session>" for a local session, the machine label for a remote one', examples: ["alpha:default"] }),
  machine: t.String({ examples: ["alpha"] }),
  name: t.String(HSESSION),
  local: t.Boolean(),
  ok: t.Boolean({ description: "running and answering" }),
  error: t.Optional(t.String({ examples: ["stopped"] })),
  spaces: t.Number(),
  agents: t.Number(),
  botSpaces: t.Array(t.String(), { description: "workspaces of the asking session's repo" }),
  originalHere: t.Boolean({ description: "the session itself is live there" }),
});
export const HerdrTargets = t.Object(
  { board: t.Boolean(), machine: t.String({ examples: ["alpha"] }), sessions: t.Array(HerdrTarget), suggested: t.Nullable(t.String({ description: "the ref to pick first" })), ...cached },
  { description: "Where a session can run in herdr: herdr sessions on this machine and remote machines, best first." },
);

// ── POST /api/herdr/show ──
export const HerdrShowBody = t.Object({
  hsession: t.Optional(t.String({ ...HSESSION, description: "the herdr session (letters, digits, . _ -); required, an empty or bad one is 400" })),
  workspace: t.Optional(t.String({ description: "workspace id to focus", examples: ["w1A"] })),
  pane: t.Optional(t.String({ ...PANE, description: "pane to focus (wins over workspace)" })),
});
export const HerdrShowResult = t.Object(
  {
    hsession: t.String(HSESSION),
    workspace: t.Optional(t.String()),
    pane: t.Optional(t.String()),
    how: t.Union([t.Literal("raised"), t.Literal("opened"), t.Literal("failed")], { description: "raised = a WezTerm window already held it, opened = a new window" }),
  },
  { description: "How the herdr session was brought to the front." },
);

// ── POST /api/herdr/move ──
export const HerdrMoveBody = t.Object({
  sessionIds: t.Optional(t.Array(t.String(SID), { description: "only uuids are kept, at most 50" })),
  workspace: t.Optional(t.String({ description: 'the purrbot workspace to file under first ("local" = none preferred)', examples: ["demo-app"] })),
});
export const HerdrMoveResult = t.Object(
  {
    moved: t.Array(t.Object({ sessionId: t.String(SID), pane: t.String(PANE), hsession: t.String(HSESSION) })),
    skipped: t.Array(t.Object({ sessionId: t.String(SID), reason: t.String({ examples: ["not open in herdr"] }) })),
    filed: t.Array(t.Object({ sessionId: t.String(SID), workspace: t.String(), bot: t.String(), name: t.String() }), { description: "moved ones whose folder is a team bot" }),
  },
  { description: "Which herdr panes were closed, which were skipped and why, and where each moved session was filed." },
);

export const herdrModels = {
  HerdrAgent,
  Space,
  SpacesResponse,
  AgentRow,
  AgentsResponse,
  HerdrLayout,
  HerdrMap,
  HerdrTargets,
  HerdrShowResult,
  HerdrMoveResult,
};
