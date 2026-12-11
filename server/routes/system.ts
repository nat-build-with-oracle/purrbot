// This purrbot itself: its facts, its peers, pairing, the audit log, the warm pool, what is working now, the repo
// picker and git facts for folders.
import { Elysia, t } from "elysia";
import type { Server } from "bun";
import { readAudit } from "../http/audit";
import { configFile, readConfig } from "../workspaces/config";
import { parsers, SITES } from "../http/http";
import { ompWarm } from "../engines/omp-acp";
import { isRemote, pairLink, pairQrSvg, pairToken } from "../http/pair";
import { isWarm, poolStatus, releaseWarm } from "../engines/pool";
import { ghqRepos } from "../workspaces/repos";
import { tailnetPeers } from "../http/tailnet";
import { termStatus } from "../herdr/terminals";
import { commonModels } from "../models/common";
import { SessionState, SystemOmpWarm, SystemWhere, systemModels } from "../models/system";
import type { Purr } from "../app";

const ipOf = (server: unknown, req: Request) => (server as Server<unknown> | null)?.requestIP(req)?.address;
const peerUrl = (machine: string) =>
  (process.env.PURRBOT_PEERS ?? "").split(",").map((x) => x.trim().replace(/\/$/, "")).find((u) => u && new URL(u).hostname.split(".")[0].toLowerCase() === machine);
const SID = { examples: ["11111111-2222-3333-4444-555555555555"] };

