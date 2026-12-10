// purrbot doctor: is everything a purrbot CLI needs there? Every check only reads: GETs to the server through the purr
// SDK (info, keep, data, workspace, herdr, peers), `--version` of the local tools, `tailscale serve status`, and the
// CLI's own config file. gatherFacts() does the I/O; evaluate() and renderDoctor() are pure (bin/cli/cli.test.ts).
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname } from "node:path";
import { Purr, PurrError } from "../../sdk";
import { humanBytes, padEnd, type Paint } from "./format";

export type ServerInfo = {
  host?: string;
  port?: number;
  machine?: string;
  version?: string;
  claude?: string;
  claudeVersion?: string | null;
  configFile?: string;
  gateway?: string | null;
};
type Tool = { path: string | null; version?: string };
type Probe<T> = { ok: true; value: T } | { ok: false; missing: boolean; error: string }; // missing: the route is not on the server
export type Peer = { name: string; machine: string | null; state: string };

export type DoctorFacts = {
  cli: { version: string; bun: string; path: string };
  url: string;
  urlFromEnv: boolean;
  local: boolean; // the server is on this machine (loopback address)
  server: { ok: true; ms: number; info: ServerInfo } | { ok: false; error: string };
  keep?: Probe<unknown>;
  data?: Probe<{ what: string; path: string; files: number; bytes: number }[]>;
  dataDirExists?: boolean | null;
  cliConfig: { path: string; exists: boolean; error?: string; workspace?: string; talk: number };
  workspace: { id: string; probe?: Probe<{ name: string; bots: unknown[] }> };
  herdrPanes?: Probe<unknown[]>;
  peers?: Probe<{ tailnet: { online: number; peers: Peer[] } | null }>;
  tools: { claude: Tool; herdr: Tool; maw: Tool; tailscale: Tool };
  served?: string | null; // this server's tailnet https address; undefined = not checked
};

export type Check = { name: string; status: "ok" | "warn" | "fail" | "info"; detail: string; hint?: string };

const tilde = (p: string) => p.replace(homedir(), "~");

