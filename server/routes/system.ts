// This purrbot itself: its facts, its peers, pairing, the audit log, the warm pool, what is working now, the repo
// picker and git facts for folders.
import { Elysia } from "elysia";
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
import type { Purr } from "../app";

const ipOf = (server: unknown, req: Request) => (server as Server<unknown> | null)?.requestIP(req)?.address;
const peerUrl = (machine: string) =>
  (process.env.PURRBOT_PEERS ?? "").split(",").map((x) => x.trim().replace(/\/$/, "")).find((u) => u && new URL(u).hostname.split(".")[0].toLowerCase() === machine);

export const systemRoutes = (purr: Purr) =>
  new Elysia({ name: "purr/system", prefix: "/api" , tags: ["System"] })
    .use(parsers)
    .decorate("purr", purr)
    .get("/info", ({ purr }) => ({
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
    .get("/peer", ({ purr, query }) => {
      const m = (query.machine ?? "").toLowerCase();
      if (!m || m === purr.machine) return { local: true, host: purr.machine };
      return { local: false, machine: m, url: peerUrl(m) ?? null };
    })
    // the other purrbots on the tailnet, tried from here over https (tailnet.ts); the hosted Connect page lists them
    .get("/peers", async ({ purr, headers }) => ({ tailnet: await tailnetPeers(headers.origin ?? null, purr.port, purr.defaultPort) }))
    // scan to pair (pair.ts): the phone link and its QR code for the page. Only this computer, or a device already
    // through the gate (it holds the token), gets here; a new token (POST, renew) stays with the computer itself
    .get("/pair", ({ purr, request, server }) => {
      const link = pairLink(purr.port);
      return { link, qr: link ? pairQrSvg(link) : null, port: purr.port, here: !isRemote(request, ipOf(server, request)) };
    })
    // pairing info for `purrbot pair`: only from this computer itself
    .post("/pair", { parse: "lenient" }, ({ purr, request, server, body, status }) => {
      if (isRemote(request, ipOf(server, request))) return status(403, { error: "only from the computer running purrbot" });
      return { token: pairToken(Boolean((body as { renew?: boolean }).renew)), port: purr.port };
    })
    // the audit log (audit.ts): newest first
    .get("/audit", ({ query }) => readAudit(Number(query.limit ?? 200)))
    // sessions a purrbot chat turn is writing right now (the sidebar spins their dot)
    .get("/pool/omp", () => ompWarm())
    .get("/pool", () => ({ engine: readConfig().engine ?? "cli", warm: poolStatus() }))
    // purrbot unfocus / herdr-sleep wake start `claude --resume` outside the server: let a parked process go first,
    // so the woken pane is the only process on that session
    .post("/pool/release", { parse: "lenient" }, ({ body }) => {
      const s = (body as { sessions?: unknown }).sessions;
      const ids = (Array.isArray(s) ? s : []).filter((x): x is string => typeof x === "string" && /^[0-9a-f-]{36}$/.test(x));
      const was = ids.filter((id) => isWarm(id));
      for (const id of was) releaseWarm(id, "woken in herdr (purrbot unfocus)");
      return { released: was };
    })
    // this server's turns, and any other purrbot server's (from the lock files)
    .get("/working", ({ purr }) => purr.working())
    // what every live session is doing (needs you / working / idle), as one list: the MQTT plugin's feed, and anyone's
    .get("/session-states", ({ purr }) => purr.sessionStates())
    // every repo in the ghq tree, for New chat's picker (repos.ts); { root: null, repos: [] } without ghq
    .get("/repos", () => ghqRepos())
    // branch + worktree of folders, for the cards and rows: ?cwd=a&cwd=b
    .get("/where", ({ purr, request }) => {
      const out: Record<string, ReturnType<Purr["gitWhere"]>> = {};
      for (const c of new URL(request.url).searchParams.getAll("cwd").slice(0, 200)) if (c.startsWith("/")) out[c] = purr.gitWhere(c);
      return out;
    });
