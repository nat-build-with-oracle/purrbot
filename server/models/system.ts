// Shapes of the system routes (server/routes/system.ts): this purrbot's facts, its peers, pairing, the warm pools,
// live session states, the ghq repo list and git facts for folders.
import { t, type UnwrapSchema } from "elysia";

const SID = { examples: ["11111111-2222-3333-4444-555555555555"] };

// ── GET /api/info ──
export const SystemTerminal = t.Object(
  {
    key: t.String({ description: 'a session id, or "new:<cwd>" for a terminal with no session yet' }),
    running: t.Boolean(),
    exitCode: t.Nullable(t.Number()),
    attached: t.Boolean({ description: "a browser view holds it now" }),
    startedAt: t.Number({ description: "epoch ms" }),
  },
  { description: "One terminal this server runs." },
);
export const Info = t.Object(
  {
    host: t.String({ description: "the address the server listens on", examples: ["127.0.0.1"] }),
    port: t.Number({ examples: [4747] }),
    machine: t.String({ description: "this machine's name, lower case", examples: ["alpha"] }),
    version: t.Nullable(t.String({ description: "package.json version", examples: ["26.12.11"] })),
    sites: t.Array(t.String(), { description: "hosted page origins CORS lets in (PURRBOT_SITES)" }),
    claude: t.String({ description: 'the claude binary path, or "bundled"' }),
    claudeVersion: t.Nullable(t.String({ description: "first word of `claude --version`; null when claude is bundled" })),
    configFile: t.String({ description: "absolute path of config.json" }),
    charter: t.Nullable(t.String({ description: "PURRBOT_CHARTER" })),
    uploads: t.Nullable(t.String({ description: "PURRBOT_UPLOADS" })),
    gateway: t.Nullable(t.String({ description: "host of the server's own ANTHROPIC_BASE_URL" })),
    terminals: t.Array(SystemTerminal),
  },
  { description: "This purrbot: where it listens, its versions, its config file and its terminals." },
);
export type Info = UnwrapSchema<typeof Info>;

// ── GET /api/peer ── one object for both answers (local: host; not local: machine + url)
export const PeerLookup = t.Object(
  {
    local: t.Boolean({ description: "the machine asked is this one (or none was asked)" }),
    host: t.Optional(t.String({ description: "local only: this server's machine name", examples: ["alpha"] })),
    machine: t.Optional(t.String({ description: "not local: the machine asked, lower case", examples: ["beta"] })),
    url: t.Optional(t.Nullable(t.String({ description: "not local: the PURRBOT_PEERS URL for it, null when none" }))),
  },
  { description: "Which purrbot runs a machine's bots: this one, or a peer from PURRBOT_PEERS." },
);
export type PeerLookup = UnwrapSchema<typeof PeerLookup>;

// ── GET /api/peers ──
export const Peer = t.Object(
  {
    name: t.String({ description: "the tailnet's name for the machine", examples: ["beta"] }),
    machine: t.Nullable(t.String({ description: "the machine name that purrbot reports; null from older ones" })),
    url: t.String({ description: "https://<machine>.<tailnet>[:port]" }),
    state: t.Union([t.Literal("ok"), t.Literal("pair"), t.Literal("site")], { description: "ok = usable from the asking page; pair = asks for pairing; site = that page is not allowed there" }),
  },
  { description: "Another purrbot on the tailnet." },
);
export const PeerList = t.Object(
  { tailnet: t.Nullable(t.Object({ online: t.Number({ description: "online tailnet machines" }), peers: t.Array(Peer) }), { description: "null: no tailscale on this machine, or it is stopped" }) },
  { description: "The other purrbots on this machine's tailnet." },
);

// ── /api/pair ──
export const SystemPairLink = t.Object(
  {
    link: t.Nullable(t.String({ description: "the phone link; null = not served on the tailnet yet" })),
    qr: t.Nullable(t.String({ description: "the link's QR code, an SVG document" })),
    port: t.Number(),
    here: t.Boolean({ description: "asked from this computer itself" }),
  },
  { description: "The phone pairing link and its QR code." },
);
export const SystemPairToken = t.Object({ token: t.String({ description: "the pair token" }), port: t.Number() }, { description: "The pairing token, for `purrbot pair`." });

// ── pools ──
export const PoolStatus = t.Object(
  {
    session: t.Nullable(t.String({ ...SID, description: "null before the first turn has named its session" })),
    busy: t.Boolean(),
    turns: t.Number(),
    aliveSec: t.Number(),
    idleSec: t.Number(),
    closesInSec: t.Nullable(t.Number({ description: "null while busy" })),
  },
  { description: "One warm Claude Code process kept for a session." },
);
export const SystemPool = t.Object(
  { engine: t.String({ description: "config.json engine: cli (default), pool, oneshot, omp, or an engine plugin's id", examples: ["cli"] }), warm: t.Array(PoolStatus) },
  { description: "The chat engine and the warm processes it keeps." },
);
export const SystemOmpWarm = t.Object({ key: t.String(), busy: t.Boolean(), sessions: t.Array(t.String()) }, { description: "One warm omp ACP process." });

// ── GET /api/session-states ──
export const SessionState = t.Object(
  {
    session: t.String(SID),
    state: t.Union([t.Literal("need"), t.Literal("work"), t.Literal("idle")], { description: "need = an approval waits or its pane stands at a menu; work = a turn runs or herdr says working" }),
    title: t.Optional(t.String()),
    bot: t.Optional(t.String({ description: "the bot's name from its folder" })),
    cwd: t.Optional(t.String()),
    pane: t.Optional(t.String({ description: "herdr pane, for a session live in herdr" })),
    hsession: t.Optional(t.String()),
  },
  { description: "What one live session is doing." },
);
export type SessionState = UnwrapSchema<typeof SessionState>;

// ── GET /api/repos, /api/where ──
export const SystemRepos = t.Object(
  { root: t.Nullable(t.String({ description: "ghq root; null without ghq", examples: ["/home/you/Code"] })), repos: t.Array(t.String({ examples: ["/home/you/Code/github.com/you/demo-app"] })) },
  { description: "Every repo in the ghq tree." },
);
export const SystemWhere = t.Object(
  {
    git: t.Boolean({ description: "the folder is in a git checkout" }),
    branch: t.Nullable(t.String({ description: 'null = not a git repo, "detached" = no branch', examples: ["main"] })),
    worktree: t.Nullable(t.String({ description: "the linked worktree's folder name; null = the main checkout" })),
  },
  { description: "Where a folder stands in git." },
);

export const systemModels = { Info, PeerLookup, PeerList, SystemPairLink, SystemPairToken, PoolStatus, SystemPool, SessionState, SystemRepos, SystemWhere };