export function evaluate(f: DoctorFacts): Check[] {
  const c: Check[] = [];
  c.push({ name: "cli", status: "ok", detail: `purrbot ${f.cli.version} · bun ${f.cli.bun} · ${tilde(f.cli.path)}` });
  if (!f.server.ok) {
    c.push({
      name: "server",
      status: "fail",
      detail: `nothing answers at ${f.url}: ${f.server.error}`,
      hint: f.urlFromEnv ? "check PURRBOT_URL, or start the server it names" : "start it: bun server.ts in the purrbot folder · or point at another: PURRBOT_URL=http://host:port",
    });
  } else {
    const { info, ms } = f.server;
    c.push({ name: "server", status: "ok", detail: `${f.url} answers in ${ms} ms${info.machine ? ` · machine ${info.machine}` : ""}${info.gateway ? ` · gateway ${info.gateway}` : ""}` });
    if (!info.version) c.push({ name: "version", status: "warn", detail: `the server does not say its version: it is older than this CLI (${f.cli.version})`, hint: "restart it (bun server.ts) to load what this CLI expects" });
    else if (info.version !== f.cli.version) c.push({ name: "version", status: "warn", detail: `server ${info.version}, CLI ${f.cli.version}`, hint: "run both from the same checkout: restart the server, or use that checkout's bin/purrbot.ts" });
    else c.push({ name: "version", status: "ok", detail: `server and CLI are both ${info.version}` });
    // routes newer commands need: a 404 "not found" means the server predates them
    const missing = [
      f.keep && !f.keep.ok && f.keep.missing ? "keep (wake <session>, sleep, keep)" : "",
      f.peers && !f.peers.ok && f.peers.missing ? "peers (this check)" : "",
    ].filter(Boolean);
    if (missing.length) c.push({ name: "features", status: "warn", detail: `the server lacks ${missing.join(", ")}`, hint: "it is older than this CLI: restart it to load them" });
    else if (f.keep?.ok) c.push({ name: "features", status: "ok", detail: "keep, peers: every route this CLI calls is there" });
    if (f.data) {
      if (f.data.ok) {
        const d = f.data.value;
        const files = d.reduce((a, x) => a + x.files, 0);
        const bytes = d.reduce((a, x) => a + x.bytes, 0);
        const dir = info.configFile ? tilde(dirname(info.configFile)) : "?";
        const gone = f.local && f.dataDirExists === false;
        c.push({ name: "data", status: gone ? "info" : "ok", detail: `${dir} · ${d.length} stores · ${files} files · ${humanBytes(bytes)}${gone ? " · not made yet (a fresh install)" : ""}` });
      } else c.push({ name: "data", status: "warn", detail: `GET /api/data failed: ${f.data.error}` });
    }
  }
  const cc = f.cliConfig;
  if (cc.error) c.push({ name: "cli config", status: "fail", detail: `${tilde(cc.path)}: ${cc.error}`, hint: "fix it or remove it (it only holds the CLI's default workspace and talk sessions)" });
  else if (!cc.exists) c.push({ name: "cli config", status: "info", detail: `${tilde(cc.path)} not made yet (purrbot ws use <id> or a talk makes it)` });
  else c.push({ name: "cli config", status: "ok", detail: `${tilde(cc.path)} · default workspace ${cc.workspace ?? "local"} · ${cc.talk} talk session${cc.talk === 1 ? "" : "s"} remembered` });
  const ws = f.workspace;
  if (ws.id === "local") c.push({ name: "workspace", status: "ok", detail: "local (This computer)" });
  else if (ws.probe?.ok) c.push({ name: "workspace", status: "ok", detail: `${ws.id}: ${ws.probe.value.name}, ${ws.probe.value.bots.length} bots` });
  else if (ws.probe) c.push({ name: "workspace", status: "fail", detail: `${ws.id}: ${ws.probe.error}`, hint: "purrbot ws lists the workspaces · purrbot ws use local resets the CLI's default" });
  // Claude Code: the server's (it runs every turn), and the one on this PATH
  const cl = f.tools.claude;
  const onPath = cl.path ? `on PATH ${cl.version ?? "?"}` : "not on this PATH";
  if (f.server.ok) {
    const { claude, claudeVersion } = f.server.info;
    const bad = claude && claude !== "bundled" && !claudeVersion;
    c.push({
      name: "claude",
      status: bad ? "warn" : "ok",
      detail: `the server runs ${claude === "bundled" || !claude ? "the SDK's bundled claude" : `${tilde(claude)} ${claudeVersion ?? "(no --version answer)"}`} · ${onPath}`,
      ...(bad ? { hint: "check the Claude Code path in purrbot's Settings (or PURRBOT_CLAUDE)" } : {}),
    });
  } else c.push({ name: "claude", status: cl.path ? "ok" : "warn", detail: cl.path ? `${tilde(cl.path)} ${cl.version ?? ""}`.trim() : "not on this PATH" });
  const hd = f.tools.herdr;
  const panes = f.herdrPanes?.ok ? ` · the server sees ${f.herdrPanes.value.length} live Claude Code pane${f.herdrPanes.value.length === 1 ? "" : "s"}` : "";
  c.push(
    hd.path
      ? { name: "herdr", status: "ok", detail: `${hd.version ?? "herdr"} · ${tilde(hd.path)}${panes}` }
      : { name: "herdr", status: "warn", detail: "not on PATH", hint: "talk into open panes, summon, wake (long run) and active --tab need herdr" },
  );
  const mw = f.tools.maw;
  c.push(mw.path ? { name: "maw", status: "ok", detail: `${mw.version ?? "maw"}: oracle names resolve (talk neo)` } : { name: "maw", status: "info", detail: "not on PATH: name bots by folder path or workspace id" });
  const ts = f.tools.tailscale;
  if (!ts.path) c.push({ name: "tailnet", status: "info", detail: "no tailscale here: phone pairing and peers need it" });
  else if (f.served) c.push({ name: "tailnet", status: "ok", detail: `served at ${f.served} (purrbot pair prints the phone link)` });
  else if (f.served === null) c.push({ name: "tailnet", status: "info", detail: "this server is not served on the tailnet: purrbot pair shows the one command" });
  if (f.server.ok && f.peers) {
    if (!f.peers.ok) {
      if (!f.peers.missing) c.push({ name: "peers", status: "warn", detail: `GET /api/peers failed: ${f.peers.error}` });
    } else if (!f.peers.value.tailnet) c.push({ name: "peers", status: "info", detail: "the server sees no running tailscale: no peers to look for" });
    else {
      const { online, peers } = f.peers.value.tailnet;
      if (!peers.length) c.push({ name: "peers", status: "info", detail: `${online} machines online, no other purrbot answers` });
      else {
        const label = (x: Peer) => `${x.machine ?? x.name.trim()}${x.state === "ok" ? "" : x.state === "pair" ? " (needs pairing)" : ` (${x.state})`}`;
        c.push({ name: "peers", status: "ok", detail: `${peers.length} purrbot${peers.length === 1 ? "" : "s"} on the tailnet (${online} machines online): ${peers.map(label).join(", ")}` });
      }
    }
  }
  return c;
}