export const systemRoutes = (purr: Purr) =>
  new Elysia({ name: "purr/system", prefix: "/api", tags: ["System"] })
    .use(parsers)
    .model({ ...commonModels, ...systemModels })
    .decorate("purr", purr)
    .get("/info", {
      response: { 200: "Info" },
      detail: {
        summary: "Describe this purrbot",
        description: "Where this server listens, its machine name and version, the claude binary and version, its config file, gateway and terminals. `purrbot status` / `doctor` and the tailnet probe of other purrbots read it.",
      },
    }, ({ purr }) => ({
      host: purr.host,
      port: purr.port,
      machine: purr.machine,
      version: purr.version,
      sites: [...SITES],
      claude: purr.claude() ?? "bundled",
      claudeVersion: purr.claudeVersion(),
      configFile: configFile(),
      charter: process.env.PURRBOT_CHARTER ?? null,
      uploads: process.env.PURRBOT_UPLOADS ?? null,
      gateway: process.env.ANTHROPIC_BASE_URL ? new URL(process.env.ANTHROPIC_BASE_URL).host : null,
      terminals: termStatus(),
    }))
    // which purrbot runs a machine's bots: this one (local) or a peer from PURRBOT_PEERS (the CLI asks there)
    .get("/peer", {
      query: t.Object({ machine: t.Optional(t.String({ description: "machine name, compared lower-cased", examples: ["beta"] })) }),
      response: { 200: "PeerLookup" },
      detail: {
        summary: "Find the purrbot that runs a machine",
        description: "This purrbot when the machine is this one (or none is named), else the PURRBOT_PEERS URL whose first host label is that machine. The CLI asks it before talking to a bot elsewhere.",
      },
    }, ({ purr, query }) => {
      const m = (query.machine ?? "").toLowerCase();
      if (!m || m === purr.machine) return { local: true, host: purr.machine };
      return { local: false, machine: m, url: peerUrl(m) ?? null };
    })
    // the other purrbots on the tailnet, tried from here over https (tailnet.ts); the hosted Connect page lists them
    .get("/peers", {
      response: { 200: "PeerList" },
      detail: {
        summary: "List other purrbots on the tailnet",
        description: "Reads `tailscale status`, tries every online machine's https address for a purrbot and says whether the asking page's origin may use it. Cached 15 s per origin. The hosted Connect page lists them.",
      },
    }, async ({ purr, headers }) => ({ tailnet: await tailnetPeers(headers.origin ?? null, purr.port, purr.defaultPort) }))
    // scan to pair (pair.ts): the phone link and its QR code for the page. Only this computer, or a device already
    // through the gate (it holds the token), gets here; a new token (POST, renew) stays with the computer itself
    .get("/pair", {
      response: { 200: "SystemPairLink" },
      detail: {
        summary: "Get the phone pairing link and QR code",
        description: "The link a phone opens to pair with this purrbot, and its QR code as an SVG document. Only this computer or an already paired device gets here. The Pair page shows it.",
      },
    }, ({ purr, request, server }) => {
      const link = pairLink(purr.port);
      return { link, qr: link ? pairQrSvg(link) : null, port: purr.port, here: !isRemote(request, ipOf(server, request)) };
    })
    // pairing info for `purrbot pair`: only from this computer itself
    .post("/pair", {
      parse: "lenient",
      body: t.Object({ renew: t.Optional(t.Boolean({ description: "true = a new token, which unpairs every device" })) }),
      response: { 200: "SystemPairToken", 403: "ErrorBody" },
      detail: {
        summary: "Get or renew the pairing token",
        description: "The pairing token and port, for `purrbot pair` and the Pair page's renew. renew makes a new token and unpairs every device. Only from the computer running purrbot.",
      },
    }, ({ purr, request, server, body, status }) => {
      if (isRemote(request, ipOf(server, request))) return status(403, { error: "only from the computer running purrbot" });
      return { token: pairToken(Boolean(body.renew)), port: purr.port };
    })
    // the audit log (audit.ts): newest first
    .get("/audit", {
      query: t.Object({ limit: t.Optional(t.Number({ description: "lines, newest first (default 200, at most 2000)", examples: [30] })) }),
      // each line is the free-form record audit() wrote ({ at, ... }), secrets masked
      response: { 200: t.Array(t.Unknown()) },
      detail: { summary: "Read the audit log", description: "The newest lines of this purrbot's audit log, newest first. The team page's Audit panel reads it." },
    }, ({ query }) => readAudit(query.limit ?? 200))
    // sessions a purrbot chat turn is writing right now (the sidebar spins their dot)
    .get("/pool/omp", {
      response: { 200: t.Array(SystemOmpWarm) },
      detail: { summary: "List warm omp processes", description: "The omp ACP processes this server keeps warm, whether each is busy and the sessions it holds." },
    }, () => ompWarm())
    .get("/pool", {
      response: { 200: "SystemPool" },
      detail: { summary: "Show the chat engine and its warm pool", description: "The configured chat engine and the Claude Code processes kept warm per session, with when each closes." },
    }, () => ({ engine: readConfig().engine ?? "cli", warm: poolStatus() }))
    // purrbot unfocus / herdr-sleep wake start `claude --resume` outside the server: let a parked process go first,
    // so the woken pane is the only process on that session
    .post("/pool/release", {
      parse: "lenient",
      body: t.Object({ sessions: t.Optional(t.Array(t.String(SID), { description: "session ids; anything not a uuid is ignored" })) }),
      response: { 200: t.Object({ released: t.Array(t.String(SID)) }) },
      detail: {
        summary: "Release warm processes of sessions",
        description: "Closes the parked warm Claude Code process of each session, so a pane woken outside the server is the only process on it. The sdk's pool.release() calls it before a wake.",
      },
    }, ({ body }) => {
      const ids = (body.sessions ?? []).filter((x) => /^[0-9a-f-]{36}$/.test(x));
      const was = ids.filter((id) => isWarm(id));
      for (const id of was) releaseWarm(id, "woken in herdr (purrbot unfocus)");
      return { released: was };
    })
    // this server's turns, and any other purrbot server's (from the lock files)
    .get("/working", {
      response: { 200: t.Array(t.String(SID)) },
      detail: { summary: "List sessions a chat turn is writing now", description: "Ids of sessions a purrbot chat turn is writing right now, on this server or another purrbot server on this machine. The sidebar spins their dot." },
    }, ({ purr }) => purr.working())
    // what every live session is doing (needs you / working / idle), as one list: the MQTT plugin's feed, and anyone's
    .get("/session-states", {
      response: { 200: t.Array(SessionState) },
      detail: { summary: "List what every live session is doing", description: "Every live herdr Claude pane plus purrbot's own turns and waiting approvals, each as need, work or idle. The MQTT plugin publishes it." },
    }, ({ purr }) => purr.sessionStates())
    // every repo in the ghq tree, for New chat's picker (repos.ts); { root: null, repos: [] } without ghq
    .get("/repos", {
      response: { 200: "SystemRepos" },
      detail: { summary: "List repos in the ghq tree", description: "Every repo under the ghq root, for New chat's picker. Kept 5 minutes and refreshed behind; empty without ghq." },
    }, () => ghqRepos())
    // branch + worktree of folders, for the cards and rows: ?cwd=a&cwd=b
    .get("/where", {
      query: t.Object({ cwd: t.Optional(t.Array(t.String({ examples: ["/home/you/Code/demo-app"] }), { description: "absolute folders, repeat the key: ?cwd=a&cwd=b (at most 200)" })) }),
      response: { 200: t.Record(t.String(), SystemWhere) },
      detail: { summary: "Show branch and worktree of folders", description: "For each absolute folder asked: is it in git, its branch and its linked worktree. Cached 30 s per folder. Cards and rows read it." },
    }, ({ purr, query }) => {
      const out: Record<string, ReturnType<Purr["gitWhere"]>> = {};
      for (const c of (query.cwd ?? []).slice(0, 200)) if (c.startsWith("/")) out[c] = purr.gitWhere(c);
      return out;
    });