export function renderDoctor(checks: Check[], p: Paint, url: string): string {
  const col = Math.max(...checks.map((x) => x.name.length));
  const mark = { ok: p.ok, warn: p.warn, fail: p.fail, info: p.info };
  const markW = p.on ? 1 : 4;
  const lines = [`${p.bold("purrbot doctor")} ${p.dim("·")} ${url}`, ""];
  for (const x of checks) {
    lines.push(`  ${padEnd(mark[x.status], markW)} ${padEnd(x.name, col)}  ${x.detail}`);
    if (x.hint) lines.push(`  ${" ".repeat(markW)} ${" ".repeat(col)}  ${p.dim(`${p.on ? "→" : "hint:"} ${x.hint}`)}`);
  }
  const n = (s: Check["status"]) => checks.filter((x) => x.status === s).length;
  const fails = n("fail");
  const warns = n("warn");
  lines.push("", `${fails ? p.red(`${fails} failed`) : p.green("0 failed")} · ${warns ? p.yellow(`${warns} warning${warns === 1 ? "" : "s"}`) : "0 warnings"} · ${n("ok")} ok`);
  return lines.join("\n");
}

// ── the I/O: everything here only reads

// one read through the purr SDK, with a timeout: a failure is a value here, never thrown
async function probe<T>(call: (o: { timeout: number }) => Promise<unknown>, ms: number): Promise<Probe<T>> {
  try {
    const value = await call({ timeout: ms });
    // a 200 that is not JSON (the SDK hands back its text): another program answers at that address
    if (typeof value === "string") return { ok: false, missing: false, error: "not a purrbot answer (not JSON)" };
    return { ok: true, value: value as T };
  } catch (e) {
    if (!(e instanceof PurrError)) return { ok: false, missing: false, error: (e as Error).message };
    if (e.kind === "http") return { ok: false, missing: e.missingRoute, error: e.error };
    if (e.kind === "timeout") return { ok: false, missing: false, error: `no answer in ${ms / 1000} s` };
    const err = e.cause as Error & { code?: string };
    const msg = `${err?.code ?? ""} ${err?.message ?? e.error}`;
    const error = /ECONNREFUSED/.test(msg) ? "connection refused" : /ENOTFOUND|EAI_AGAIN/.test(msg) ? "no such host" : (err?.message ?? e.error);
    return { ok: false, missing: false, error };
  }
}

async function tool(name: string, args: string[] = ["--version"]): Promise<Tool> {
  const path = Bun.which(name);
  if (!path) return { path: null };
  try {
    const p = Bun.spawn([path, ...args], { stdout: "pipe", stderr: "pipe", stdin: "ignore" });
    const timer = setTimeout(() => p.kill(), 4000);
    const out = (await new Response(p.stdout).text()).trim().split("\n")[0];
    clearTimeout(timer);
    await p.exited;
    return { path, version: out || undefined };
  } catch {
    return { path };
  }
}

export async function gatherFacts(o: {
  url: string;
  urlFromEnv: boolean;
  cliVersion: string;
  cliPath: string;
  cliConfigPath: string;
  workspace: string;
  servedBase: (port: number) => string | null;
}): Promise<DoctorFacts> {
  const host = (() => {
    try {
      return new URL(o.url).hostname;
    } catch {
      return "";
    }
  })();
  const local = ["127.0.0.1", "localhost", "::1", "[::1]"].includes(host);
  const cliConfig: DoctorFacts["cliConfig"] = { path: o.cliConfigPath, exists: existsSync(o.cliConfigPath), talk: 0 };
  if (cliConfig.exists) {
    try {
      const j = JSON.parse(readFileSync(o.cliConfigPath, "utf8")) as { workspace?: string; talk?: Record<string, string> };
      cliConfig.workspace = j.workspace;
      cliConfig.talk = Object.keys(j.talk ?? {}).length;
    } catch (e) {
      cliConfig.error = `not valid JSON (${(e as Error).message})`;
    }
  }
  const tools = Promise.all([tool("claude"), tool("herdr"), tool("maw"), tool("tailscale", ["version"])]);
  const purr = new Purr({ url: o.url });
  const t0 = performance.now();
  const info = await probe<ServerInfo>((c) => purr.info(c), 4000);
  const ms = Math.round(performance.now() - t0);
  const facts: DoctorFacts = {
    cli: { version: o.cliVersion, bun: Bun.version, path: o.cliPath },
    url: o.url,
    urlFromEnv: o.urlFromEnv,
    local,
    server: info.ok ? { ok: true, ms, info: info.value } : { ok: false, error: info.error },
    cliConfig,
    workspace: { id: o.workspace },
    tools: { claude: { path: null }, herdr: { path: null }, maw: { path: null }, tailscale: { path: null } },
  };
  if (info.ok) {
    const [keep, data, ws, herdrPanes, peers] = await Promise.all([
      probe<unknown>((c) => purr.sessions.keeps(c), 4000),
      probe<{ what: string; path: string; files: number; bytes: number }[]>((c) => purr.data(c), 6000),
      o.workspace === "local" ? Promise.resolve(undefined) : probe<{ name: string; bots: unknown[] }>((c) => purr.workspaces.get(o.workspace, c), 4000),
      probe<unknown[]>((c) => purr.herdr.agents({}, c), 8000),
      probe<{ tailnet: { online: number; peers: Peer[] } | null }>((c) => purr.peers(c), 10000),
    ]);
    Object.assign(facts, { keep, data, herdrPanes, peers });
    facts.workspace.probe = ws;
    if (local && info.value.configFile) facts.dataDirExists = existsSync(dirname(info.value.configFile));
  }
  const [claude, herdr, maw, tailscale] = await tools;
  facts.tools = { claude, herdr, maw, tailscale };
  // `claude --version` says "2.1.337 (Claude Code)": the number is enough
  if (claude.version) facts.tools.claude.version = claude.version.split(" ")[0];
  // `tailscale version` prints the version on its first line; keep just that
  if (tailscale.version) facts.tools.tailscale.version = `tailscale ${tailscale.version}`;
  if (tailscale.path && local && info.ok && typeof info.value.port === "number") facts.served = o.servedBase(info.value.port);
  return facts;
}
