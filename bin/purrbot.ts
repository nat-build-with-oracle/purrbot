#!/usr/bin/env bun
// purrbot CLI: drive the local purrbot server from a terminal (or from another agent).
// It only calls the server's HTTP API (http://127.0.0.1:4747 by default, PURRBOT_URL to change), and every call goes
// through the purr SDK (sdk/), the same client `maw purr` and other programs use.
//
// Every command, with its flags, notes and examples, is listed in bin/cli/commands.ts: `purrbot help` prints the
// grouped overview, `purrbot help <command>` (or `<command> --help`) one command, `purrbot help --json` all of it.
// The argument parser (bin/cli/args.ts) checks each flag against that list: a typo is an error, never a silent no-op
// (`--dyr` used to run the real turn). Exit codes: 0 ok, 1 runtime error (no server, refused, not found), 2 usage
// error (a missing argument, an unknown flag or command), 3 a turn that gave up on an API error (a 429 that stayed
// after its retries, a limit: the reply is Claude Code's error line, not an answer). Colour only on a terminal, never
// with NO_COLOR or --no-color.
//
// The workspace for --ws defaults to the one set with `purrbot ws use` (~/.config/purrbot/cli.json, moved by
// PURRBOT_CLI_CONFIG), else "local" (This computer).
import { chmodSync, closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { dataDir } from "../server/core/datadir";
import { pairQrText, servedBase } from "../server/http/pair";
import { Purr, PurrError } from "../sdk";
import type { KeepView, LiveAgent, ProofRow, Sleep, TurnRequest, Workspace, WorkspaceBot as WsBot } from "../sdk";
import { claudeDir, claudeFile, gitRoot, realCwd, turnFile } from "../server/sessions/session-home";
import { neverAnswered } from "../server/sessions/answered";
import { parseArgs } from "./cli/args";
import { sidebarLines } from "./cli/sidebar";
import { inPlaceArgv, planFocus, sleepLog, type SleepCard } from "./cli/focus";
import { parsePrefer, preferOrgs } from "./cli/prefer-org";
import { anyValueFlag, commandNames, findCommand, GLOBAL, specFor } from "./cli/commands";
import { evaluate, gatherFacts, renderDoctor } from "./cli/doctor";
import { ago, closest, colorEnabled, fit, humanBytes, paint, table } from "./cli/format";
import { commandJson, helpJson, named, PROG, renderCommand, renderOverview, usageLines } from "./cli/help";
import { outsideCommand, outsideCommands } from "./cli/outside";
import { directTurn, DirectRefused, engineOrRefuse, herdrPanes, holderText, newestSession, sessionHome } from "../server/lite/turn";
import type { DirectEngine } from "../server/lite/engines";

const BASE = (process.env.PURRBOT_URL ?? "http://127.0.0.1:4747").replace(/\/+$/, "");
// a server on another machine: folders named on the command line are on that machine, not this one
const REMOTE = !/^(127\.|localhost$|\[?::1\]?$)/.test(new URL(BASE).hostname);
const CFG = process.env.PURRBOT_CLI_CONFIG || dataDir("cli.json");
const cfg = (): { workspace?: string; talk?: Record<string, string>; prefer?: string[] } => {
  try {
    return JSON.parse(readFileSync(CFG, "utf8"));
  } catch {
    return {};
  }
};
const saveCfg = (c: ReturnType<typeof cfg>) => {
  mkdirSync(dirname(CFG), { recursive: true });
  writeFileSync(CFG, JSON.stringify(c, null, 2));
};
const VERSION = (() => {
  try {
    return (JSON.parse(readFileSync(join(import.meta.dir, "..", "package.json"), "utf8")) as { version?: string }).version ?? "?";
  } catch {
    return "?";
  }
})();

// args: positionals + --flags, each flag checked against the command's own list (bin/cli/args.ts)
const parsed = parseArgs(process.argv.slice(2), GLOBAL, specFor, anyValueFlag, closest);
const pos = parsed.pos;
const flags = parsed.flags;
const typed = parsed.cmd; // the command as typed (talk, hey, wake...), before the maw verbs below map it onto others
const wsId = () => String(flags.ws ?? cfg().workspace ?? "local");
const asJson = Boolean(flags.json);
// colour and symbols on a terminal only, never with NO_COLOR or --no-color: P for stdout, PE for stderr
const P = paint(colorEnabled(process.stdout.isTTY, process.env, Boolean(flags["no-color"])));
const PE = paint(colorEnabled(process.stderr.isTTY, process.env, Boolean(flags["no-color"])));

// what to do when a server does not answer: this CLI's own server, or a peer's
const serverHint = (base: string) =>
  base !== BASE
    ? "that is another machine's purrbot: purrbot doctor lists the peers this server can reach"
    : process.env.PURRBOT_URL
      ? "check PURRBOT_URL, or start the server it names · purrbot doctor checks the whole setup"
      : "start it: bun server.ts in the purrbot folder · another server: PURRBOT_URL=http://host:port";
// a call the server refused: its own words, plus the next step where there is one
function failed(status: number, error: string | undefined, method: string, path: string, base: string): never {
  const err = error ?? `HTTP ${status}`;
  // the server's catch-all answer: no such route there, so that server is older than this CLI (it was "not found")
  if (status === 404 && err === "not found")
    die(`the server at ${base} has no ${method} ${path.split("?")[0]}: it is older than this CLI (${VERSION})`, "restart it (bun server.ts) to load the new routes · purrbot doctor checks the rest");
  die(err, err === "no such workspace" ? "purrbot ws lists the workspaces" : undefined);
}

// Every call to the server goes through the purr SDK (sdk/). A call the server refuses, or a server that is not there,
// ends the CLI in cliFail with the server's own words and the next step. A call stopped by its caller (chat's Ctrl-C)
// is left to the caller's own catch.
function cliFail(e: PurrError): void {
  if (e.kind === "aborted") return;
  if (e.kind === "http") failed(e.status ?? 0, e.error, e.method, e.path, e.url);
  die(`no purrbot server answers at ${e.url}`, serverHint(e.url));
}
const purr = new Purr({ url: BASE, onError: cliFail });
// a peer's purrbot (a team member on another machine): the same client, its address
const purrAt = (base: string) => (base === BASE ? purr : purr.with({ url: base }));
// a stream the caller stopped before any answer came ends quietly; stopped while it was read, it throws (to chat's catch)
async function* quietStop<E>(events: AsyncIterable<E>): AsyncGenerator<E> {
  try {
    yield* events;
  } catch (e) {
    if (e instanceof PurrError && e.kind === "aborted" && e.stage === "request") return;
    throw e;
  }
}

// a long-running body (purrbot discord) must outlive one failed call: there die() throws, and the message handler
// answers with the error instead of the process exiting (the server restarting killed the bridge, 2026-12-05)
let keepAlive = false;
// like a purr call, but an error comes back as { error } instead of ending the process (the Discord bridge must live
// on; a check that may fail). The call runs on a client without cliFail
const quiet = purr.with({ onError: undefined });
// No server to ask (ask/talk --direct, or the server did not answer), or a purrbot-lite server (it runs turns only):
// the lookups a turn needs (herdr panes, the folder's sessions) are read on this machine, and with "direct" the turn
// itself runs here too (server/lite/turn.ts). null: the full server answers everything, as before.
type LocalMode = "direct" | "lite" | null;
let local: LocalMode = null;
// the engine of a direct or lite turn (server/lite/engines.ts): --engine codex | thclaws | claude (cli, pool ...: Claude)
let localEngine: DirectEngine | null = null;
async function useLocalEngine(): Promise<DirectEngine> {
  if (localEngine) return localEngine;
  try {
    localEngine = await engineOrRefuse(typeof flags.engine === "string" ? flags.engine : null);
  } catch (e) {
    if (e instanceof DirectRefused) die(e.message);
    throw e;
  }
  return localEngine;
}
// what a local turn reports as its engine: "direct" / "lite" for Claude (as before engines), "direct:codex" for others
const localEngineName = () => (localEngine && localEngine.id !== "claude" ? `${local}:${localEngine.id}` : String(local));
// talk remembers its session per folder; another engine's session per folder and engine (a Claude id means nothing to Codex)
const talkKey = (bot: Target["bot"], cwd: string) => `${base0(bot)}|${cwd}${local && localEngine && localEngine.id !== "claude" ? `|${localEngine.id}` : ""}`;
// the Claude Code agents open in herdr: from the server, or read here when there is none
const herdrList = (fresh = false): Promise<LiveAgent[]> => (local ? herdrPanes() : purr.herdr.agents(fresh ? { fresh } : undefined));
async function soft<T extends { error?: string }>(call: (p: Purr) => Promise<unknown>): Promise<T> {
  try {
    const d = await call(quiet);
    return (d !== null && typeof d === "object" ? d : { error: String(d).slice(0, 200) }) as T;
  } catch (e) {
    if (!(e instanceof PurrError)) throw e;
    if (e.kind !== "http") return { error: `purrbot server not answering at ${BASE}: ${e.error}` } as T;
    const d = (e.body !== null && typeof e.body === "object" ? e.body : { error: String(e.body ?? "").slice(0, 200) }) as { error?: string };
    return { ...d, error: d.error ?? `HTTP ${e.status}` } as T;
  }
}
// a runtime error (exit 1): what went wrong, then the next step when there is one
function die(msg: string, hint?: string): never {
  if (keepAlive) throw new Error(msg);
  // --json: a script reads stdout, so the failure is a JSON object there too
  msg = named(msg);
  if (asJson) console.log(JSON.stringify({ ok: false, error: msg }, null, 2));
  console.error(`${PROG}: ${msg}`);
  if (hint) console.error(PE.dim(`  ${named(hint)}`));
  process.exit(1);
}
// a usage error (exit 2): what is wrong, the command's usage lines, and where its help is
function usage(msg: string, name: string | null | undefined = typed): never {
  if (keepAlive) throw new Error(msg);
  msg = named(msg);
  if (asJson) console.log(JSON.stringify({ ok: false, error: msg, usage: true }, null, 2));
  console.error(`${PROG}: ${msg}`);
  const c = name && name !== "help" ? findCommand(name) : undefined;
  if (c) console.error(usageLines(c).map((u, i) => `${i ? "       " : "usage: "}${u}`).join("\n"));
  console.error(PE.dim(c ? `more: ${PROG} help ${c.name}` : `every command: ${PROG} help`));
  process.exit(2);
}
// progress and plan lines (stderr). --json is quiet unless --verbose: the final object carries the same facts
const note = (s: string) => {
  if (!asJson || flags.verbose) process.stderr.write(s);
};
const out = (v: unknown, pretty: () => void) => (asJson ? console.log(JSON.stringify(v, null, 2)) : pretty());
// an aligned table on stdout: a dim header on a terminal only (a pipe gets just the rows), the flex column cut to the
// terminal's width (a pipe gets whole values)
function printTable(rows: string[][], o: { head?: string[]; align?: ("left" | "right")[]; flex?: number; indent?: string } = {}) {
  const tty = Boolean(process.stdout.isTTY);
  const width = tty ? (process.stdout.columns ?? 120) - (o.indent?.length ?? 0) : undefined;
  for (const l of table(rows, { head: tty && o.head ? o.head.map((h) => P.dim(h)) : undefined, align: o.align, flex: o.flex, maxWidth: width })) console.log((o.indent ?? "") + l);
}
// an empty list: said on stderr (stdout stays clean for a script), with the next step
const none = (what: string, next?: string) => process.stderr.write(PE.dim(named(`${what}${next ? ` · ${next}` : ""}\n`)));

// WsBot, Workspace and LiveAgent are the server's own shapes, from the SDK (sdk/types.ts)

// A bot is named by its id in the workspace, given as a folder path, or named as an oracle maw knows
// (`maw locate`: "mycelium", "laris-co/drdo-oracle"; an ambiguous short name prints maw's choices).
type Oracle = { name: string; org: string; repo: string; local_path: string; via?: string };
// maw locate only knows registered oracles: one budded later, or living in another herdr session (viral, nsm...), is
// missed ("praedaeng not found in 312 registered", 2026-12-05). Fallback: the agents open in herdr (every session),
// then the ghq tree, matched on the folder name without "-oracle" and without separators ("sai samorn" =
// sai-samorn-oracle). Two or more matches -> say which, never guess.
const squash = (x: string) => x.toLowerCase().replace(/-oracle$/, "").replace(/[^a-z0-9]/g, "");
// A target written owner/repo names one oracle: a folder is it only when its git remote AND (for a ghq checkout) its
// path say that owner and repo. A folder of another org with the same repo name is "not found", never used in its place:
// "nat-build-with-oracle/people-oracle" ran in laris-co/people-oracle (issue #76). A bare name has no owner to check.
type Slug = { owner: string; repo: string };
function wantedSlug(ref: string): Slug | null {
  const parts = ref.split("/").filter(Boolean);
  return parts.length >= 2 ? { owner: parts.at(-2)!.toLowerCase(), repo: squash(parts.at(-1)!) } : null;
}
// owner/repo of a folder's origin remote (https, ssh or scp form), as written; null when it has none
function remoteName(dir: string): string | null {
  const r = Bun.spawnSync(["git", "-C", dir, "remote", "get-url", "origin"], { stdout: "pipe", stderr: "ignore", timeout: 4000 });
  const m = r.stdout.toString().trim().match(/[:/]([^/:@]+)\/([^/]+?)(?:\.git)?\/?$/);
  return m ? `${m[1]}/${m[2]}` : null;
}
function remoteSlug(dir: string): Slug | null {
  const n = remoteName(dir);
  return n ? { owner: n.split("/")[0].toLowerCase(), repo: squash(n.split("/")[1]) } : null;
}
const sameSlug = (a: Slug, b: Slug) => a.owner === b.owner && a.repo === b.repo;
const pathSlug = (dir: string): Slug => {
  const p = dir.split("/");
  return { owner: (p.at(-2) ?? "").toLowerCase(), repo: squash(p.at(-1) ?? "") };
};
// the folder is the owner/repo asked for. ghq: the path is <owner>/<repo>, so it must match too. A folder with no remote
// is judged by its path (or by what maw says it is: fallback)
function isSlug(dir: string, want: Slug, opts: { ghq?: boolean; fallback?: Slug } = {}): boolean {
  const remote = remoteSlug(dir);
  if (remote && !sameSlug(remote, want)) return false;
  if (opts.ghq && !sameSlug(pathSlug(dir), want)) return false;
  return Boolean(remote) || sameSlug(opts.fallback ?? pathSlug(dir), want);
}
// what a folder really is, for the "not found" line: its remote, else its path
const slugText = (dir: string) => {
  const s = remoteSlug(dir) ?? pathSlug(dir);
  return `${s.owner}/${dir.split("/").at(-1)}`;
};
function notThisOracle(ref: string, near: string[]): never {
  const names = [...new Set(near.map(slugText))];
  die(
    `"${ref}" is not on this machine${names.length ? ` (${names.join(", ")} ${names.length === 1 ? "has" : "have"} that name, another owner)` : ""}`,
    `ghq get ${ref} to clone it${names.length ? `, or ask ${names[0]}` : ""}`,
  );
}
// live herdr agents a name points at by what a person sees: the herdr workspace label ("homekeeper-oracle") or the
// agent's own name. Homekeeper runs in laris-co/homelab under a workspace named homekeeper-oracle, so neither maw
// locate (homekeeper-oracle checkout, nothing open there) nor the folder name found it (Nat 2026-12-06)
async function liveByLabel(ref: string): Promise<LiveAgent[]> {
  const want = squash(ref.split("/").pop() ?? ref);
  if (!want) return [];
  const all = await herdrList().catch(() => [] as LiveAgent[]);
  return all.filter((a) => a.cwd && [a.workspace, a.name].some((n) => n && squash(n) === want));
}
async function findByName(ref: string): Promise<Oracle | null> {
  const want = squash(ref.split("/").pop() ?? ref);
  if (!want) return null;
  const slug = wantedSlug(ref);
  const near: string[] = []; // folders with the repo name but another owner or remote
  const keep = (dirs: string[], ghq = false) => (slug ? dirs.filter((d) => isSlug(d, slug, { ghq }) || (near.push(d), false)) : dirs);
  const asOracle = (path: string, via: string): Oracle => {
    const parts = path.split("/");
    return { name: parts.at(-1)!.replace(/-oracle$/, ""), org: parts.at(-2) ?? "", repo: parts.at(-1)!, local_path: path, via };
  };
  const live = (await herdrList().catch(() => [] as LiveAgent[])).filter((a) => a.cwd && squash(a.cwd.split("/").pop()!) === want);
  const liveDirs = keep([...new Set(live.map((a) => a.cwd!))]);
  if (liveDirs.length === 1) {
    const a = live.find((x) => x.cwd === liveDirs[0])!;
    return asOracle(liveDirs[0], `found open in herdr ${a.hsession} ${a.pane}`);
  }
  if (liveDirs.length > 1) die(`"${ref}" matches several folders open in herdr: ${liveDirs.join(", ")}: give the path`);
  const byLabel = await liveByLabel(ref);
  const labelDirs = keep([...new Set(byLabel.map((a) => a.cwd!))]);
  if (labelDirs.length === 1) {
    const a = byLabel.find((x) => x.cwd === labelDirs[0])!;
    return asOracle(labelDirs[0], `found open in herdr ${a.hsession} ${a.pane} (workspace ${a.workspace ?? a.name})`);
  }
  const g = Bun.spawnSync(["ghq", "list", "-p"], { stdout: "pipe", stderr: "ignore" });
  const dirs = keep(g.stdout.toString().split("\n").filter((d) => d && squash(d.split("/").pop()!) === want), true);
  if (dirs.length === 1) return asOracle(dirs[0], "found in the ghq tree");
  if (dirs.length > 1) die(`"${ref}" matches several repos: ${dirs.join(", ")}: give the path`);
  if (near.length) notThisOracle(ref, near);
  return null;
}

async function resolveBot(ref: string): Promise<{ cwd: string; bot?: WsBot; ws?: Workspace; oracle?: Oracle }> {
  const id = wsId();
  if (id !== "local") {
    const ws = await purr.workspaces.get(id);
    const low = ref.toLowerCase();
    const bot = ws.bots.find((b) => b.id === ref || b.cwd === resolve(ref) || [b.name, ...(b.aliases ?? [])].some((n) => n.toLowerCase() === low || n.toLowerCase().replace(/ oracle$/, "") === low));
    if (bot) return { cwd: bot.cwd, bot, ws };
  }
  // an explicit path (/, ./, ../, ~) is a folder; a bare name is an oracle first, then a folder here. Folder-first sent
  // "talk neo" run from /opt/tmp into /opt/tmp/neo, a scratch folder, not neo-oracle (2026-12-05)
  const explicit = /^(\/|\.{1,2}(\/|$)|~(\/|$))/.test(ref);
  const p = resolve(ref.replace(/^~(?=\/|$)/, homedir()));
  if (explicit) {
    // another machine's server (PURRBOT_URL, e.g. https://nsmbox.<tailnet>:4748): the folder is on THAT machine, so an
    // absolute path goes as it is and its server says whether it exists. This machine's disk says nothing about it.
    if (REMOTE) {
      if (ref.startsWith("/")) return { cwd: ref };
      die(`a folder on ${new URL(BASE).host} needs its full path there`, "e.g. /home/nat/Code/<org>/<repo>");
    }
    if (existsSync(p)) return { cwd: p };
    die(`no such folder: ${p}`);
  }
  const oracle = await mawLocate(ref);
  const slug = wantedSlug(ref);
  if (oracle && slug && !isSlug(oracle.local_path, slug, { fallback: { owner: oracle.org.toLowerCase(), repo: squash(oracle.repo) } })) notThisOracle(ref, [oracle.local_path]);
  if (oracle) {
    // maw's checkout has nothing open, but a herdr workspace with that name runs the oracle in another folder: use it
    const all = await herdrList().catch(() => [] as LiveAgent[]);
    if (!all.some((a) => inFolder(oracle.local_path)(a.cwd))) {
      const byLabel = await liveByLabel(ref);
      const dirs = [...new Set(byLabel.map((a) => a.cwd!))].filter((d) => !slug || isSlug(d, slug));
      const a = byLabel.find((x) => x.cwd === dirs[0]);
      if (dirs.length === 1 && a) return { cwd: dirs[0], oracle: { ...oracle, local_path: dirs[0], via: `maw locate, but open in herdr ${a.hsession} ${a.pane} (workspace ${a.workspace ?? a.name})` } };
    }
    return { cwd: oracle.local_path, oracle };
  }
  if (existsSync(p)) return { cwd: p };
  const found = await findByName(ref);
  if (found) return { cwd: found.local_path, oracle: found };
  die(
    `no bot "${ref}" in workspace ${id}, no such folder, maw does not know it, and no herdr pane or ghq repo matches`,
    id === "local" ? "name a folder (./repo, ~/x), an oracle maw knows, or a team bot with --ws <id>" : `purrbot bots --ws ${id} lists that team's bots`,
  );
}

// maw's registry of oracles. null when maw is missing or the name is unknown; dies on an ambiguous name
// (maw lists the full names to pick from) or when the oracle has no checkout on this machine.
// The maw on PATH is maw-cli's Bun CLI (…/maw-cli/src/js/src/cli.ts). Beside cli.ts it ships sdk.ts (maw-cli #75): the
// oracle-lookup SDK `maw locate` itself runs, plain node:fs code loaded here and run in process, with no process per
// lookup. It holds the rules too (one row per org/repo, preferred orgs), so purrbot and `maw locate` give one answer.
// A maw-cli from before the SDK: its two mod.*.ts files, with purrbot's copies of those rules on top. A maw that is
// neither (a compiled host, an older maw) is run as `maw locate --json`.
type MawOracle = { name: string; org: string; repo: string; localPath: string };
type MawResolution = { kind: "found"; oracle: MawOracle; how: string; org?: string; passedOver?: MawOracle[] } | { kind: "none" } | { kind: "ambiguous"; candidates: MawOracle[]; org?: string };
type MawLib =
  | { sdk: true; locate: (name: string, opts?: { prefer?: readonly string[] }) => MawResolution; dir: string }
  | { sdk: false; read: () => MawOracle[]; resolve: (o: MawOracle[], target: string) => MawResolution; dir: string };
// the SDK_VERSION this purrbot speaks; a maw-cli whose SDK moved past it is used through its mod files or a spawn
const MAW_SDK_VERSION = 1;
let mawLib: MawLib | null | undefined;
async function loadMawCli(bin = Bun.which("maw")): Promise<MawLib | null> {
  if (mawLib !== undefined) return mawLib;
  mawLib = null;
  if (!bin) return null;
  let dir: string;
  try {
    dir = dirname(realpathSync(bin));
  } catch {
    return null;
  }
  try {
    const sdk = join(dir, "sdk.ts");
    if (existsSync(sdk)) {
      const m = await import(sdk);
      if (m.SDK_VERSION === MAW_SDK_VERSION && typeof m.locate === "function") return (mawLib = { sdk: true, locate: m.locate, dir });
    }
  } catch {
    /* a broken sdk.ts: try the mod files */
  }
  try {
    const reg = join(dir, "mod.readOracleRegistry.ts");
    const res = join(dir, "mod.resolveOracle.ts");
    if (!existsSync(reg) || !existsSync(res)) return null;
    const [a, b] = await Promise.all([import(reg), import(res)]);
    if (typeof a.readOracleRegistry === "function" && typeof b.resolveOracle === "function") mawLib = { sdk: false, read: a.readOracleRegistry, resolve: b.resolveOracle, dir };
  } catch {
    mawLib = null;
  }
  return mawLib;
}
// (maw-cli before its SDK only; the SDK does this itself.) One oracle listed twice because its org was written in two
// cases: the disk scan finds the clone under one ("acmeproject"), and `maw bud` wrote the fleet file with the org as typed
// ("Acmeproject", with no checkout of its own). GitHub and the Mac's disk ignore case, so both rows are one repo; keep the
// one with a checkout. Every name lookup of that oracle died as "matches 2 oracles" (#86).
function oneRowPerRepo(all: MawOracle[]): MawOracle[] {
  const keep = new Map<string, number>();
  const out: MawOracle[] = [];
  for (const o of all) {
    const k = `${o.org}/${o.repo}`.toLowerCase();
    const at = keep.get(k);
    if (at === undefined) keep.set(k, out.push(o) - 1);
    else if (!out[at].localPath && o.localPath) out[at] = o;
  }
  return out;
}
// The name through maw-cli in process: the SDK's answer, or (before the SDK) its resolver plus purrbot's rules.
// The orgs saved with `purrbot locate --prefer` (cli.json) are passed to the SDK; none saved there: maw's own
// (`maw locate --prefer`, maw.config.json locatePrefer) apply.
function mawResolve(lib: MawLib, ref: string): MawResolution {
  const prefer = cfg().prefer;
  if (lib.sdk) return lib.locate(ref, prefer ? { prefer } : {});
  const r = lib.resolve(oneRowPerRepo(lib.read()), ref);
  if (r.kind !== "ambiguous") return r;
  // the orgs saved with `locate --prefer` win; only the first of them that has a match is offered (bin/cli/prefer-org.ts)
  const { kept, org, dropped } = preferOrgs(r.candidates, prefer ?? []);
  if (kept.length > 1) return { kind: "ambiguous", candidates: kept, org };
  const k = kept[0];
  const how = k.name.toLowerCase() === ref.toLowerCase() ? "name" : k.name.toLowerCase().startsWith(ref.toLowerCase()) ? "prefix" : "substring";
  return { kind: "found", oracle: k, how, org, passedOver: dropped };
}
async function mawLocate(ref: string): Promise<Oracle | null> {
  if (!Bun.which("maw") || /^[.~\/]/.test(ref)) return null;
  let o: Oracle;
  const lib = await loadMawCli();
  if (lib) {
    let r: MawResolution;
    try {
      r = mawResolve(lib, ref);
    } catch {
      return null;
    }
    if (r.kind === "none") return null;
    if (r.kind === "ambiguous") {
      const shown = r.candidates.slice(0, 10);
      const w = Math.max(...shown.map((c) => c.name.length));
      die(`'${ref}' matches ${r.candidates.length} oracles${r.org ? ` in ${r.org}` : ""}:\n${shown.map((c) => `    ${c.name.padEnd(w)}  purrbot locate ${c.org}/${c.repo}`).join("\n")}${r.candidates.length > 10 ? `\n    … ${r.candidates.length - 10} more` : ""}`);
    }
    const passed = r.passedOver?.length ? `: ${r.org} first, not ${r.passedOver.map((d) => `${d.org}/${d.repo}`).join(", ")}` : "";
    o = { name: r.oracle.name, org: r.oracle.org, repo: r.oracle.repo, local_path: r.oracle.localPath, via: `maw-cli locate, by ${r.how}${passed}` };
  } else {
    const r = Bun.spawnSync(["maw", "locate", ref, "--json", "--no-remote"], { stdout: "pipe", stderr: "pipe", timeout: 8000 });
    const err = (r.stderr.toString() + r.stdout.toString()).trim();
    if (/matches \d+ oracles/.test(err)) die(err.replace(/^maw: /, ""));
    if (r.exitCode !== 0) return null;
    try {
      o = JSON.parse(r.stdout.toString());
    } catch {
      return null;
    }
  }
  if (!o.local_path || !existsSync(o.local_path)) die(`oracle ${o.org}/${o.repo} has no checkout on this machine (maw says ${o.local_path || "none"})`);
  return o;
}

// where a folder is, measured here: machine, folder, main checkout or worktree, branch (git, never guessed)
type Where = { machine: string; folder: string; worktree: string; branch: string };
function whereOf(cwd: string, machine?: string): Where {
  const git = (...a: string[]) => Bun.spawnSync(["git", "-C", cwd, ...a], { stdout: "pipe", stderr: "pipe", timeout: 4000 }).stdout.toString().trim();
  const top = git("rev-parse", "--show-toplevel");
  const common = git("rev-parse", "--path-format=absolute", "--git-common-dir");
  const main = common ? common.replace(/\/\.git$/, "") : "";
  return {
    machine: machine || Bun.spawnSync(["hostname", "-s"], { stdout: "pipe" }).stdout.toString().trim(),
    folder: cwd,
    worktree: !top ? "not a git repo" : top === main ? "main checkout" : top,
    branch: git("branch", "--show-current") || (top ? "detached" : "-"),
  };
}

// the last `max` bytes of a transcript, as whole JSONL lines (the first, cut line dropped): active, online
function transcriptTail(f: string, size: number, max = 65536): string[] {
  const n = Math.min(size, max);
  const fd = openSync(f, "r");
  const b = Buffer.alloc(n);
  readSync(fd, b, 0, n, size - n);
  closeSync(fd);
  return b.toString("utf8").split("\n").slice(1).filter(Boolean);
}
// a transcript's newest event: USER prompt, -> tool call, <- result, SAY text; plus its cwd and entrypoint
function transcriptLastEvent(lines: string[]): { kind: string; text: string; cwd?: string; who?: string } {
  let cwd: string | undefined, who: string | undefined;
  for (let i = lines.length - 1; i >= 0; i--) {
    let d: any;
    try {
      d = JSON.parse(lines[i]);
    } catch {
      continue;
    }
    cwd ??= d.cwd;
    who ??= d.entrypoint;
    const c = d.message?.content;
    if (d.type === "user" && typeof c === "string") return { kind: "USER", text: c, cwd, who };
    if (d.type === "user" && Array.isArray(c) && c[0]?.type === "tool_result") {
      const r = c[0].content;
      return { kind: "<-", text: typeof r === "string" ? r : (r ?? []).map((y: any) => y.text ?? "").join(" "), cwd, who };
    }
    if (d.type === "assistant" && Array.isArray(c)) {
      const x = [...c].reverse().find((y: any) => y.type === "tool_use" || (y.type === "text" && y.text.trim()));
      if (x) return x.type === "tool_use" ? { kind: "->", text: `${x.name} ${JSON.stringify(x.input)}`, cwd, who } : { kind: "SAY", text: x.text, cwd, who };
    }
  }
  return { kind: "", text: "", cwd, who };
}

// talk memory key: the machine the session lives on (a peer bot's sessions are on that peer), then the folder
const base0 = (bot?: { machine?: string }) => bot?.machine ?? "local";

const IDLE = new Set(["idle", "done"]);
// the agents open in herdr. fresh: past the server's 3 s cache, for a decision: a pane closed a moment ago is still in the
// cache, and talk planned "open + idle", typed into the closed pane and died on "not live" (#84). An older server
// ignores ?fresh=1 and answers from its cache, as before.
const liveAgents = (fresh = false) => (local ? herdrPanes() : purr.herdr.agents({ fresh }));
// a folder as asked, or its real path: herdr and Claude Code report the real one (on macOS /tmp is /private/tmp), so
// talk asked through the link never matched its open pane or its sessions (#85). The target stays the folder as asked
// (#51). A folder on another machine is not resolved here.
// the repo root a subfolder's sessions start at (session-home.ts turnHome), or null: not in git, or the root itself
function subRoot(cwd: string): string | null {
  const root = gitRoot(cwd);
  return root && root !== cwd && root !== realCwd(cwd) ? root : null;
}
function inFolder(cwd: string, remote = false): (p?: string | null) => boolean {
  let real = cwd;
  if (!remote)
    try {
      real = realpathSync(cwd);
    } catch {}
  return (p?: string | null) => p === cwd || p === real;
}
// talk: find the agent open in herdr in this folder; idle -> type the message into its pane and say where it went.
// none open, or busy without --wait -> null, and the caller asks ad hoc.
type LiveSent = { mode: "live"; sent: boolean; herdr: string; pane: string; session: string; status: string; replyTo: string | null; where: Where; at: number };
async function talkLive(cwd: string, text: string, askWhere: boolean, name: string, only?: string): Promise<LiveSent | null> {
  // only: talk --session <id> names one of several panes in this folder (two agents in one checkout, 2026-12-10)
  const ours = (x: { cwd?: string | null; sessionId?: string }) => inFolder(cwd)(x.cwd) && (!only || x.sessionId === only);
  const here = (await liveAgents(true)).filter(ours);
  if (!here.length) {
    note(`· no agent open in herdr in ${cwd}: asking ad hoc\n`);
    return null;
  }
  let a = here.find((x) => IDLE.has(x.status));
  if (!a && flags.wait) {
    const until = Date.now() + Number(flags.minutes ?? 10) * 60_000;
    note(`· ${here.map((x) => `${x.hsession} ${x.pane}`).join(", ")} busy: waiting until idle (up to ${flags.minutes ?? 10} min)\n`);
    while (!a && Date.now() < until) {
      await Bun.sleep(5000);
      a = (await liveAgents()).filter(ours).find((x) => IDLE.has(x.status));
    }
  }
  if (!a) {
    note(`· busy in herdr ${here.map((x) => `${x.hsession} ${x.pane} (${x.status})`).join(", ")}: asking ad hoc instead (--wait to wait for it)\n`);
    return null;
  }
  const others = here.filter((x) => x !== a);
  if (others.length) note(`· also open in this folder: ${others.map((x) => `${x.hsession} ${x.pane} (session ${x.sessionId})`).join(", ")}: --session <id> picks one\n`);
  // the reply address: my herdr pane (maw hey style), else a purrbot turn; with neither, the answer stays in its pane
  // only a pane with an agent in it can take "herdr agent prompt": a plain shell pane (a script, a human's terminal)
  // would get the answer typed in as a command (proof run 2026-12-05, wQR:p3), so it is no reply address
  const mine = process.env.HERDR_PANE_ID;
  const me = mine && (await purr.herdr.agents()).some((x) => x.pane === mine && x.hsession === (process.env.HERDR_SESSION || x.hsession)) ? mine : undefined;
  const from = process.env.PURRBOT_BOT_NAME || (me ? `${process.env.HERDR_SESSION ?? "default"} ${me}` : "purrbot CLI");
  const back = me
    ? `\nAnswer back with: herdr${process.env.HERDR_SESSION ? ` --session ${process.env.HERDR_SESSION}` : ""} agent prompt ${me} "[reply from ${name}] <your answer>"`
    : "";
  const where = askWhere ? WHERE_ASK.replace("End your reply", "End your answer") : "";
  const w = whereOf(cwd);
  const res: LiveSent = { mode: "live", sent: false, herdr: a.hsession, pane: a.pane, session: a.sessionId, status: a.status, replyTo: me ?? null, where: w, at: Date.now() };
  if (flags.dry) {
    note(`· plan: open + ${a.status} in herdr ${a.hsession} ${a.pane} (session ${a.sessionId}) -> would type into that pane; reply address ${me ?? "none"}\n· dry run: nothing sent\n`);
    return res;
  }
  res.at = Date.now(); // liveAnswer takes our own line only from here on: an older copy of the same words is not it
  const r = await soft<{ sent?: boolean; to?: string; error?: string }>((p) => p.sessions.send(a.sessionId, `[from ${from}] ${text}${back}${where}`));
  // the pane closed between the look and the send (the server looks again, fresh, and finds no writer): nothing was
  // typed anywhere, so the turn goes ad hoc and resumes that session, like a talk to a closed pane (#84)
  if (r.error === "not live") {
    note(`· ${a.hsession} ${a.pane} closed before the message went in: asking ad hoc instead\n`);
    return null;
  }
  if (r.error) die(r.error);
  res.sent = r.sent !== false;
  if (!asJson) console.log(`sent into ${a.hsession} ${a.pane} (${r.to ?? "herdr"}) · ${me ? `the answer comes back into pane ${me}` : "no reply address: read it with herdr pane read " + a.pane}`);
  note(`· where (checked): machine=${w.machine} folder=${w.folder} worktree=${w.worktree} branch=${w.branch} herdr=${a.hsession} pane=${a.pane} session=${a.sessionId}\n`);
  return res;
}

// the answer of a live herdr session to what talkLive just typed in: read from its transcript (the jsonl grows as it
// works), done when the pane is idle again and the last thing written is assistant text. Tool calls are reported on
// the way. Up to --minutes (default 10).
// apiError: the last thing written is Claude Code's own error line (isApiErrorMessage: "Not logged in · Please run /login",
// a rate limit it gave up on), not an answer (#83)
type LiveApiError = { error: string; status?: number };
async function liveAnswer(cwd: string, live: LiveSent, marker: string, onTool: (name: string) => void): Promise<{ text: string; ms: number; apiError: LiveApiError | null; session: string }> {
  const { FolderTails } = await import("./cli/transcript-tail");
  // talkLive sent already: each transcript steps back 200 KB so our own user line (it starts with "[from ") is in its
  // first read. The session herdr names is read, and so is any other transcript of the folder written since the send:
  // herdr can name a session the pane moved on from (pigment 2026-12-10). Reading is in bytes (LineTail, dustboy-ble).
  const tails = new FolderTails(claudeDir(cwd), claudeFile(cwd, live.session), live.at - 2000);
  let file: string | null = null; // the transcript our message landed in
  const t0 = Date.now();
  const until = t0 + Number(flags.minutes ?? 10) * 60_000;
  let text = "";
  let apiError: LiveApiError | null = null;
  let started = false;
  let locked = false; // the answer is final: what came after it belongs to another turn
  let quiet = 0;
  const seenTools = new Set<string>();
  while (Date.now() < until) {
    await Bun.sleep(2000);
    for (const { file: f, lines } of tails.read()) {
      if (file && f !== file) continue;
      for (const l of lines) {
        let e: any;
        try {
          e = JSON.parse(l);
        } catch {
          continue;
        }
        const content = e?.message?.content;
        // our own message (it carries the Discord message id): from here on, what the agent writes is the answer
        const has = (x: unknown) => String(x ?? "").includes(marker);
        // written after the send: an older copy of the same words further back is not ours (no timestamp: taken)
        const ours = !(Date.parse(e.timestamp) < live.at - 5000);
        if (e.type === "user" && ours && (typeof content === "string" ? has(content) : Array.isArray(content) && content.some((b: any) => b.type === "text" && has(b.text)))) {
          if (!file) (file = f), tails.keep(f);
          (started = true), (text = ""), (apiError = null), (locked = false);
          continue;
        }
        if (!started || f !== file) continue;
        // the turn ended: the Stop hook ran (an attachment with hookEvent "Stop", then system stop_hook_summary). What
        // the agent writes after that is a new turn the hook asked for, not the answer. Without this, the design-check
        // Stop hook in transcriber-oracle (2026-12-05) replaced the real answer with its findings report.
        if (text && ((e.type === "system" && e.subtype === "stop_hook_summary") || (e.type === "attachment" && e.attachment?.hookEvent === "Stop"))) {
          locked = true;
          continue;
        }
        // likewise a later user line that is not a tool result (a queued message) starts a new turn
        if (e.type === "user") {
          const toolResult = Array.isArray(content) && content.some((b: any) => b.type === "tool_result");
          if (!toolResult && text) locked = true;
          continue;
        }
        if (locked || e.type !== "assistant" || !Array.isArray(content)) continue;
        for (const b of content) {
          if (b.type === "tool_use" && !seenTools.has(b.id)) seenTools.add(b.id), onTool(b.name);
          if (b.type === "text" && b.text?.trim()) (text = b.text.trim()), (apiError = e.isApiErrorMessage === true ? { error: String(e.error ?? "api_error"), status: typeof e.apiErrorStatus === "number" ? e.apiErrorStatus : undefined } : null);
        }
      }
    }
    if (locked) break; // answered; the agent went on into another turn (a hook), no need to wait for it
    const st = (await purr.herdr.agents()).find((a) => a.pane === live.pane && a.hsession === live.herdr);
    if (!st) break; // the pane closed
    // done: idle again after it started on our message, with an answer written; two quiet polls in a row
    if (started && IDLE.has(st.status) && text) {
      if (++quiet >= 2) break;
    } else quiet = 0;
  }
  // the session that answered: the file our message landed in, else the one herdr named
  return { text, ms: Date.now() - t0, apiError, session: file ? file.split("/").pop()!.replace(/\.jsonl$/, "") : live.session };
}

// the channel spool shared with the laris discord plugin's relay mode (mcp/channel.ts reads it): one JSON file per
// message in <cwd>/.discord-relay/in/, written only while a reader marks <cwd>/.discord-relay/alive (every 15 s)
function relayAlive(cwd: string): boolean {
  try {
    return Date.now() - statSync(join(cwd, ".discord-relay", "alive")).mtimeMs < 45_000;
  } catch {
    return false;
  }
}
function writeRelay(cwd: string, m: Record<string, unknown> & { message_id: string }) {
  const root = join(cwd, ".discord-relay");
  for (const d of [root, join(root, "in")]) mkdirSync(d, { recursive: true, mode: 0o700 }), chmodSync(d, 0o700);
  if (!existsSync(join(root, ".gitignore"))) writeFileSync(join(root, ".gitignore"), "*\n");
  const name = `${Date.now()}-${m.message_id}.json`;
  const tmp = join(root, "in", `.${name}.tmp`);
  writeFileSync(tmp, JSON.stringify(m) + "\n", { mode: 0o600 });
  renameSync(tmp, join(root, "in", name));
  return join(root, "in", name);
}
// purrbot's channel notes each answer in out/<message_id>.json (the laris reader does not: then this times out)
async function waitRelayOut(cwd: string, id: string, ms: number): Promise<boolean> {
  const f = join(cwd, ".discord-relay", "out", `${id}.json`);
  for (const until = Date.now() + ms; Date.now() < until; await Bun.sleep(1500)) if (existsSync(f)) return true;
  return false;
}

// asked into a prompt (ask --where, and by default for an oracle found through maw): the answer ends with where it ran
const WHERE_ASK =
  "\n\n---\nEnd your reply with one line, measured by running commands, never guessed:\n" +
  "WHERE machine=<hostname -s> folder=<pwd> worktree=<git rev-parse --show-toplevel, or 'main checkout' when it is the main one> " +
  "branch=<git branch --show-current> session=<your Claude Code session id: $PURRBOT_SESSION if set, else the newest .jsonl name in ~/.claude/projects/<this folder's real path, as pwd -P prints it, with every character that is not a letter or a digit as ->/, without .jsonl>";

// the WHERE line the AI wrote (machine=.. folder=.. worktree=main checkout ..): values may hold spaces
function parseWhere(text: string): Record<string, string> | null {
  const line = text.split("\n").reverse().find((l) => /^\W*WHERE\s+\w+=/.test(l.trim()));
  if (!line) return null;
  const body = line.trim().replace(/^\W*WHERE\s+/, "").replace(/[`*]+$/, "");
  const o: Record<string, string> = {};
  for (const m of body.matchAll(/(\w+)=(.*?)(?=\s+\w+=|$)/g)) o[m[1]] = m[2].trim();
  return o;
}

// ask, talk and chat share these three steps: resolve the target once, pick the session, run one turn
type Target = { ref: string; cwd: string; bot?: WsBot & { machine?: string }; ws?: Workspace; oracle?: Oracle; kind: string; name: string; askWhere: boolean; remote: boolean; permissionMode?: string; origin?: "human" | "agent"; via?: string };
async function target(ref: string): Promise<Target> {
  const { cwd, bot, ws, oracle } = await resolveBot(ref);
  const b = bot as (WsBot & { machine?: string }) | undefined;
  const kind = bot ? "workspace bot" : oracle ? "oracle" : "folder";
  // plan lines: every decision this command makes, so a surprising target, session or engine can be seen (--dry stops
  // before anything is sent)
  note(`· plan: "${ref}" -> ${bot ? `workspace bot ${bot.name} (${ws?.id})` : oracle ? `oracle ${oracle.org}/${oracle.repo} (${oracle.via ?? "maw locate"})` : "folder"} -> ${cwd}${b?.machine ? ` on ${b.machine}` : ""}\n`);
  // a bot on a peer: only this machine's herdr is seen, so it goes the ad-hoc way
  const remote = b?.machine ? !(await purr.peer(b.machine)).local : false;
  return { ref, cwd, bot: b, ws, oracle, kind, name: bot?.name ?? oracle?.name ?? ref, askWhere: !flags["no-where"] && (Boolean(flags.where) || Boolean(oracle)), remote };
}

type Pick = { sessionId?: string; how: string };
// No server's session list (direct, or purrbot-lite): the session is picked from Claude Code's own files here. The point
// is to reach a SLEEPING oracle, so a plain ask resumes the folder's newest session too: --session <id> picks one,
// --new starts fresh. A session a herdr pane holds is never taken (two writers split a .jsonl).
async function pickLocal(t: Target): Promise<Pick> {
  const engine = await useLocalEngine();
  const panes = await herdrPanes();
  const given = typeof flags.session === "string" ? flags.session : undefined;
  if (given) {
    const h = await engine.heldBy(given, panes);
    if (h) die(`session ${given} is open in ${holderText(h)}: two writers would split it`, `talk types into that pane once the server is up · without one, ask another session (--new, or none for the newest free one)`);
    return { sessionId: given, how: "resume (--session)" };
  }
  if (flags.new || flags.fresh) return { how: "new session" };
  if (flags.live) {
    const last = cfg().talk?.[talkKey(t.bot, t.cwd)];
    if (last && (await engine.heldBy(last, panes))) note(`· last talk session ${last.slice(0, 8)} is open in a herdr pane: typing into it needs the server, so another session answers\n`);
    else if (last && sessionHome(t.cwd, last, engine)) {
      note(`· continuing session ${last} (--new for a fresh one)\n`);
      return { sessionId: last, how: "continue talk session" };
    }
  }
  const newest = await newestSession(t.cwd, engine, panes);
  if (newest) {
    const inPane = panes.filter((a) => inFolder(t.cwd)(a.cwd)).map((a) => `${a.hsession ?? "default"} ${a.pane}`);
    note(`· resuming the newest session in this folder no pane holds: ${newest.sessionId} (${new Date(newest.mtime).toISOString().slice(0, 16).replace("T", " ")} UTC; --new for a fresh one)${inPane.length ? ` · open in herdr, not used: ${inPane.join(", ")}` : ""}\n`);
    return { sessionId: newest.sessionId, how: "resume newest session in folder" };
  }
  if (flags.resume) die(`no session yet in ${t.cwd} that no herdr pane holds: drop --resume to start one`);
  return { how: "new session" };
}
async function pickSession(t: Target): Promise<Pick> {
  if (local) return pickLocal(t);
  const { cwd, bot } = t;
  const ours = inFolder(cwd, Boolean(bot?.machine));
  // one fresh look at herdr for every decision here: a pane closed a moment ago must not refuse its own session or start
  // a new one beside it (#84)
  let panes: LiveAgent[] | undefined;
  const open = async () => (panes ??= await liveAgents(true));
  // a subfolder of a repo: since #53 its new sessions start at the repo's root (session-home.ts), so they are filed and
  // listed under the root. This folder's own are the root's sessions whose turns were asked for it: the server's proof
  // rows name the asked folder (#68). A sibling subfolder's sessions, and the root's own, are not taken.
  const root = bot?.machine ? null : subRoot(cwd);
  const mine = async <T extends { sessionId: string; cwd?: string | null }>(all: T[]): Promise<T[]> => {
    if (!root) return all.filter((x) => ours(x.cwd));
    const atRoot = inFolder(root);
    // a server from before #68 answers 404 here, and it never wrote the asked folder down either: then there are none
    const r = await soft<{ sessions?: string[]; error?: string }>((p) => p.startedFor(realCwd(cwd)));
    const started = new Set(r.sessions ?? []);
    return all.filter((x) => ours(x.cwd) || (atRoot(x.cwd) && started.has(x.sessionId)));
  };
  // a session whose every turn failed (a usage limit, not logged in: only Claude Code's error lines) is no conversation
  // to carry on (#155). Only a transcript on this machine is read; a peer's sessions are kept as they are
  const answered = (x: { sessionId: string; cwd?: string | null }) =>
    Boolean(bot?.machine) || ![x.cwd ?? cwd, ...(root ? [root] : [])].some((d) => neverAnswered(claudeFile(d, x.sessionId)));
  // --resume: carry on the bot's newest conversation without opening anything; never one a herdr pane is writing
  let sessionId = typeof flags.session === "string" ? flags.session : undefined;
  let how = sessionId ? "resume (--session)" : "new session";
  if (flags.resume && !sessionId) {
    const all = await purr.sessions.list({ limit: 500 });
    sessionId = (await mine(all)).filter(answered).sort((a, b) => b.lastModified - a.lastModified)[0]?.sessionId;
    if (!sessionId) die(`no session yet in ${cwd}: drop --resume to start one`);
    how = "resume newest (--resume)";
  }
  // talk/chat continue the session used last time in this folder (one conversation, warm in the pool), unless --new
  if (flags.live && !sessionId && !flags.new && !flags.fresh) {
    const last = cfg().talk?.[`${base0(bot)}|${cwd}`];
    // its transcript: under this folder, or under the repo's root where a subfolder's session runs (#68)
    const file = last && [claudeFile(cwd, last), ...(root ? [claudeFile(root, last)] : [])].find((f) => existsSync(f));
    const inPane = last ? (await open()).find((a) => a.sessionId === last) : undefined;
    if (last && inPane) note(`· last talk session ${last.slice(0, 8)} is open in herdr ${inPane.hsession ?? "default"} ${inPane.pane} now: starting a new one\n`);
    else if (last && (bot?.machine || file)) (sessionId = last), (how = "continue talk session"), note(`· continuing session ${last} (--new for a fresh one)\n`);
    // nothing remembered: resolve the folder's newest session and resume it (not one a herdr pane is writing)
    if (!sessionId && !bot?.machine) {
      const live = new Set((await open()).map((a) => a.sessionId));
      const all = await purr.sessions.list({ limit: 500 });
      const newest = (await mine(all)).filter((x) => !live.has(x.sessionId) && answered(x)).sort((a, b) => b.lastModified - a.lastModified)[0];
      if (newest) {
        sessionId = newest.sessionId;
        how = "resume newest session in folder";
        note(`· resuming the newest session in this folder: ${newest.sessionId} (${new Date(newest.lastModified).toISOString().slice(0, 16).replace("T", " ")} UTC; --new for a fresh one)\n`);
      }
    }
  }
  if (sessionId) {
    const live = (await open()).find((a) => a.sessionId === sessionId);
    if (live) die(`session ${sessionId} is open in herdr ${live.hsession ?? "default"} ${live.pane}: two writers would split it. Use: purrbot talk ${t.ref} "..." --session ${sessionId} (types into that pane), or ask without --resume`);
  }
  return { sessionId, how };
}

// one ad-hoc turn. print: "text" streams the reply to stdout and the facts to stderr (normal mode), "events" prints
// every server event as one JSON line (--ndjson), "none" prints nothing (--json, chat prints its own). Returns the
// final record either way: what --json prints.
type TurnResult = {
  ok: boolean; mode: "adhoc"; error?: string;
  target: { ref: string; kind: string; name: string; cwd: string; machine: string };
  how: string; session: string; engine: string; model: string | null; auth: string | null; on: string;
  reply: string; subtype?: string; turns?: number; ms?: number; denied?: string[];
  // from the turn's transcript, when it is on this machine (apiTrail): API calls retried inside the turn, and the last
  // one's error ("429 1302"). A turn that gave up is ok false with subtype "error_api" and error set (exit 3)
  retries?: number; lastError?: string | null;
  // provider / keyRef: the provider a `--auth provider:<id>` turn ran as, and the NAME of the pass entry its key came
  // from (null for server, folder and token credentials); never a key value
  ran?: { engine?: string; dest?: string | null; model?: string | null; creds?: string[]; provider?: string | null; keyRef?: string | null } | null;
  file: string; where: { checked: Where; reported: Record<string, string> | null } | null;
  streamed?: boolean;
  // what happened under the hood, in order: thinking, each tool call with its input, result and time
  steps: Step[];
  costUsd?: number;
};
type Step = { t: number; kind: "recall" | "thinking" | "tool"; name?: string; input?: unknown; ok?: boolean; result?: string; ms?: number; text?: string; hits?: number };

// --trace: under the hood, printed as it happens (time since send, thinking, tool -> input, <- result)
// --debug: --trace plus the server's own log for this turn (/api/debug: SDK messages, the proof, claude --debug lines)
// colour only on a terminal without NO_COLOR / --no-color (P, bin/cli/format.ts)
const dimC = P.dim, italC = P.italic, redC = P.red, cyanC = P.cyan;
const oneLine = (v: unknown, n = 160) => {
  const x = (typeof v === "string" ? v : JSON.stringify(v)) ?? "";
  return x.replace(/\s+/g, " ").slice(0, n) + (x.length > n ? "…" : "");
};
function toolInput(input: Record<string, unknown> | undefined, n = 200): string {
  if (!input) return "";
  const pick = input.command ?? input.file_path ?? input.pattern ?? input.url ?? input.query ?? input.prompt ?? input.description;
  return oneLine(pick ?? input, n);
}
// the default (not --trace) line for a tool call: its name and a short hint of what it does (issue #74)
const toolLine = (name: string, input: Record<string, unknown> | undefined) => {
  const hint = toolInput(input, 80);
  return hint && hint !== "{}" ? `· ${name}  ${hint}` : `· ${name}`;
};
// one readable line per server log entry (the whole entry with --debug raw)
function debugLine(kind: string, d: Record<string, any>): string {
  if (kind === "claude.debug") return "\n    " + String(d).trim().split("\n").slice(-6).join("\n    ");
  if (!d || typeof d !== "object") return oneLine(d, 300);
  if (kind === "sdk.system.hook_started") return `${d.hook_name}`;
  if (kind === "sdk.system.hook_response") return `${d.hook_name} -> ${d.outcome ?? d.exit_code ?? ""}`;
  if (kind === "sdk.system.init") return `tools ${d.tools?.length ?? 0} · mcp ${(d.mcp_servers ?? []).map((m: any) => `${m.name}:${m.status}`).join(" ") || "none"} · permission ${d.permissionMode} · key ${d.apiKeySource}`;
  if (kind === "sdk.system.status") return d.status ?? "";
  if (kind === "sdk.rate_limit_event") return `${d.rate_limit_info?.status} (${d.rate_limit_info?.rateLimitType}${d.rate_limit_info?.utilization != null ? ` ${Math.round(d.rate_limit_info.utilization * 100)}%` : ""})`;
  if (kind === "turn.proof") return oneLine(d.process ?? d, 300);
  if (kind.startsWith("sdk.result")) {
    const u = d.usage ?? {};
    return `${d.stop_reason ?? ""} · api ${d.duration_api_ms} ms · tokens in ${u.input_tokens ?? 0} + cache read ${u.cache_read_input_tokens ?? 0} + cache write ${u.cache_creation_input_tokens ?? 0} · out ${u.output_tokens ?? 0} · $${Number(d.total_cost_usd ?? 0).toFixed(4)}`;
  }
  return oneLine(d, 220);
}
async function debugTail(session: string, base: string, write: (s: string) => void, signal: AbortSignal, prefix: () => string = () => "") {
  // the log is extra: a server that does not answer is said once, never fatal (the quiet client, no cliFail)
  try {
    for await (const e of (base === BASE ? quiet : quiet.with({ url: base })).debug(session, { signal })) {
      if (e.session !== session) continue; // server-wide lines (other requests) are noise here
      if (e.kind === "sdk.stream_event") continue; // the same deltas --trace already shows
      // assistant/user messages are what --trace prints already; --debug raw keeps every line whole
      if (flags.debug !== "raw" && (e.kind === "sdk.assistant" || e.kind === "sdk.user")) continue;
      const d = flags.debug === "raw" ? oneLine(e.data, 2000) : debugLine(e.kind, e.data as Record<string, any>);
      write(dimC(`${prefix()}  [server ${new Date(e.t).toISOString().slice(11, 23)}] ${e.kind.replace(/^sdk\./, "")} ${d}\n`));
    }
  } catch (e) {
    if (e instanceof PurrError && e.stage === "request" && e.kind !== "http") write(dimC("  [debug] server log not reachable\n"));
  }
}

// What the API did inside the turn that just ended, read from its transcript (read only, the last 64 MB). Claude Code
// retries a failing request in the same turn and notes each retry (system api_error). When the retries are used up it
// does not fail the turn: it writes its own error line as an assistant message (isApiErrorMessage: true) and ends
// with result subtype "success", so ask printed success and exited 0 for a turn that did no work (#49). The
// transcript shows it, as it does to the purr skill. A turn's lines are the ones after its prompt.
type ApiTrail = { dead: boolean; retries: number; lastError: string | null };
// "10 retries (last 429 1302)"
const retriesLine = (n: number, lastError: string | null) => `${n} ${n === 1 ? "retry" : "retries"}${lastError ? ` (last ${lastError})` : ""}`;
// a transcript line that may be one of the three the trail reads
const MESSAGE_LINE = /"type":\s*"(?:user|assistant)"|"subtype":\s*"api_error"/;
// "429 1302": the HTTP status and the provider's code of one failed request, from Claude Code's note on it or from
// its error line ("API Error: Request rejected (429) · [1302][Rate limit reached for requests]…")
function apiErrorLabel(status: unknown, text: unknown): string | null {
  const m = String(text ?? "");
  let code: string | undefined;
  try {
    const e = JSON.parse(m.slice(m.indexOf("{"))) as { code?: unknown; error?: { code?: unknown } };
    code = String(e.error?.code ?? e.code ?? "") || undefined;
  } catch {
    code = /\[(\d{3,6})\]/.exec(m)?.[1];
  }
  return [String(status ?? ""), code ?? ""].filter(Boolean).join(" ") || null;
}
// the transcript where Claude Code wrote a turn: its folder is named after the real path, the cwd the init event
// reports (the folder asked for may be a symlink, /tmp on macOS, which gives another name)
const transcriptFile = (ranIn: string, session: string) => join(homedir(), ".claude", "projects", ranIn.replace(/[^a-zA-Z0-9]/g, "-"), `${session}.jsonl`);
function apiTrail(file: string): ApiTrail | null {
  let size: number;
  try {
    size = statSync(file).size;
  } catch {
    return null; // no transcript on this machine (a turn on a peer, another engine)
  }
  const from = Math.max(0, size - 64 * 1024 * 1024);
  const buf = Buffer.alloc(size - from);
  try {
    const fd = openSync(file, "r");
    try {
      readSync(fd, buf, 0, buf.length, from);
    } finally {
      closeSync(fd);
    }
  } catch {
    return null;
  }
  const lines = buf.toString("utf8").split("\n");
  if (from > 0) lines.shift(); // the window cut this line
  const t: ApiTrail = { dead: false, retries: 0, lastError: null };
  let last: { isApiErrorMessage?: boolean; apiErrorStatus?: number; message?: { content?: { type?: string; text?: string }[] } } | null = null;
  for (let i = lines.length - 1; i >= 0; i--) {
    const l = lines[i];
    if (!MESSAGE_LINE.test(l)) continue; // most lines are no message (requests, attachments): skipped unparsed
    let o: any;
    try {
      o = JSON.parse(l);
    } catch {
      continue;
    }
    const c = o.message?.content;
    if (o.type === "user") {
      if (Array.isArray(c) && c.some((b: any) => b.type === "tool_result")) continue;
      break; // the prompt that started this turn: what is before it belongs to earlier turns
    }
    if (o.type === "system" && o.subtype === "api_error") {
      t.retries++;
      t.lastError ??= apiErrorLabel(o.error?.status, o.error?.message);
    } else if (o.type === "assistant" && !last) last = o;
  }
  t.dead = last?.isApiErrorMessage === true;
  if (t.dead) t.lastError ??= apiErrorLabel(last?.apiErrorStatus, last?.message?.content?.find((b) => b.type === "text")?.text);
  return t;
}

/** wait while a chat turn holds the session (up to --minutes, default 10); return at once for any other writer */
async function untilFree(session: string): Promise<void> {
  const limit = Date.now() + Number(flags.minutes ?? 10) * 60_000;
  let told = false;
  while (Date.now() < limit) {
    // the quiet client: a server without this route (older, a stand-in) means "no chat turn to wait for", never exit 1
    const w = await quiet.sessions.writer(session).catch(() => null);
    if (w?.writer?.by !== "chat") return;
    if (!told) {
      told = true;
      note(`· ${session.slice(0, 8)} is answering another turn: waiting for it to end, then sending (up to ${flags.minutes ?? 10} min; --no-wait to refuse)\n`);
      // the turn that runs this is that turn: it never ends while this waits in front of it
      if (process.env.PURRBOT_SESSION === session) note("· that turn is yours: run this in the background (... &) and end your turn, or it waits until the time is up\n");
    }
    await Bun.sleep(2_000);
  }
}

async function turn(t: Target, text: string, pick: Pick, print: "text" | "events" | "none" | "chat", signal?: AbortSignal, onEvent?: (e: Record<string, any>) => void): Promise<TurnResult> {
  const { cwd, bot, ws } = t;
  // credentials: --zai = the Z.ai provider; --auth server|folder|token:<n>|provider:<id>; else the bot's own token
  const auth = flags.zai ? "provider:zai" : typeof flags.auth === "string" ? flags.auth : bot?.token ? `token:${bot.token}` : undefined;
  const body = {
    prompt: text + (t.askWhere ? WHERE_ASK : ""),
    cwd,
    sessionId: pick.sessionId,
    model: flags.model === true ? undefined : ((flags.model as string | undefined) ?? (flags.zai ? undefined : bot?.model)),
    auth,
    // engine: claude -p unless asked (cli | pool | oneshot | omp, or an engine plugin: thclaws ...)
    // talk/chat: the pool engine keeps the process warm between turns of one session (2-3 s a turn instead of 7-12 s)
    // direct (no server) and purrbot-lite: the direct engine (--engine codex | thclaws, else Claude's claude -p --resume)
    engine: local ? localEngineName() : typeof flags.engine === "string" ? flags.engine : flags.live ? "pool" : "cli",
    // only when asked for: otherwise the folder's own choice in purrbot (Skip all / Accept edits / Ask me) applies
    ...(t.permissionMode ? { permissionMode: t.permissionMode } : flags.skip ? { permissionMode: "bypassPermissions" } : flags.edits ? { permissionMode: "acceptEdits" } : flags.ask ? { permissionMode: "default" } : {}),
    ...(bot && ws ? { workspace: ws.id, bot: bot.id } : {}),
    // who is typing (server/sessions/origin.ts): the CLI is an agent's tool (ask, talk, task...); the Discord bridge
    // below passes a person's message as human
    origin: t.origin ?? "agent",
    via: t.via ?? "cli",
  };
  // a member that lives on another machine is asked on that machine, through its purrbot (never a copy of its
  // folder here: hermes-oracle has a checkout on m5 too, and the first ask ran there, 2026-11-29)
  let base = BASE;
  if (bot?.machine && t.remote) {
    const pe = await purr.peer(bot.machine);
    const url = pe.local ? null : pe.url;
    if (!url) die(`${bot.name} lives on ${bot.machine}, and no purrbot peer is set for it (PURRBOT_PEERS)`);
    base = url;
    delete (body as { workspace?: string }).workspace;
    delete (body as { bot?: string }).bot;
    note(`· on ${bot.machine} (its purrbot ${base})\n`);
  }
  const r: TurnResult = {
    ok: false, mode: "adhoc",
    target: { ref: t.ref, kind: t.kind, name: t.name, cwd, machine: bot?.machine ?? whereOf(cwd).machine },
    how: pick.how, session: pick.sessionId ?? "", engine: body.engine, model: body.model ?? null, auth: auth ?? null,
    on: local === "direct" ? "this machine (direct, no server)" : base === BASE && !REMOTE ? "this machine" : new URL(base).host, reply: "", file: "", where: null, steps: [],
  };
  if (local && auth) note(`· --auth/--zai/a bot token are not used by ${local === "direct" ? "a direct turn" : "purrbot-lite"}: the folder's .envrc, else ${local === "direct" ? "this shell's" : "purrbot-lite's"} env, signs it in\n`);
  if (print === "text" || print === "events") note(`· plan: ${pick.sessionId ? `${pick.how} ${pick.sessionId}` : "new session"} · engine ${body.engine} · model ${body.model ?? "default"} · auth ${local ? `the folder's .envrc, else ${local === "lite" ? "purrbot-lite's env" : "this shell"}` : (auth ?? "server default")} · on ${r.on}\n`);
  if (flags.dry) {
    note("· dry run: nothing sent\n");
    return { ...r, ok: true };
  }
  let streamed = "";
  let whole = "";
  const t0 = Date.now();
  const trace = Boolean(flags.trace || flags.debug) && (print === "text" || print === "chat");
  // chat prints everything on stdout (one ordered screen); ask keeps stdout for the reply alone
  const tw = (x: string) => void (print === "chat" ? process.stdout.write(x) : process.stderr.write(x));
  const at = () => dimC(`[+${((Date.now() - t0) / 1000).toFixed(1)}s]`);
  const nl = () => (streamed && !streamed.endsWith("\n") ? ((streamed += "\n"), "\n") : "");
  const tools = new Map<string, Step>();
  let thinkingStep: Step | null = null;
  let ranIn: string | undefined; // the cwd of the init message: the real path of the folder Claude Code ran in
  const dbg = new AbortController();
  signal?.addEventListener("abort", () => dbg.abort());
  // direct: the turn runs here (server/lite/turn.ts), the same TurnEvent lines a server streams
  const events =
    local === "direct"
      ? directTurn({ folder: cwd, session: pick.sessionId, prompt: body.prompt, model: body.model, permissionMode: (body as { permissionMode?: string }).permissionMode, engine: localEngine?.id, origin: body.origin, via: "direct" }, signal)
      : quietStop(purrAt(base).turn(body as TurnRequest, { signal }));
  for await (const e of events as AsyncIterable<Record<string, any>>) {
    if (e.type === "init" && typeof e.cwd === "string") ranIn = e.cwd;
    if (print === "events") console.log(JSON.stringify(e));
    onEvent?.(e);
    if (trace) {
      if (e.type === "init") {
        tw(`${at()} ${cyanC("init")} ${dimC(`session ${e.sessionId} · ${e.model ?? "?"} · claude code ${e.claudeCode ?? "?"} · ${e.cwd ?? cwd}`)}\n`);
        if (flags.debug && !local) void debugTail(e.sessionId, base, tw, dbg.signal, nl);
      } else if (e.type === "recall") tw(`${at()} ${cyanC("recall")} ${dimC(`${e.hits.length} notes in ${e.ms} ms: ${e.hits.map((h: { where: string }) => h.where).slice(0, 4).join(", ")}`)}\n`);
      else if (e.type === "phase" && e.phase === "thinking") tw(`${nl()}${at()} ${cyanC("thinking")}\n`);
      else if (e.type === "thinking_delta" && e.text) tw(italC(e.text));
      else if (e.type === "phase" && e.phase === "writing" && !streamed) tw(`${at()} ${cyanC("writing")}\n`);
    }
    if (e.type === "thinking_delta" && e.text) {
      if (!thinkingStep) r.steps.push((thinkingStep = { t: Date.now() - t0, kind: "thinking", text: "" }));
      thinkingStep.text += e.text;
    }
    if (e.type === "phase" && e.phase !== "thinking") thinkingStep = null;
    if (e.type === "recall") r.steps.push({ t: Date.now() - t0, kind: "recall", hits: e.hits.length });
    if (e.type === "assistant" || e.type === "user") {
      for (const b of e.blocks) {
        if (b.type === "tool_use") {
          const st: Step = { t: Date.now() - t0, kind: "tool", name: b.name, input: b.input };
          tools.set(b.id, st);
          r.steps.push(st);
          if (trace) tw(`${nl()}${at()} ${cyanC("-> " + b.name)} ${dimC(toolInput(b.input))}\n`);
        } else if (b.type === "tool_result") {
          const st = tools.get(b.toolUseId);
          if (st) Object.assign(st, { ok: !b.isError, result: String(b.text ?? "").slice(0, 2000), ms: Date.now() - t0 - st.t });
          if (trace) {
            const lines = String(b.text ?? "").trim().split("\n");
            const head = lines.slice(0, flags.debug ? 12 : 3).map((l) => "     " + l.slice(0, 160)).join("\n");
            tw(`${at()} ${b.isError ? redC("<- " + (st?.name ?? "tool") + " error") : cyanC("<- " + (st?.name ?? "tool"))} ${dimC(`${st ? `${((st.ms ?? 0) / 1000).toFixed(1)} s · ` : ""}${lines.length} lines`)}\n${dimC(head)}\n`);
          }
        } else if (b.type === "thinking" && trace && !b.text) tw(dimC("     (thinking text not shown by this model)\n"));
      }
    }
    if (e.type === "init") {
      r.session = e.sessionId;
      if (typeof e.cwd === "string" && e.cwd) ranIn = e.cwd;
      if (print === "text" && !trace) note(`· session ${e.sessionId} · ${e.model ?? ""}\n`);
    } else if (e.type === "recall") {
      if (print === "text") note(`· remembered ${e.hits.length} notes\n`);
    } else if (e.type === "approval" && (print === "text" || print === "chat")) {
      // a tool waits for a person: say so, or the turn looks frozen (issue #78)
      note(`· waiting for approval (${e.tool ?? "tool"}): Allow or Deny in purrbot, or ask again with --skip\n`);
    } else if (e.type === "approval_done" && (print === "text" || print === "chat")) {
      note(`· ${e.allow ? "allowed" : "denied"}\n`);
    } else if (e.type === "delta") {
      streamed += e.text;
      if (print === "text" || print === "chat") process.stdout.write(e.text);
    } else if (e.type === "assistant") {
      for (const b of e.blocks) {
        if (b.type === "tool_use" && print === "text" && !trace && flags.tools) note(`\n${toolLine(b.name, b.input)}\n`);
        if (b.type === "tool_use" && print === "chat" && !trace) process.stdout.write(`${streamed && !streamed.endsWith("\n") ? "\n" : ""}${P.dim(toolLine(b.name, b.input))}\n`), (streamed += "\n");
        // a message that never streamed (an API error such as a usage limit arrives whole): keep and print it
        if (b.type === "text" && b.text) {
          whole += (whole ? "\n\n" : "") + b.text;
          if (!streamed && print === "text") process.stdout.write(b.text);
        }
      }
    } else if (e.type === "result") {
      const id = e.sessionId ?? r.session;
      Object.assign(r, { ok: e.subtype === "success", session: id, subtype: e.subtype, turns: e.turns, ms: e.ms, denied: e.denied ?? [], costUsd: e.costUsd });
      if (trace) tw(`${nl()}${at()} ${cyanC("result")} ${dimC(`${e.subtype} · ${e.turns} turns · ${e.ms} ms${e.costUsd ? ` · $${Number(e.costUsd).toFixed(4)}` : ""}`)}\n`);
      // talk/chat remember their session per folder; the Discord bridge keeps its own per-chat memory and must not
      // overwrite talk's (a discord turn, --stateless included, replaced the session `purrbot talk` would continue)
      if (flags.live && id && cmd !== "discord") {
        const c = cfg();
        c.talk = { ...(c.talk ?? {}), [talkKey(bot, cwd)]: id };
        saveCfg(c);
      }
      // proof of what really ran: engine | endpoint | model | which provider and key, written by the server for this turn
      // (direct and purrbot-lite keep no proof log)
      const pr = local ? undefined : (await purrAt(base).proof({ limit: 50 }).catch(() => [] as ProofRow[])).find((x) => x.session === id);
      r.ran = pr ? { engine: pr.engine, dest: pr.dest, model: pr.model, creds: pr.creds, provider: pr.provider ?? null, keyRef: pr.keyRef ?? null } : null;
      // Claude Code files a session under the real path of the folder it ran in (/tmp/x is /private/tmp/x on macOS, so
      // -private-tmp-x), and its init message reports that path. Without one, the folder the server ran in stands in
      // (a new session asked for a subfolder starts at the repo root, session-home.ts), resolved on this machine only
      // another direct engine (codex, thclaws) keeps its transcript its own way: it says where
      r.file = local && localEngine && localEngine.id !== "claude" ? (localEngine.sessionFile(ranIn ?? cwd, id) ?? "") : turnFile({ initCwd: ranIn, cwd: pr?.cwd ?? cwd, here: base === BASE }, id);
    } else if (e.type === "error") {
      r.error = e.message;
      if (print === "text") die(e.message);
    }
  }
  dbg.abort();
  r.reply = (streamed || whole).trim();
  r.streamed = Boolean(streamed);
  // what the API did in this turn, from the transcript when it is on this machine: a turn that gave up is no success
  // (a Claude Code transcript only: another engine's error_api comes from its own output)
  const trail = r.subtype && r.session && !(local && localEngine && localEngine.id !== "claude") ? apiTrail(ranIn ? transcriptFile(ranIn, r.session) : r.file) : null;
  if (trail) {
    r.retries = trail.retries;
    r.lastError = trail.lastError;
    if (trail.dead) {
      r.ok = false;
      r.subtype = "error_api";
      r.error = `the model API ${trail.retries ? `gave up after ${trail.retries} ${trail.retries === 1 ? "retry" : "retries"}` : "did not answer"}${trail.lastError ? ` (${trail.lastError})` : ""}: the reply is Claude Code's error line, not an answer`;
    }
    // --trace: the retries were not visible while they happened (the server sends no retry events): the count comes now
    if (trace && trail.dead) tw(`${at()} ${redC(`gave up${trail.retries ? ` · ${retriesLine(trail.retries, trail.lastError)}` : trail.lastError ? ` · ${trail.lastError}` : ""}`)}\n`);
    else if (trace && trail.retries) tw(`${at()} ${dimC(retriesLine(trail.retries, trail.lastError))}\n`);
  }
  const gaveUp = r.subtype === "error_api" ? `\n· ${PE.red(`${r.error} · exit 3`)}` : "";
  if (print === "events" && gaveUp) note(`${gaveUp}\n`);
  // the facts this CLI can check itself, next to what the AI reported (a peer's folder is on its own machine)
  if (t.askWhere) {
    const checked = base === BASE ? whereOf(cwd) : { machine: bot?.machine ?? "?", folder: cwd, worktree: "?", branch: "?" };
    r.where = { checked, reported: parseWhere(r.reply) };
  }
  // a failed turn in a session with no answer at all, and a usage limit on the server's login (#155)
  const empty = Boolean(trail?.dead && r.file && neverAnswered(ranIn && r.session ? transcriptFile(ranIn, r.session) : r.file));
  const limited = Boolean(trail?.dead && /^429\b/.test(trail.lastError ?? "") && !flags.auth && !flags.zai && !bot?.token && !local);
  if (print === "text" && r.subtype) {
    const w = r.where?.checked;
    if (w) note(`\n· where (checked): machine=${w.machine} folder=${w.folder} worktree=${w.worktree} branch=${w.branch} session=${r.session}`);
    note(
      `\n· ${r.subtype} · ${r.turns} turns · ${Math.round((r.ms ?? 0) / 1000)} s${r.denied?.length ? ` · denied: ${r.denied.join(", ")}` : ""}` +
        (trail?.retries ? ` · ${retriesLine(trail.retries, trail.lastError)}` : "") +
        gaveUp +
        // ran: cli | api.anthropic.com (Claude, default) | claude-opus-5-5 | ANTHROPIC_AUTH_TOKEN, and "provider zai2"
        // after the model when the turn ran as a provider
        (r.ran ? `\n· ran: ${[r.ran.engine, r.ran.dest, r.ran.model, r.ran.provider ? `provider ${r.ran.provider}` : "", r.ran.creds?.join("+")].filter(Boolean).join(" | ")}` : "") +
        `\n· session ${r.session}\n· file ${r.file.replace(homedir(), "~")}\n` +
        // a session that never got an answer is skipped when an ask picks the newest one (#155): no continue line for it
        (empty
          ? `· ${PE.red("this session never got an answer: a plain ask will not resume it")}\n`
          : `· continue: purrbot ask ${t.ref} "..." --session ${r.session}${flags.zai ? " --zai" : ""}${local && localEngine && localEngine.id !== "claude" ? ` --engine ${localEngine.id}` : ""}\n`) +
        // the server's own Claude login is at its limit, while the folder's login may not be (#155)
        (limited ? `· the server's login hit a usage limit: try again on the folder's own login with --auth folder\n` : ""),
    );
  }
  return r;
}

// Which way ask/talk runs: --direct, else a look at the server (GET /api/info, 3 s). purrbot-lite says lite: true. No
// server answering here falls back to direct with one line on stderr, unless --no-direct (then the old hard failure)
// or the server is another machine's (its folders are there, not here).
async function localMode(): Promise<LocalMode> {
  if (flags.direct) return "direct";
  try {
    const info = (await quiet.info({ timeout: 3000 })) as { lite?: boolean };
    return info?.lite === true ? "lite" : null;
  } catch (e) {
    if (!(e instanceof PurrError) || e.kind === "http") return null; // a server that answered: it decides the rest
    // only a server that is not there: one that is slow (timeout) may be running a turn on that very session
    if (e.kind !== "unreachable" || flags["no-direct"] || REMOTE) cliFail(e);
    process.stderr.write(PE.dim(`purrbot: no purrbot server answers at ${BASE}: running direct (claude -p --resume in the folder, here) · --no-direct to fail instead\n`));
    return "direct";
  }
}

// outside commands, git-style (bin/cli/outside.ts): `purrbot oc ls` runs `purrbot-oc ls` from PATH, every word after
// the command passed as typed; purrbot's own commands (and help, version) always win
const isOwn = (name: string) => Boolean(findCommand(name)) || name === "help" || name === "version";
const outside = outsideCommand(typed, isOwn);
if (outside) {
  const argv = process.argv.slice(2);
  const child = Bun.spawn([outside, ...argv.slice(argv.indexOf(typed!) + 1)], { stdio: ["inherit", "inherit", "inherit"] });
  process.exit(await child.exited);
}

// version, help, and what the parser found wrong: answered before anything talks to the server
const helpCtx = () => ({
  version: VERSION,
  url: BASE,
  urlFromEnv: Boolean(process.env.PURRBOT_URL),
  workspace: wsId(),
  width: process.stdout.isTTY ? Math.max(60, process.stdout.columns ?? 100) : 100,
  outside: outsideCommands(process.env.PATH, isOwn),
});
if (flags.version || typed === "version") {
  out({ version: VERSION, bun: Bun.version }, () => console.log(`${PROG} ${VERSION} ${P.dim(`(bun ${Bun.version})`)}`));
  process.exit(0);
}
if (flags.help || typed === "help" || typed === undefined) {
  // purrbot · purrbot help · --help · -h: the overview; help <cmd> · <cmd> --help: that command
  const topic = typed === "help" ? pos[1] : typed;
  const c = findCommand(topic);
  if (topic && !c) {
    // help for an outside command is its own: purrbot help oc = purrbot-oc --help
    const o = outsideCommand(topic, isOwn);
    if (o) process.exit(await Bun.spawn([o, "--help"], { stdio: ["inherit", "inherit", "inherit"] }).exited);
    const near = closest(topic, commandNames());
    usage(`no command "${topic}"${near ? ` (did you mean ${near}?)` : ""}`, null);
  }
  if (asJson) console.log(JSON.stringify(c ? commandJson(c) : helpJson(helpCtx()), null, 2));
  else console.log(c ? renderCommand(c, P, helpCtx()) : renderOverview(P, helpCtx()));
  process.exit(0);
}
if (!findCommand(typed)) {
  const near = closest(typed, commandNames());
  usage(`unknown command "${typed}"${near ? ` (did you mean ${near}?)` : ""}`, null);
}
if (parsed.errors.length) usage(parsed.errors[0]);

// maw's verbs, so muscle memory works here too (Nat 2026-11-29): hey / wake / stop / serve map onto purrbot's own.
//   hey <bot> "<msg>"       = send <bot> "<msg>" --to main --no-reply   (fire and forget, like maw hey)
//   wake <bot> [--prompt t] = ask <bot> "<t>"   (a turn on the bot's main; default: read your soul and say you are up)
//   stop <bot|session>      = stop that session, or every running turn of that bot
//   serve                   = status (purrbot IS the server: bun server.ts)
const MAW_WAKE = "Wake up: read your soul (ψ/memory/resonance) and say in one line what you are ready to do.";
if (pos[0] === "hey") (pos[0] = "send"), (flags["no-reply"] ??= true);
else if (pos[0] === "talk") (pos[0] = "ask"), (flags.live ??= true);
else if (pos[0] === "wake" && pos[1] && !/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(pos[1])) (pos[0] = "ask"), pos.splice(2, pos.length - 2, typeof flags.prompt === "string" ? flags.prompt : pos.slice(2).join(" ") || MAW_WAKE);
else if (pos[0] === "list") pos[0] = "who";
else if (pos[0] === "serve") (pos[0] = "status"), process.stderr.write("purrbot is the server (bun server.ts); this is its status. maw's own: maw herdr serve\n");
const cmd = pos[0] ?? "help";

if (cmd === "doctor") {
  // read-only checks of everything the CLI leans on (bin/cli/doctor.ts); exit 1 when one fails, warnings do not
  const facts = await gatherFacts({ url: BASE, urlFromEnv: Boolean(process.env.PURRBOT_URL), cliVersion: VERSION, cliPath: import.meta.path, cliConfigPath: CFG, workspace: wsId(), servedBase });
  const checks = evaluate(facts);
  const bad = checks.some((c) => c.status === "fail");
  out({ ok: !bad, server: BASE, version: VERSION, checks }, () => console.log(renderDoctor(checks, P, BASE)));
  process.exit(bad ? 1 : 0);
} else if (cmd === "pair") {
  // the phone link: this server's tailnet HTTPS address (tailscale serve) + the pairing token, as text and a QR code
  const r = await purr.pair({ renew: Boolean(flags.new) });
  const sh = (c: string[]) => Bun.spawnSync(c, { stdout: "pipe", stderr: "ignore" }).stdout.toString();
  const base = servedBase(r.port) ?? "";
  if (!base) {
    const host = (() => { try { return (JSON.parse(sh(["tailscale", "status", "--json"])) as { Self: { DNSName: string } }).Self.DNSName.replace(/\.$/, ""); } catch { return "<this-machine>.ts.net"; } })();
    console.log(`Not on the tailnet yet. Serve it once (tailnet only, HTTPS):\n  tailscale serve --bg --https=${r.port + 1} http://127.0.0.1:${r.port}\nthen run purrbot pair again. (Phone address will be https://${host}:${r.port + 1})`);
  } else {
    const link = `${base}/?pair=${r.token}`;
    if (flags.new) console.log("New pairing token: every device paired before must pair again.\n");
    console.log(`Open on the phone (or scan):\n  ${link}\n`);
    console.log(Bun.which("qrencode") ? sh(["qrencode", "-t", "ansiutf8", "-m", "1", link]) : pairQrText(link));
    console.log(`Or show the code on this computer's screen: purrbot's page, Pair a phone (http://127.0.0.1:${r.port}/#/pair)\n`);
    console.log("Keep this link private: it is the key to purrbot. purrbot pair --new makes a new one.");
  }
} else if (cmd === "users") {
  // people and roles (server/http/users.ts, roles.ts): admins only, through the API like everything here
  const sub = pos[1] ?? "list";
  const role = flags.role === undefined ? undefined : String(flags.role);
  if (role !== undefined && role !== "user" && role !== "admin") usage("--role is user or admin");
  const find = async (login: string | undefined) => {
    if (!login) usage(`users ${sub} needs a login (purrbot users lists them)`);
    const u = (await purr.users.list()).find((x) => x.login === login!.toLowerCase() || x.id === login);
    if (!u) die(`no such person: ${login}`, "purrbot users lists them");
    return u!;
  };
  const showLink = (r: { link: string; user: { login: string; role: string } }) =>
    out(r, () => {
      console.log(`${r.user.login} (${r.user.role}): open this link once to set a password (7 days):\n  ${r.link}\n`);
      console.log(Bun.which("qrencode") ? Bun.spawnSync(["qrencode", "-t", "ansiutf8", "-m", "1", r.link], { stdout: "pipe" }).stdout.toString() : pairQrText(r.link));
      console.log("Send it to that person only: it is their key.");
    });
  if (sub === "list" || sub === "ls") {
    const [list, st] = await Promise.all([purr.users.list(), purr.users.settings()]);
    out({ users: list, settings: st }, () => {
      if (!list.length) none("nobody yet", "purrbot users invite <name>");
      else
        printTable(
          list.map((u) => [u.login, u.name, u.role, u.status === "pending" ? P.yellow("pending") : u.status === "blocked" ? P.red("blocked") : P.green("approved"), u.via, u.hasPassword ? "password" : u.inviteOpen ? "invite open" : "-", `${u.tokens.length} tokens, ${u.passkeys.length} passkeys`]),
          { head: ["login", "name", "role", "status", "via", "sign-in", ""], flex: 1 },
        );
      console.log(`\nusers' turns run in: ${st.userPermission} · sandbox: ${st.sandbox ? "on" : P.yellow("OFF (users' turns always ask; admins answer commands)")}`);
    });
  } else if (sub === "invite" || sub === "reset") {
    const login = pos[2];
    if (!login) usage(`users ${sub} needs a name`);
    if (sub === "reset") await find(login);
    showLink(await purr.users.invite({ login: login!, ...(flags.display ? { name: String(flags.display) } : {}), ...(role ? { role: role as "user" | "admin" } : {}) }));
  } else if (sub === "approve" || sub === "block" || sub === "unblock") {
    const u = await find(pos[2]);
    const r = await purr.users.update(u.id, { status: sub === "block" ? "blocked" : "approved", ...(role ? { role: role as "user" | "admin" } : {}) });
    out(r, () => console.log(`${r.login}: ${r.status}, ${r.role}`));
  } else if (sub === "role") {
    const u = await find(pos[2]);
    const to = pos[3] ?? role;
    if (to !== "user" && to !== "admin") usage("users role <login> <user|admin>");
    const r = await purr.users.update(u.id, { role: to as "user" | "admin" });
    out(r, () => console.log(`${r.login}: ${r.role}`));
  } else if (sub === "remove") {
    const u = await find(pos[2]);
    out(await purr.users.remove(u.id), () => console.log(`${u.login} removed (their chats stay, the admins' only)`));
  } else if (sub === "permission") {
    const m = pos[2];
    if (m && !["default", "acceptEdits"].includes(m)) usage("users permission [default|acceptEdits] (users never skip asks)");
    const r = m ? await purr.users.setPermission(m as "default" | "acceptEdits") : await purr.users.settings();
    out(r, () => console.log(`users' turns run in: ${r.userPermission} · sandbox: ${r.sandbox ? "on" : "OFF (users' turns always ask; admins answer commands)"}`));
  } else if (sub === "token") {
    const r = await purr.tokens.create(pos[2] ?? "cli");
    out(r, () => console.log(`${r.token}\n\nShown once. Use it as PURRBOT_TOKEN=... (CLI, SDK) or for MCP:\n  claude mcp add --transport http purrbot <purrbot address>/mcp --header "Authorization: Bearer ${r.token}"`));
  } else usage(`users: no such subcommand ${sub} (list, invite, approve, role, block, unblock, remove, reset, permission, token)`);
} else if (cmd === "signin") {
  // the sign-in mode and the sign-in plugins (server/http/signin.ts, server/routes/signin.ts): admins only
  type Signin = Awaited<ReturnType<typeof purr.signin.get>>;
  const sub = pos[1] ?? "show";
  const show = (r: Signin) =>
    out(r, () => {
      const word = { owner: "owner only", nopassword: "no password", everything: "everything" }[r.mode];
      console.log(`sign-in: ${P.cyan(word)}${r.from === "env" ? P.dim(" (PURRBOT_SIGNIN, fixed where purrbot starts)") : r.from === "default" ? P.dim(" (the default)") : ""}`);
      const WAY: Record<string, string> = { password: "name and password", invite: "invite links", passkey: "passkeys", signin: "sign-in plugins (Google)", tailnet: "tailnet logins", token: "API tokens" };
      console.log(`open: this computer, a paired device, the tailnet owner${r.ways.length ? `, ${r.ways.map((w) => WAY[w] ?? w).join(", ")}` : ""}`);
      console.log(`admins by e-mail: ${r.admins.length ? r.admins.join(", ") : P.dim("none (everyone who signs in with Google waits for approval)")}`);
      for (const p of r.plugins) {
        if (p.kind === "proxy") {
          console.log(`\n${p.name} (${p.id}): ${p.on ? P.green("on") : P.dim("off")}`);
          console.log(p.on ? "  a tailnet login comes in by itself (a new one waits for approval): no button, nothing to register" : P.dim("  a tailnet login gets the sign-in page: purrbot plugins on " + p.id));
          continue;
        }
        console.log(`\n${p.name} (${p.id}): ${p.ready ? P.green("ready") : p.on ? P.yellow("on, not set up") : P.dim("off")}`);
        console.log(`  redirect URIs to register at the provider:\n${p.waysBack.map((w) => `    ${w}`).join("\n")}`);
      }
      if (!r.plugins.length) console.log(P.dim("\nno sign-in plugins (purrbot plugins lists the library)"));
    });
  if (sub === "show" || sub === "ls") show(await purr.signin.get());
  else if (sub === "mode") {
    const m = pos[2];
    if (m !== "owner" && m !== "nopassword" && m !== "everything") usage("signin mode <owner|nopassword|everything>");
    show(await purr.signin.set({ mode: m as "owner" | "nopassword" | "everything" }));
  } else if (sub === "admins") {
    const op = pos[2];
    const emails = pos.slice(3).map((e) => e.trim().toLowerCase()).filter(Boolean);
    if ((op !== "add" && op !== "remove") || !emails.length) usage("signin admins add|remove <email>...");
    const cur = (await purr.signin.get()).admins;
    const next = op === "add" ? [...new Set([...cur, ...emails])] : cur.filter((e) => !emails.includes(e));
    show(await purr.signin.set({ admins: next }));
  } else usage(`signin: no such subcommand ${sub} (show, mode, admins)`);
} else if (cmd === "engines") {
  // the engines a turn can run on (server/engines/registry.ts): built in, then engine plugins
  const r = await purr.engines.list();
  out(r, () =>
    printTable(
      r.map((e) => [e.id, e.label, e.kind === "builtin" ? P.dim("built in") : e.ready ? P.green("ready") : e.on ? P.yellow(e.status ?? "starting") : P.dim("off"), e.note ?? ""]),
      { head: ["engine", "name", "state", ""], flex: 3 },
    ),
  );
} else if (cmd === "plugins") {
  // the plugin library (plugin-manager.ts): what is there, on and off, settings, buttons. Settings → Plugins is the same.
  type Plug = { id: string; name: string; on: boolean; settings: Record<string, string>; status: { state: string; summary?: string; url?: string; error?: string } };
  const sub = pos[1] ?? "ls";
  const list = async () => (await purr.plugins.list()) as { plugins: Plug[]; dirs: string[] };
  const stateOf = (p: Plug) => (p.on && p.status.state === "off" ? "starting" : p.status.state);
  const word = (p: Plug) => ({ on: P.green("on"), error: P.yellow("needs a look"), starting: P.cyan("starting") })[stateOf(p)] ?? P.dim("off");
  const said = (p: Plug) => p.status.url ?? (stateOf(p) === "error" ? p.status.error : p.status.summary) ?? "";
  const id = pos[2];
  if (sub === "ls") {
    const r = await list();
    out(r, () => (r.plugins.length ? printTable(r.plugins.map((p) => [p.id, word(p), said(p)]), { head: ["plugin", "state", ""], flex: 2 }) : none(`no plugins in ${r.dirs.join(" or ")}`)));
  } else if (sub === "on" || sub === "off") {
    if (!id) usage(`plugins ${sub} needs a plugin id (purrbot plugins lists them)`);
    let p = (await purr.plugins.update(id, { on: sub === "on" })) as Plug;
    // on: wait for it to come up (or fail), so the answer says how it went
    for (let i = 0; sub === "on" && i < 30 && stateOf(p) === "starting"; i++) {
      await Bun.sleep(500);
      p = (await list()).plugins.find((x) => x.id === id) ?? p;
    }
    out(p, () => console.log(`${p.name}: ${word(p)}${said(p) ? `  ${stateOf(p) === "error" ? P.yellow(said(p)) : said(p)}` : ""}`));
    if (stateOf(p) === "error") process.exit(1);
  } else if (sub === "set") {
    if (!id || pos.length < 4) usage("plugins set needs a plugin id and key=value pairs");
    const cur = (await list()).plugins.find((x) => x.id === id);
    if (!cur) die(`no plugin "${id}"`, "purrbot plugins lists them");
    const settings = { ...cur.settings };
    for (const kv of pos.slice(3)) {
      const i = kv.indexOf("=");
      if (i < 1) usage(`${kv}: write key=value (key= clears it)`);
      settings[kv.slice(0, i)] = kv.slice(i + 1);
    }
    const p = (await purr.plugins.update(id, { settings })) as Plug;
    out(p, () => {
      console.log(`${p.name}: saved${p.on ? ", restarting with the new settings" : " (off: purrbot plugins on " + id + ")"}`);
      printTable(Object.entries(p.settings).map(([k, v]) => [P.dim(k), v]), { indent: "  " });
    });
  } else if (sub === "run") {
    if (!id || !pos[3]) usage("plugins run needs a plugin id and an action (Settings → Plugins shows its buttons)");
    const r = await purr.plugins.run(id, pos[3]);
    out(r, () => console.log(r.ok ? r.message : P.yellow(r.message)));
    if (!r.ok) process.exit(1);
  } else usage(`plugins ${sub}: ls, on, off, set or run`);
} else if (cmd === "status") {
  type Info = { machine?: string; version?: string | null; claude?: string; claudeVersion?: string | null; configFile?: string; gateway?: string | null; terminals?: unknown[] };
  const info: Info = await purr.info();
  const herdr = await purr.herdr.agents();
  out({ server: BASE, workspace: wsId(), cliVersion: VERSION, info, herdrPanes: herdr.length }, () => {
    const version = !info.version
      ? P.yellow(`not reported: the server is older than this CLI (${VERSION}); restart it`)
      : info.version === VERSION
        ? info.version
        : P.yellow(`${info.version} (this CLI is ${VERSION}: purrbot doctor)`);
    const claude = !info.claude || info.claude === "bundled" ? "the SDK's bundled claude" : `${info.claudeVersion ?? "?"}  ${P.dim(info.claude.replace(homedir(), "~"))}`;
    const rows = [
      ["server", `${BASE}${info.machine ? `  ${P.dim(info.machine)}` : ""}`],
      ["version", version],
      ["claude", claude],
      ["data", info.configFile ? dirname(info.configFile).replace(homedir(), "~") : "-"],
      ["workspace", wsId()],
      ["gateway", info.gateway ?? "-"],
      ["terminals", String(info.terminals?.length ?? 0)],
      ["herdr", `${herdr.length} live Claude Code pane${herdr.length === 1 ? "" : "s"}`],
    ];
    printTable(rows.map(([k, v]) => [P.dim(k), v]));
  });
} else if (cmd === "ws") {
  const sub = pos[1] ?? "ls";
  if (sub === "ls") {
    const list = await purr.workspaces.list();
    const me = wsId();
    out(list, () => printTable(list.map((w) => [w.id === me ? P.green("*") : " ", w.id, "bots" in w ? String(w.bots) : "", w.name]), { head: ["", "id", "bots", "name"], align: ["left", "left", "right"] }));
  } else if (sub === "new") {
    if (!pos[2]) usage("ws new needs a name");
    const w = await purr.workspaces.create(pos.slice(2).join(" "));
    out(w, () => console.log(`made workspace ${w.id} (${w.name}) · use it: purrbot ws use ${w.id}`));
  } else if (sub === "use") {
    if (!pos[2]) usage("ws use needs a workspace id (purrbot ws lists them)");
    const id = pos[2];
    // a workspace the server does not have would make every later command fail: say so now (a server that does not
    // answer is no reason to refuse: the choice is only the CLI's)
    const check = id === "local" ? null : await soft<{ id?: string; error?: string }>((p) => p.workspaces.get(id));
    if (check?.error === "no such workspace") die(`no workspace "${id}" on ${BASE}`, "purrbot ws lists the workspaces");
    saveCfg({ ...cfg(), workspace: id });
    out({ workspace: id, file: CFG, checked: Boolean(check && !check.error) }, () =>
      console.log(`the CLI now uses workspace ${id} (the page keeps its own choice)${check?.error ? P.dim(` · not checked: ${check.error}`) : ""}`),
    );
  } else if (sub === "show") {
    const id = pos[2] ?? wsId();
    // local is no stored workspace (the server has no GET /api/workspaces/local): say what it is instead of failing
    if (id === "local") {
      out({ id: "local", name: "This computer", kind: "local", bots: [] }, () =>
        console.log(`${P.bold("This computer")} (local) · not a team: ask a folder or an oracle by name\n${P.dim("teams: purrbot ws · switch: purrbot ws use <id>")}`),
      );
      process.exit(0);
    }
    const w = await purr.workspaces.get(id);
    out(w, () => {
      console.log(`${P.bold(w.name)} (${w.id}) · ${w.bots.length} bot${w.bots.length === 1 ? "" : "s"}`);
      printTable(w.bots.map((b) => [b.id, b.name, b.title ?? ""]), { indent: "  " });
    });
  } else usage(`unknown ws subcommand "${sub}" (ls, new, use, show)`);
} else if (cmd === "task") {
  if (!pos[1] || !pos[2]) usage("task needs a bot and a title");
  if (wsId() === "local") usage("tasks belong to a team workspace: add --ws <id>, or pick one with purrbot ws use <id>");
  const { bot } = await resolveBot(pos[1]);
  if (!bot) die(`no bot "${pos[1]}" in workspace ${wsId()}`, `purrbot bots --ws ${wsId()} lists them`);
  const t = await purr.tasks.create({
    workspace: wsId(),
    bot: bot.id,
    title: pos.slice(2).join(" "),
    detail: typeof flags.detail === "string" ? flags.detail : "",
    by: typeof flags.by === "string" ? flags.by : process.env.PURRBOT_BOT_NAME || "you",
    run: !flags.later,
  });
  out(t, () => console.log(`task ${t.id} for ${bot.name}: ${t.status}${t.status === "doing" ? " (purrbot tasks to see the report)" : ""}`));
} else if (cmd === "tasks") {
  if (wsId() === "local") usage("tasks belong to a team workspace: add --ws <id>, or pick one with purrbot ws use <id>");
  const ts = await purr.tasks.list(wsId());
  const shade = (s: string) => (s === "done" ? P.green(s) : s === "failed" ? P.red(s) : s === "doing" ? P.cyan(s) : s);
  out(ts, () => {
    if (!ts.length) return none(`no tasks in ${wsId()}`, `give one: purrbot task <bot> "<title>" --ws ${wsId()}`);
    const lines = table(ts.map((t) => [t.id, shade(t.status), t.bot, t.title]), { maxWidth: process.stdout.isTTY ? process.stdout.columns : undefined });
    ts.forEach((t, i) => {
      console.log(lines[i]);
      if (t.result) console.log(P.dim(`        ${t.result.replace(/\s+/g, " ").slice(0, 160)}`));
    });
  });
} else if (cmd === "data") {
  if (pos[1] === "export") {
    const file = resolve(pos[2] ?? `purrbot-data-${new Date().toISOString().slice(0, 10)}.json`);
    const data = await purr.exportData();
    writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
    out({ file }, () => console.log(file));
  } else if (pos[1]) usage(`unknown data subcommand "${pos[1]}" (export)`);
  else {
    const ds = await purr.data();
    out(ds, () =>
      printTable(
        ds.map((d) => [humanBytes(d.bytes), `${d.files} file${d.files === 1 ? "" : "s"}`, d.what, P.dim(d.path.replace(homedir(), "~"))]),
        { head: ["size", "files", "what", "where"], align: ["right", "right"] },
      ),
    );
  }
} else if (cmd === "rooms") {
  if (wsId() === "local") usage("rooms belong to a team workspace: add --ws <id>, or pick one with purrbot ws use <id>");
  const rs = await purr.rooms.list(wsId());
  out(rs, () => {
    if (!rs.length) return none(`no rooms in ${wsId()}`, `make one: purrbot room new <bot>[,<bot>] --ws ${wsId()}`);
    printTable(
      rs.map((r) => [r.id, r.name, `${r.count} msg${r.count === 1 ? "" : "s"}`, r.members.join(", ") + (r.busy ? P.cyan(` · ${r.busy} answering`) : "")]),
      { head: ["id", "name", "messages", "members"], align: ["left", "left", "right"] },
    );
  });
} else if (cmd === "room") {
  if (pos[1] === "new") {
    if (!pos[2]) usage("room new needs its bots: room new <bot>[,<bot>...]");
    const ids = await Promise.all(pos[2].split(",").map(async (x) => (await resolveBot(x.trim())).bot?.id ?? die(`no bot "${x}" in workspace ${wsId()}`, `purrbot bots --ws ${wsId()} lists them`)));
    const r = await purr.rooms.create({ workspace: wsId(), members: ids, name: typeof flags.name === "string" ? flags.name : "" });
    out(r, () => console.log(`room ${r.id}: ${r.name}  (${BASE}/#/rooms/${r.id})`));
  } else {
    if (!pos[1] || !pos[2]) usage("room needs a room id and a text (or: room new <bot>[,<bot>...])");
    const from = typeof flags.from === "string" ? flags.from : process.env.PURRBOT_BOT_NAME;
    const m = await purr.rooms.say(pos[1], { text: pos.slice(2).join(" "), ...(from ? { from } : {}) });
    out(m, () => console.log(`said in room ${pos[1]} (${m.id})`));
  }
} else if (cmd === "bots") {
  if (wsId() === "local") usage("bots lists a team workspace: add --ws <id>, or pick one with purrbot ws use <id>");
  const w = await purr.workspaces.get(wsId());
  const bots = w.bots as (WsBot & { machine?: string })[];
  const machines = bots.some((b) => b.machine);
  out(w.bots, () => {
    if (!bots.length) return none(`no bots in ${wsId()}`, `add one: purrbot add <folder> --ws ${wsId()}`);
    printTable(
      bots.map((b) => [b.id, b.name, `${b.model ?? "default"}${b.token ? ` · ${b.token}` : ""}`, ...(machines ? [b.machine ?? "here"] : []), P.dim(b.cwd.replace(homedir(), "~"))]),
      { head: ["id", "name", "model", ...(machines ? ["machine"] : []), "folder"] },
    );
  });
} else if (cmd === "add") {
  if (!pos[1]) usage("add needs a folder");
  if (wsId() === "local") usage("add needs a team workspace: add --ws <id>, or pick one with purrbot ws use <id>");
  const b = await purr.workspaces.add(wsId(), { cwd: resolve(pos[1].replace(/^~(?=\/|$)/, homedir())), title: flags.title === true ? undefined : (flags.title as string | undefined) });
  out(b, () => console.log(`added ${b.name} (${b.id}) to ${wsId()}`));
} else if (cmd === "sessions") {
  const limit = Number(flags.limit ?? 20);
  const all = await purr.sessions.list({ limit: Math.max(limit, 200) });
  const id = wsId();
  const list = (id === "local" ? all : all.filter((s) => s.tag?.startsWith(`purrbot:${id}:`))).sort((a, b) => b.lastModified - a.lastModified).slice(0, limit);
  // local time, like peek and active (it was UTC)
  const two = (n: number) => String(n).padStart(2, "0");
  const when = (ms: number) => {
    const d = new Date(ms);
    return `${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
  };
  out(list, () => {
    if (!list.length) return none(id === "local" ? "no sessions on this server yet" : `no sessions filed under ${id}'s bots yet`, "start one: purrbot ask <bot|folder> \"...\"");
    printTable(
      list.map((s) => [s.sessionId, P.dim(when(s.lastModified)), s.tag ? s.tag.split(":").pop()! : "", (s.customTitle || s.summary || s.firstPrompt || "").replace(/\s+/g, " ").slice(0, 80)]),
      { head: ["session", "when", "bot", "title"] },
    );
  });
} else if (cmd === "ask") {
  if (!pos[1] || !pos[2]) usage(`${typed} needs a target and a message`);
  const text = pos.slice(2).join(" ");
  local = await localMode();
  const t = await target(pos[1]);
  // --live (purrbot talk): a session already open in herdr in this folder hears it in its own pane (maw hey), not a
  // second session beside it
  // --session <id> of a session open in a pane here: that pane, not the folder's first (two panes in one folder)
  const paneSession = typeof flags.session === "string" && flags.live && !t.remote && !local ? (await liveAgents(true)).find((a) => a.sessionId === flags.session && inFolder(t.cwd)(a.cwd))?.sessionId : undefined;
  // (typing into a pane goes through the server: with none, or purrbot-lite, talk asks a session no pane holds)
  if (flags.live && !flags.new && (!flags.session || paneSession) && !flags.resume && !t.remote && !local) {
    const sent = await talkLive(t.cwd, text, t.askWhere, t.name, paneSession);
    if (sent) {
      // --wait: also wait for the answer, read from that session's transcript (the Discord bridge does the same), so a
      // script or a pane without a reply address still gets it on stdout
      let answer: Awaited<ReturnType<typeof liveAnswer>> | undefined;
      if (flags.wait && sent.sent && !flags.dry) {
        note(`· waiting for the answer in ${sent.herdr} ${sent.pane} (up to ${flags.minutes ?? 10} min)\n`);
        answer = await liveAnswer(t.cwd, sent, text.slice(0, 80), (tool) => flags.tools && note(`· ${tool}\n`));
        const fail = answer.apiError;
        // the pane moved on to another session since herdr looked (a fork, /clear): say which one answered
        if (answer.session !== sent.session) note(`· answered in session ${answer.session} (herdr still names ${sent.session} for ${sent.herdr} ${sent.pane})\n`);
        // Claude Code's error line is no answer: stderr and exit 3, as ask does for a turn that gave up (#83)
        if (fail && !asJson) {
          console.error(`purrbot: the turn in ${sent.herdr} ${sent.pane} failed (${fail.error}${fail.status ? ` ${fail.status}` : ""}): ${answer.text}`);
          if (fail.error === "authentication_failed") console.error(PE.dim("  that pane's Claude Code has no login: give the folder one (its .envrc, or an auth choice in purrbot), then open the pane again"));
        } else if (!asJson) console.log(answer.text || `(no answer written in ${Math.round(answer.ms / 1000)} s)`);
      }
      const fail = answer?.apiError;
      if (asJson) console.log(JSON.stringify({ ok: !fail, ...sent, ...(answer && answer.session !== sent.session ? { session: answer.session, herdrSession: sent.session } : {}), reply: answer?.text, ...(fail ? { subtype: "error_api", error: `${fail.error}${fail.status ? ` ${fail.status}` : ""}: ${answer!.text}` } : {}), ms: answer?.ms, target: { ref: t.ref, kind: t.kind, name: t.name, cwd: t.cwd }, dry: Boolean(flags.dry) }, null, 2));
      process.exit(fail ? 3 : answer && !answer.text ? 1 : 0);
    }
  }
  const pick = await pickSession(t);
  // the session is answering another turn of the chat (purrbot takes one turn at a time): wait for it to end and send
  // then, instead of failing with "being written by chat" (Odin, 2026-12-13: self-tests #5 and #6 were refused while
  // its own turn ran). A terminal or herdr pane holding it is refused as before; --no-wait refuses at once.
  if (pick.sessionId && !t.remote && !flags.dry && !flags["no-wait"] && !local) await untilFree(pick.sessionId);
  const r = await turn(t, text, pick, asJson ? "none" : flags.ndjson ? "events" : "text");
  // --json: one object at the end (target, how, session, engine, reply, where checked + reported, timing)
  if (asJson) console.log(JSON.stringify({ ...r, streamed: undefined, dry: Boolean(flags.dry) }, null, 2));
  // 3: the turn gave up on an API error (its reply is Claude Code's error line); 1: any other turn that did not succeed
  if (!r.ok && !flags.dry) process.exit(r.subtype === "error_api" ? 3 : 1);
} else if (cmd === "chat") {
  // a terminal chat with one bot, folder or oracle: the talk session continues (the same conversation talk uses),
  // the pool engine keeps it warm, every reply streams. /hey types a line into the agent open in herdr instead.
  if (!pos[1]) usage("chat needs a target: a bot, a folder or an oracle");
  flags.live ??= true;
  const t = await target(pos[1]);
  t.askWhere = false; // /where asks for it on demand
  let pick = await pickSession(t);
  const dim = P.dim;
  const bold = P.bold;
  const engine = typeof flags.engine === "string" ? flags.engine : "pool";
  console.log(dim(`purrbot chat · ${t.kind} ${t.name} · ${t.cwd}`));
  console.log(dim(`${pick.sessionId ? `${pick.how} ${pick.sessionId}` : "new session"} · engine ${engine} · /help for commands`));
  const { createInterface } = await import("node:readline");
  const rl = createInterface({ input: process.stdin, output: process.stdout, prompt: bold("you> "), historySize: 200 });
  let running: AbortController | null = null;
  let last: TurnResult | null = null;
  let buf: string[] = [];
  const help = [
    "/new            start a fresh session (the next line opens it)",
    "/where          ask where it runs (machine, folder, worktree, branch, session) and check it here",
    "/hey <text>     type <text> into the agent open in herdr in this folder (maw hey), not this chat",
    "/session        session id, file, engine",
    "/json           the last turn as JSON (steps: thinking, tools with input and result)",
    "/trace          under the hood on/off: thinking, tool -> input, <- result, timing",
    "/debug          /trace plus the server's own log for each turn",
    "/quit           leave (Ctrl-D too). Ctrl-C stops a running reply",
    "a line ending in \\ continues on the next line",
  ].join("\n");
  const send = async (text: string, where = false) => {
    running = new AbortController();
    const t0 = Date.now();
    let said = false;
    const tt = { ...t, askWhere: where };
    try {
      // print the stream here (not through turn's "text" mode): no plan lines between turns, tool names dim
      const r = await turn(tt, text, pick, "chat", running.signal).catch((e) => {
        if (running?.signal.aborted) return null;
        throw e;
      });
      if (!r) return;
      last = r;
      if (r.session) pick = { sessionId: r.session, how: "continue talk session" };
      said = Boolean(r.reply);
      // the reply streamed already; a reply that came whole (an API error, a usage limit) prints now
      if (r.streamed) process.stdout.write("\n");
      else console.log(r.reply || dim(r.error ?? "(no text)"));
      const w = r.where;
      if (w) console.log(dim(`checked: machine=${w.checked.machine} worktree=${w.checked.worktree} branch=${w.checked.branch}${w.reported ? ` · reported session=${w.reported.session ?? "?"}` : " · no WHERE line in the reply"}`));
      console.log(
        dim(
          `· ${((r.ms ?? Date.now() - t0) / 1000).toFixed(1)} s · ${r.turns ?? 0} turns · ${r.session.slice(0, 8)}${r.denied?.length ? ` · denied: ${r.denied.join(", ")}` : ""}` +
            `${r.retries ? ` · ${retriesLine(r.retries, r.lastError ?? null)}` : ""}${r.subtype === "error_api" && r.error ? `\n· ${r.error}` : ""}`,
        ),
      );
    } finally {
      if (!said && running?.signal.aborted) console.log(dim("· stopped"));
      running = null;
    }
  };
  let closed = false;
  rl.on("close", () => (closed = true));
  rl.on("SIGINT", async () => {
    if (running) {
      process.stdout.write(dim("\n· stopping\n"));
      running.abort();
      if (pick.sessionId) await purr.stop(pick.sessionId).catch(() => {});
      return;
    }
    // at the prompt: Ctrl-C clears a half-typed line, on an empty line it leaves
    const typed = (rl as unknown as { line: string }).line;
    if (typed || buf.length) {
      buf = [];
      (rl as unknown as { line: string }).line = "";
      process.stdout.write("\n");
      rl.prompt();
      return;
    }
    rl.close();
  });
  rl.prompt();
  for await (const raw of rl) {
    if (raw.endsWith("\\")) {
      buf.push(raw.slice(0, -1));
      process.stdout.write(dim("...  "));
      continue;
    }
    const line = [...buf, raw].join("\n").trim();
    buf = [];
    if (!line) {
      rl.prompt();
      continue;
    }
    const [c, ...rest] = line.split(" ");
    if (c === "/quit" || c === "/exit") break;
    if (c === "/help") console.log(help);
    else if (c === "/new") (pick = { how: "new session" }), console.log(dim("· the next line starts a new session"));
    else if (c === "/session") console.log(dim(pick.sessionId ? `${pick.sessionId} · ${claudeFile(t.cwd, pick.sessionId).replace(homedir(), "~")} · engine ${engine}` : "no session yet"));
    else if (c === "/trace" || c === "/debug") {
      const k = c.slice(1);
      const on = !flags[k];
      if (on) flags[k] = true;
      else delete flags[k];
      if (!on && c === "/trace") delete flags.debug;
      console.log(dim(`· ${c.slice(1)} ${on ? "on" : "off"}`));
    } else if (c === "/json") console.log(last ? JSON.stringify(last, null, 2) : dim("no turn yet"));
    else if (c === "/where") await send("Where are you running?", true);
    else if (c === "/hey") {
      const sent = rest.length ? await talkLive(t.cwd, rest.join(" "), false, t.name) : null;
      if (!rest.length) console.log(dim("/hey <text>"));
      else if (!sent) console.log(dim("· no idle agent open in herdr here: nothing typed"));
    } else await send(line);
    if (!closed) rl.prompt();
  }
  // piped input (a script) ends here too, after every line it sent has been answered
  console.log(dim(`\nbye · continue later: purrbot chat ${t.ref}${pick.sessionId ? ` (session ${pick.sessionId})` : ""}`));
  process.exit(0);
} else if (cmd === "channel") {
  // purrbot as a Claude Code channel: --config prints the MCP config, --print the claude command for a folder
  const server = join(dirname(import.meta.dir), "mcp", "channel.ts");
  const cfg = JSON.stringify({ mcpServers: { purrbot: { command: "bun", args: [server] } } });
  if (flags.config) console.log(cfg);
  else {
    const dir = pos[1] ? (await resolveBot(pos[1])).cwd : process.cwd();
    const file = dataDir("channel.mcp.json");
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, cfg + "\n");
    console.log(`cd ${dir} && claude --mcp-config ${file} --dangerously-load-development-channels server:purrbot`);
    note(`· then \`purrbot discord <oracle>\` hands that folder's Discord messages to this session (.discord-relay/)\n`);
  }
} else if (cmd === "discord") {
  // one chat, one memory (Nat 2026-12-06 "not sure why diff session id?"): a busy live pane used to send the message to
  // a one-time wake on the chat's OWN session, so a chat alternated between the pane's session and its wake session.
  // Now a busy pane is waited for (up to --minutes); --no-wait brings the old behaviour back
  if (!flags["no-wait"]) flags.wait = true;
  // An oracle's Discord bot body, run by the purrbot engine instead of a claude --channels session. Learned from the
  // channel plugin (claude-plugins-official/discord + the laris-co patches): same access.json, same gate (DM allowlist,
  // a room by channel id or its thread's parent, else its guild; room allowFrom; requireMention = a real tag of this
  // bot or a reply to it, never @here), ack reaction, 2000-character chunks, the first chunk replies to the message.
  if (!pos[1]) usage("discord needs the oracle (or folder) whose bot it runs");
  flags.live ??= true; // the pool engine, and talk's session memory key
  const t = await target(pos[1]);
  t.askWhere = false;
  const repo = t.cwd.split("/").filter(Boolean).pop() ?? t.name;
  const stateDir = typeof flags.state === "string" ? flags.state.replace(/^~(?=\/|$)/, homedir()) : join(homedir(), ".claude", "channels", repo);
  const accessFile = join(stateDir, "access.json");
  // Policy and Access follow the sbs channel fork (Soul-Brews-Studio/claude-discord-channel, docs/PATCHES.md):
  // threadOnMention, here (!here / !lock), and access.local.json (this machine only, merged over access.json room by
  // room, key by key; deny: true silences a room here)
  type Policy = { requireMention?: boolean; allowFrom?: string[]; threadOnMention?: boolean; deny?: boolean };
  type Access = {
    dmPolicy?: string;
    allowFrom?: string[];
    groups?: Record<string, Policy>;
    guilds?: Record<string, Policy>;
    mentionPatterns?: string[];
    ackReaction?: string;
    here?: { unlock?: string; lock?: string; idleMinutes?: number };
  };
  const readJson = <T,>(f: string): T | null => {
    try {
      return JSON.parse(readFileSync(f, "utf8"));
    } catch {
      return null;
    }
  };
  const access = (): Access => {
    const a: Access = readJson<Access>(accessFile) ?? { dmPolicy: "allowlist", allowFrom: [] };
    const local = readJson<Access>(join(stateDir, "access.local.json"));
    if (local) {
      for (const k of ["groups", "guilds"] as const) {
        const merged: Record<string, Policy> = { ...(a[k] ?? {}) };
        for (const [id, p] of Object.entries(local[k] ?? {})) merged[id] = { ...(merged[id] ?? {}), ...p };
        a[k] = merged;
      }
    }
    return a;
  };
  if (!existsSync(accessFile)) note(`· no ${accessFile}: DMs only, and nobody is allowed until it exists\n`);
  const a0 = access();
  note(`· access ${accessFile}: dm ${a0.dmPolicy ?? "allowlist"} · allowFrom ${(a0.allowFrom ?? []).length} · rooms ${Object.keys(a0.groups ?? {}).length} · guilds ${Object.keys(a0.guilds ?? {}).length}\n`);
  const pol = (p: Policy) => [p.deny ? "deny" : (p.requireMention ?? true) ? "tag" : "no tag", p.threadOnMention ? "thread" : "", (p.allowFrom ?? []).length ? `allowFrom ${p.allowFrom!.length}` : ""].filter(Boolean).join(" ");
  for (const [k, label] of [["groups", "room"], ["guilds", "guild"]] as const)
    for (const [id, p] of Object.entries(a0[k] ?? {})) note(`  ${label} ${id}: ${pol(p)}\n`);
  if (existsSync(join(stateDir, "access.local.json"))) note(`  (merged with ${join(stateDir, "access.local.json")}: this machine only)\n`);
  note(`  !here: "${a0.here?.unlock ?? "!here"}" / "${a0.here?.lock ?? "!lock"}", idle ${a0.here?.idleMinutes ?? 10} min\n`);
  // the bot key: DISCORD_BOT_TOKEN, else pass (default discord/<repo>-token). Never printed, never written anywhere.
  const passPath = typeof flags["token-pass"] === "string" ? flags["token-pass"] : `discord/${repo}-token`;
  // how a channel session answers: as this bot, key from pass. The laris plugin's relay reader only accepts this exact
  // "BOT=<bot> <path>/discord-say.sh" shape, so give that path when laris-team is cloned here; purrbot's reader needs BOT= only
  const sayBot = passPath.replace(/^discord\//, "").replace(/-token$/, "");
  const larisSay = join(dirname(dirname(t.cwd)), "laris-co", "laris-team", "tools", "discord-say.sh");
  const answerCmd = `BOT=${sayBot} ${existsSync(larisSay) ? larisSay : "/purrbot/discord-say.sh"}`;
  let token = process.env.DISCORD_BOT_TOKEN ?? "";
  if (flags.dry) {
    // a dry run never decrypts the key (it used to run `pass show` before stopping): it says where the key would come
    // from, and whether that pass entry is there
    const store = process.env.PASSWORD_STORE_DIR || join(homedir(), ".password-store");
    const found = existsSync(join(store, `${passPath}.gpg`));
    note(`· bot key: ${token ? "DISCORD_BOT_TOKEN (set)" : `pass ${passPath} (${found ? "entry found, not read" : "no such entry: --token-pass <path>, or set DISCORD_BOT_TOKEN"})`}\n`);
  } else {
    if (!token) {
      const r = Bun.spawnSync(["pass", "show", passPath], { stdout: "pipe", stderr: "pipe" });
      token = r.stdout.toString().split("\n")[0].trim();
      if (!token) die(`no bot key: set DISCORD_BOT_TOKEN or put it in pass ${passPath}`, "or name another entry: --token-pass <path>");
    }
    note(`· bot key from ${process.env.DISCORD_BOT_TOKEN ? "DISCORD_BOT_TOKEN" : `pass ${passPath}`}\n`);
  }
  // one session per chat, kept across restarts: ~/.config/purrbot/discord/<repo>.json { chatId: sessionId }
  const memFile = dataDir("discord", `${repo}.json`);
  const mem: Record<string, string> = (() => {
    try {
      return JSON.parse(readFileSync(memFile, "utf8"));
    } catch {
      return {};
    }
  })();
  // threads this bot opened or was tagged in: follow-ups there need no tag (kept across restarts, like joined.json)
  const joinedFile = dataDir("discord", `${repo}.joined.json`);
  const joined = new Set<string>(readJson<string[]>(joinedFile) ?? []);
  const join_ = (id: string) => {
    if (joined.has(id)) return;
    joined.add(id);
    mkdirSync(dataDir("discord"), { recursive: true });
    writeFileSync(joinedFile, JSON.stringify([...joined], null, 2));
  };
  // rooms unlocked with !here: answered without a tag, inline, until idle for the set time (in memory: a restart locks)
  const unlocked = new Map<string, { idleMs: number; last: number }>();
  const isUnlocked = (id: string) => {
    const u = unlocked.get(id);
    if (!u) return false;
    if (Date.now() - u.last > u.idleMs) return unlocked.delete(id), false;
    return true;
  };
  const remember = (chat: string, sid: string | undefined) => {
    if (sid) mem[chat] = sid;
    else delete mem[chat];
    mkdirSync(dataDir("discord"), { recursive: true });
    writeFileSync(memFile, JSON.stringify(mem, null, 2));
  };
  const { Client, GatewayIntentBits, Partials, ChannelType } = await import("discord.js");
  const client = new Client({
    intents: [GatewayIntentBits.DirectMessages, GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
    partials: [Partials.Channel], // DMs arrive as partial channels: messageCreate never fires without this
  });
  const sent = new Set<string>(); // our own message ids: a reply to one of them counts as a tag
  const mentioned = async (m: any, pats: string[] = []) => {
    if (client.user && m.mentions.has(client.user, { ignoreEveryone: true })) return true;
    const ref = m.reference?.messageId;
    if (ref) {
      if (sent.has(ref)) return true;
      try {
        if ((await m.fetchReference()).author.id === client.user?.id) return true;
      } catch {}
    }
    return pats.some((p) => {
      try {
        return new RegExp(p, "i").test(m.content);
      } catch {
        return false;
      }
    });
  };
  // the gate, in the plugin's order. null = drop (silently, like the plugin). A joined thread or a room unlocked with
  // !here passes without a tag; the room's allowFrom still applies.
  type Gate = { kind: string; policy?: Policy; tagged: boolean };
  const answered = new Map<string, () => void>(); // chat -> ends the wait of a message handed to a channel session
  // --allow-all / --skip: every tool runs without asking, for trusted humans only (top-level allowFrom). A room with an
  // empty allowFrom lets anyone in: they must not get a shell on this machine, so they keep the folder's own mode.
  const allowAll = !!(flags["allow-all"] || flags.skip);
  const permFor = (who: string): string | undefined =>
    allowAll ? ((access().allowFrom ?? []).includes(who) ? "bypassPermissions" : "default") : undefined;
  const gate = async (m: any): Promise<Gate | null> => {
    const a = access();
    if (a.dmPolicy === "disabled") return null;
    const who = m.author.id;
    if (m.channel.type === ChannelType.DM) return (a.allowFrom ?? []).includes(who) ? { kind: "dm", tagged: true } : null;
    const parent = m.channel.isThread?.() ? m.channel.parentId : null;
    const policy = a.groups?.[m.channelId] ?? (parent ? a.groups?.[parent] : undefined) ?? (m.guildId ? a.guilds?.[m.guildId] : undefined);
    if (!policy || policy.deny) return null;
    if ((policy.allowFrom ?? []).length && !policy.allowFrom!.includes(who)) return null;
    const kind = a.groups?.[m.channelId] ? "room" : parent && a.groups?.[parent] ? "thread" : "guild";
    const tagged = await mentioned(m, a.mentionPatterns);
    if (tagged) return { kind, policy, tagged };
    if (joined.has(m.channelId)) return { kind: "joined thread", policy, tagged };
    if (isUnlocked(m.channelId)) return { kind: "unlocked room", policy, tagged };
    if (!(policy.requireMention ?? true)) return { kind, policy, tagged };
    return null;
  };
  const chunks = (x: string, n = 1960): string[] => {
    const out: string[] = [];
    let rest = x.trim() || "(no text)";
    while (rest.length > n) {
      // cut at a paragraph, then a line, then a space; never inside the first half
      let cut = rest.lastIndexOf("\n\n", n);
      if (cut < n / 2) cut = rest.lastIndexOf("\n", n);
      if (cut < n / 2) cut = rest.lastIndexOf(" ", n);
      if (cut < n / 2) cut = n;
      out.push(rest.slice(0, cut));
      rest = rest.slice(cut).trimStart();
    }
    out.push(rest);
    return out;
  };
  const busy = new Map<string, Promise<void>>(); // one turn at a time per chat; other chats run side by side
  const handle = async (m: any, g: Gate) => {
    const kind = g.kind;
    let text = m.content.replace(new RegExp(`<@!?${client.user!.id}>`, "g"), "").trim();
    const a = access();
    // !here [30m|2h] unlocks this room for untagged messages (only when tagged); !lock locks it now
    const unlockWord = a.here?.unlock ?? "!here";
    const lockWord = a.here?.lock ?? "!lock";
    const inRoom = m.channel.type !== ChannelType.DM && !m.channel.isThread?.();
    if (inRoom && text === lockWord) {
      unlocked.delete(m.channelId);
      void m.react("🔒").catch(() => {});
      return;
    }
    if (inRoom && g.tagged && (text === unlockWord || text.startsWith(unlockWord + " "))) {
      let rest = text.slice(unlockWord.length).trim();
      const d = rest.match(/^(\d+)(m|h)\b/);
      const idleMs = d ? Number(d[1]) * (d[2] === "h" ? 3_600_000 : 60_000) : (a.here?.idleMinutes ?? 10) * 60_000;
      if (d) rest = rest.slice(d[0].length).trim();
      unlocked.set(m.channelId, { idleMs, last: Date.now() });
      void m.react("🔓").catch(() => {});
      if (!rest) return;
      text = rest;
    }
    if (unlocked.has(m.channelId)) unlocked.get(m.channelId)!.last = Date.now();
    // threadOnMention: a tag in a plain room opens a thread on that message and the answer goes there; follow-ups in
    // it need no tag, and the thread is its own chat (its own session). Not while the room is unlocked with !here.
    let ch = m.channel;
    if (inRoom && g.tagged && g.policy?.threadOnMention && !isUnlocked(m.channelId) && !["!new", "!stay", "!sleep"].includes(text)) {
      try {
        ch = await m.startThread({ name: (text || "purrbot").replace(/\s+/g, " ").slice(0, 90), autoArchiveDuration: 1440 });
        join_(ch.id);
      } catch (err) {
        note(`  !! could not open a thread (needs Create Public Threads): ${String((err as Error)?.message ?? err)}\n`);
        ch = m.channel;
      }
    } else if (m.channel.isThread?.() && g.tagged) join_(m.channelId);
    const chat = ch.id;
    if (a.ackReaction) void m.react(a.ackReaction).catch(() => {});
    if (text === "!new") {
      remember(chat, undefined);
      void m.react("🆕").catch(() => {});
      return;
    }
    // !stay / !sleep (Nat 2026-12-06: "not open long run agents and can wake to long run if we needed"): a chat runs as
    // one-time wakes (no pane, no RAM) until a trusted human says !stay: the chat's own session moves into a
    // persistent herdr pane (server summon: the same session, claude --resume), and later messages are typed into it
    // (live route). !sleep closes that pane again (release; refused while it is working) and the chat goes back to
    // waking per message, still on the same session. Only top-level allowFrom: a pane holds RAM and a shell.
    if (text === "!stay" || text === "!sleep") {
      const trusted = (access().allowFrom ?? []).includes(m.author.id);
      const say = async (s: string) => {
        const r = await m.reply({ content: s, allowedMentions: { repliedUser: false } }).catch(() => null);
        if (r) sent.add(r.id);
      };
      if (!trusted) return void m.react("🚫").catch(() => {});
      const sid = mem[chat];
      if (!sid) return void (await say("-# no session for this chat yet: say something first, then !stay"));
      const r = await soft<{ summoned?: string; released?: string; hsession?: string; pane?: string; error?: string; note?: string }>((p) =>
        text === "!stay" ? p.sessions.summon(sid, { show: false }) : p.sessions.release(sid));
      note(`· ${text} chat ${chat} ${sid.slice(0, 8)} -> ${JSON.stringify(r).slice(0, 160)}\n`);
      if (r.error) return void (await say(`-# ${text} failed: ${r.error.slice(0, 200)}`));
      if (text === "!stay") {
        void m.react("📌").catch(() => {});
        return void (await say(`-# staying (long run): ${sid.slice(0, 8)} ${r.summoned === "already" ? "was already" : "is now"} open in herdr ${r.hsession} ${r.pane} · messages go live · woken again after a restart · !sleep to close it`));
      }
      void m.react("💤").catch(() => {});
      return void (await say(r.released === "closed" ? `-# sleeping: closed herdr ${r.hsession} ${r.pane} · ${sid.slice(0, 8)} wakes per message again` : `-# nothing to close: ${sid.slice(0, 8)} is not open in herdr`));
    }
    const where = text === "!where";
    const place = m.channel.type === ChannelType.DM ? "a DM" : `#${m.channel.name ?? chat}${m.guild ? ` in ${m.guild.name}` : ""}`;
    const files = [...m.attachments.values()].map((x: any) => `${x.name} ${x.url}`);
    const prompt =
      `[Discord ${place} · ${m.author.globalName ?? m.author.username} (user ${m.author.id}) · message ${m.id}]\n` +
      (where ? "Where are you running?" : text) +
      (files.length ? `\nattachments:\n${files.join("\n")}` : "") +
      "\n\n---\nYour answer is posted into that Discord chat as it is, by the purrbot bridge: write for a phone (short, " +
      "bullets with air, no markdown tables, no # headers). Do not use a Discord reply tool; just answer.";
    // --stateless: no open Claude Code at all, and no memory: every message is a fresh one-time turn on the pool engine
    const pick: Pick = !flags.stateless && mem[chat] ? { sessionId: mem[chat], how: "continue discord chat" } : { how: flags.stateless ? "stateless" : "new session" };
    const t0 = Date.now();
    const typing = setInterval(() => void ch.sendTyping().catch(() => {}), 8000);
    void ch.sendTyping().catch(() => {});
    // a status line that grows as tools run, edited in place (one message, not one per tool)
    let status: any = null;
    const steps: string[] = [];
    let last = 0;
    const show = async () => {
      if (Date.now() - last < 1500) return;
      last = Date.now();
      const body = `-# ${steps.slice(-6).join(" · ")}`;
      try {
        status = status ? await status.edit(body) : await ch.send({ content: body, allowedMentions: { parse: [] } });
        if (status) sent.add(status.id);
      } catch {}
    };
    note(`· ${new Date().toISOString().slice(11, 19)} ${kind} ${place} ${m.author.username}: ${text.slice(0, 80)} -> ${pick.sessionId ? pick.sessionId.slice(0, 8) : "new"}\n`);
    try {
      // like purrbot talk (maw hey): the oracle open and idle in herdr -> the message is typed into its pane and its answer
      // is read back from that session's transcript; nothing open (or busy) -> a one-time wake, an ad-hoc turn
      // a Claude Code session in the folder that loaded purrbot's channel (mcp/channel.ts), or the laris plugin's
      // relay mode: the message is handed to it as a real <channel> event; it answers itself with its reply tool
      let viaChannel = !flags.adhoc && !flags.stateless && !flags["no-channel"] && !where && relayAlive(t.cwd);
      if (viaChannel) {
        const room = m.channel.type === ChannelType.DM ? "DM" : `#${m.channel.name ?? chat}`;
        const atts = [...m.attachments.values()].map((x: any) => ({ name: String(x.name), path: String(x.url) }));
        const file = writeRelay(t.cwd, {
          chat_id: chat, message_id: m.id, user: m.author.username, user_id: m.author.id, ts: m.createdAt.toISOString(),
          text, room, tagged: g.tagged, attachments: atts, answer_cmd: answerCmd, host: repo,
        });
        // a reader claims within ~1 s. Still there after 10 s: the session died without clearing alive; take it back
        // and fall through to the live pane or a one-time wake, so the message is never left unanswered
        for (let i = 0; i < 10 && existsSync(file); i++) await Bun.sleep(1000);
        if (existsSync(file)) {
          try { rmSync(file); } catch {}
          viaChannel = false;
          note(`  !! channel marked alive but nobody took the message in 10 s: waking instead\n`);
        }
      }
      const live = viaChannel ? null : !flags.adhoc && !flags.stateless && !where ? await talkLive(t.cwd, prompt, false, t.name) : null;
      let out: string;
      let session: string;
      let how: string;
      if (viaChannel) {
        how = "claude channel";
        steps.push("channel"), void show();
        // the session answers on its own (reply tool, Discord REST); wait for its out/ note only for the status line
        // done when the session's channel notes it (purrbot reader: out/) or this bot posts in the chat (any reader)
        const done = await Promise.race([
          waitRelayOut(t.cwd, m.id, Number(flags.minutes ?? 10) * 60_000),
          new Promise<boolean>((ok) => answered.set(chat, () => ok(true))),
        ]);
        answered.delete(chat);
        clearInterval(typing);
        if (status) await status.edit(`-# claude channel · ${done ? `answered in ${((Date.now() - t0) / 1000).toFixed(0)} s` : "handed over, no reply yet"}`).catch(() => {});
        note(`  -> claude channel · ${done ? "answered" : "no reply in time"} · ${((Date.now() - t0) / 1000).toFixed(1)} s\n`);
        return;
      } else if (live) {
        how = `live in herdr ${live.herdr} ${live.pane}`;
        steps.push(`live ${live.herdr} ${live.pane}`), void show();
        const a = await liveAnswer(t.cwd, live, `message ${m.id}]`, (tool) => (steps.push(tool), void show()));
        out = a.apiError
          ? `(${t.name} got it in herdr ${live.herdr} ${live.pane}, but its turn failed: ${a.text})`
          : a.text || `(${t.name} got it in herdr ${live.herdr} ${live.pane}, but wrote no answer in ${Math.round(a.ms / 1000)} s)`;
        session = a.session; // the session that answered, which herdr may not have caught up with
        // one chat, one memory (Nat 2026-12-06): the chat now follows the pane's session, so a later one-time wake
        // (the pane closed) resumes the session that saw these turns, not the chat's older wake session
        if (!flags.stateless) remember(chat, live.session);
      } else {
        const run = (p: Pick) =>
          turn({ ...t, askWhere: where, permissionMode: permFor(m.author.id), origin: "human", via: "discord" }, where ? "Where are you running?" : prompt, p, "none", undefined, (e) => {
            if (e.type === "phase" && e.phase === "tool" && e.tool) steps.push(e.tool), void show();
          });
        // the remembered session is still held by a writer (a busy pane we gave up waiting on, a terminal): never two
        // writers on one session (the server answers 409, which arrives here as a thrown error). Fork it (a copy with
        // the same memory) and continue the chat in the fork
        let r: TurnResult;
        let held = "";
        try {
          r = await run(pick);
        } catch (e) {
          if (!pick.sessionId || !/being written by/.test(String((e as Error)?.message ?? e))) throw e;
          held = String((e as Error).message);
          r = { error: held } as TurnResult;
        }
        if (pick.sessionId && held) {
          type Fork = { sessionId?: string; error?: string };
          const fk: Fork = await purr.sessions.fork(pick.sessionId, { title: `discord ${place}` }).catch((e): Fork => ({ error: String(e) }));
          if (fk.sessionId) {
            note(`  !! ${pick.sessionId.slice(0, 8)} is held by another writer: forked to ${fk.sessionId.slice(0, 8)}\n`);
            steps.push("fork"), void show();
            r = await run({ sessionId: fk.sessionId, how: "continue discord chat (fork)" });
          }
        }
        if (r.session && !flags.stateless) remember(chat, r.session);
        out = r.reply || (r.error ? `(error: ${r.error})` : "(no text)");
        session = r.session;
        how = flags.stateless ? "stateless one-time wake" : `one-time wake (${pick.sessionId ? "continued" : "new"} session)`;
      }
      const r = { session, subtype: how };
      const parts = chunks(out);
      for (let i = 0; i < parts.length; i++) {
        // the first part tags the person who wrote (like the channel plugin): a phone pings, the answer is easy to find
        // in a thread it opened, the answer cannot reply across channels: it tags the person instead
        const msg = i === 0
          ? ch === m.channel
            ? await m.reply({ content: `<@${m.author.id}> ${parts[i]}`, allowedMentions: { repliedUser: true, users: [m.author.id] } })
            : await ch.send({ content: `<@${m.author.id}> ${parts[i]}`, allowedMentions: { users: [m.author.id] } })
          : await ch.send({ content: parts[i], allowedMentions: { parse: [] } });
        sent.add(msg.id);
      }
      if (status) await status.edit(`-# ${how} · ${steps.length} steps · ${((Date.now() - t0) / 1000).toFixed(0)} s · ${r.session.slice(0, 8)}`).catch(() => {});
      note(`  -> ${r.subtype ?? "?"} · ${((Date.now() - t0) / 1000).toFixed(1)} s · ${steps.length} tools · ${parts.length} message(s) · session ${r.session}\n`);
    } catch (err) {
      note(`  !! ${String((err as Error)?.message ?? err)}\n`);
      await m.reply({ content: `(purrbot bridge error: ${String((err as Error)?.message ?? err).slice(0, 300)})`, allowedMentions: { repliedUser: false } }).catch(() => {});
    } finally {
      clearInterval(typing);
    }
  };
  client.on("messageCreate", async (m: any) => {
    // a channel session answers through REST as this bot: its message in a chat we handed over ends that wait
    // (never our own "-# ..." status line: it is posted before its id is in `sent`)
    if (m.author.id === client.user?.id && !sent.has(m.id) && !String(m.content ?? "").startsWith("-#")) answered.get(m.channelId)?.();
    if (m.author.bot || m.author.id === client.user?.id) return;
    const g = await gate(m).catch((err) => (note(`  !! gate: ${String(err?.message ?? err)}\n`), null));
    if (!g) return;
    const prev = busy.get(m.channelId) ?? Promise.resolve();
    const next = prev.then(() => handle(m, g));
    busy.set(m.channelId, next.catch(() => {}));
  });
  client.once("clientReady", () => {
    console.log(`purrbot discord: ${client.user?.tag} (${client.user?.id}) answers for ${t.kind} ${t.name} · ${t.cwd} · engine ${typeof flags.engine === "string" ? flags.engine : "pool"}`);
    if (allowAll) console.log(`  allow all: Skip all for ${(access().allowFrom ?? []).length} trusted humans (allowFrom); everyone else asks (= denied)`);
    console.log(`  in ${client.guilds.cache.size} servers · ${Object.keys(mem).length} chats remembered · Ctrl-C to stop`);
  });
  if (flags.dry) {
    if (flags["allow-all"] || flags.skip) note(`  allow all: Skip all for the ${(a0.allowFrom ?? []).length} trusted humans (allowFrom); everyone else asks (= denied)\n`);
    note("· dry run: not connecting\n");
    process.exit(0);
  }
  process.on("SIGINT", () => {
    note("\n· disconnecting\n");
    client.destroy();
    process.exit(0);
  });
  await client.login(token);
  token = "";
  keepAlive = true;
  await new Promise(() => {}); // the gateway keeps the process alive
} else if (cmd === "wake" || cmd === "sleep" || cmd === "keep") {
  // how a session lives between messages (keep.ts, Nat 2026-12-07: "should wake and set sleep short adhoc or longrun"):
  // wake = long run in herdr, woken again after restarts; sleep = ad hoc (or --short); keep = list, or set any of them
  const id = pos[1];
  if (cmd === "keep" && !id) {
    const all = await purr.sessions.keeps();
    out(all, () => {
      const rows = Object.entries(all);
      if (!rows.length) return none("no session has a Sleep choice here: each follows its folder's engine (ad hoc unless changed)", "set one: purrbot keep <session-id> longrun");
      const lines = table(
        rows.map(([sid, k]) => [sid.slice(0, 8), k.sleep === "longrun" ? P.cyan(k.sleep) : k.sleep, k.quietMin ? `sleeps after ${k.quietMin} quiet min` : "", k.state ?? "", P.dim((k.cwd ?? "").replace(homedir(), "~"))]),
        { maxWidth: process.stdout.isTTY ? process.stdout.columns : undefined },
      );
      rows.forEach(([, k], i) => {
        console.log(lines[i]);
        if (k.note) console.log(P.dim(`          ${k.note}`));
      });
    });
  } else {
    // a session id, checked here: anything else is a usage error (wake <bot> was mapped onto ask above)
    if (!id) usage(cmd === "wake" ? "wake needs a session id (or a bot, for one turn)" : cmd === "sleep" ? "sleep needs a session id" : "keep needs a session id and a choice");
    if (!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(id)) usage(`"${id}" is not a session id (8-4-4-4-12 hex, as purrbot sessions prints)`);
    const sleep = cmd === "wake" ? "longrun" : cmd === "sleep" ? (flags.short ? "short" : "adhoc") : pos[2] === "default" ? null : pos[2];
    if (cmd === "keep" && sleep !== null && !["adhoc", "short", "longrun"].includes(String(sleep)))
      usage(sleep === undefined ? "keep <session-id> needs a choice: adhoc, short, longrun or default" : `"${sleep}" is not a Sleep choice: adhoc, short, longrun or default`);
    // --hsession: where a long run wakes (Nat 2026-12-17: "we bring all to laris bcoz purrbot!"); else its repo's, else the first
    const hs = cmd !== "sleep" && sleep === "longrun" && typeof flags.hsession === "string" && flags.hsession ? { hsession: flags.hsession } : {};
    const r: KeepView = await purr.sessions.keep(id, { sleep: sleep as Sleep | null, ...(flags.quiet ? { quietMin: Number(flags.quiet) } : {}), ...hs });
    out(r, () =>
      console.log(
        r.sleep === "longrun"
          ? `long run: ${r.live ? `awake in herdr ${r.live.hsession} ${r.live.pane}` : (r.keep?.note ?? "waking in herdr")}${r.keep?.quietMin ? `, sleeps after ${r.keep.quietMin} quiet min` : ""}`
          : `${r.sleep === "short" ? "short: wakes for each message, warm 5 min after it" : "ad hoc: wakes for each message, asleep once it answers"}${r.chosen ? "" : " (its folder's default)"}`,
      ),
    );
  }
} else if (cmd === "summon" || cmd === "release") {
  // summon: the same session moves into a persistent herdr pane (claude --resume); release: that pane closes again
  // (refused while it is working). The session never changes, so the chat continues either way.
  const id = pos[1];
  if (!id) usage(`${cmd} needs a session id`);
  if (!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(id)) usage(`"${id}" is not a session id (8-4-4-4-12 hex, as purrbot sessions prints)`);
  const r = (cmd === "summon" ? await purr.sessions.summon(id, { show: !!flags.show, hsession: typeof flags.hsession === "string" ? flags.hsession : undefined }) : await purr.sessions.release(id)) as Record<string, string>;
  out(r, () => console.log(cmd === "summon" ? `${r.summoned === "already" ? "already open" : "opened"} in herdr ${r.hsession} ${r.pane}` : r.released === "closed" ? `closed herdr ${r.hsession} ${r.pane}` : (r.note ?? r.released)));
} else if (cmd === "timings") {
  // every hop of a message, timed (#146): the server's GET /api/timings, or this machine's proof log with --local
  const tm = await import("../server/sessions/timings");
  const sinceArg = typeof flags.since === "string" ? flags.since : "1d";
  const rel = sinceArg.match(/^(\d+(?:\.\d+)?)\s*(m|h|d|w)$/);
  const UNIT = { m: 60_000, h: 3_600_000, d: 86_400_000, w: 604_800_000 };
  const since = rel ? Date.now() - Number(rel[1]) * UNIT[rel[2] as keyof typeof UNIT] : Date.parse(sinceArg);
  if (!Number.isFinite(since)) usage(`--since ${sinceArg}: 30m, 6h, 1d, 2w or a date`);
  const oracle = typeof flags.oracle === "string" ? flags.oracle : undefined;
  const limit = Number(flags.limit ?? 30) || 30;
  const all = flags.local ? tm.readTimings({ since, oracle }) : await purr.timings({ since, ...(oracle ? { oracle } : {}), limit: 5000 });
  const stats = tm.timingStats(all);
  const s = (ms: number | null) => (ms === null ? "-" : ms < 10_000 ? `${(ms / 1000).toFixed(1)}s` : `${Math.round(ms / 1000)}s`);
  const usd = (x: number | null) => (x === null ? "-" : x ? `$${x.toFixed(4)}` : "$0");
  const pp = (p: import("../server/sessions/timings").Percentiles) => `${s(p.p50)} / ${s(p.p90)}`;
  out({ since, turns: all.slice(0, limit), oracles: stats }, () => {
    if (!all.length) return none(`no timed turns since ${new Date(since).toLocaleString()}`, "a turn run on this version leaves one (#146)");
    const shown = all.slice(0, limit);
    printTable(
      shown.map((t) => [
        new Date(t.endedAt).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }),
        t.oracle,
        t.from ?? "-",
        `${t.engine}${t.direct ? " (direct)" : ""}`,
        s(t.waitMs),
        s(t.wakeMs),
        s(t.workMs),
        s(t.totalMs),
        usd(t.costUsd),
        t.ok ? P.green("ok") : P.red(t.error ?? "failed"),
        P.dim(t.trace),
      ]),
      { head: ["ended", "oracle", "from", "engine", "wait", "wake", "work", "total", "cost", "", "trace"], align: ["left", "left", "left", "left", "right", "right", "right", "right", "right"] },
    );
    if (all.length > shown.length) console.log(P.dim(`… ${all.length - shown.length} more (--limit)`));
    console.log();
    printTable(
      stats.map((o) => [o.oracle, String(o.turns), o.failed ? P.red(String(o.failed)) : "0", pp(o.wait), pp(o.wake), pp(o.work), pp(o.total), usd(o.costUsd)]),
      { head: ["oracle", "turns", "failed", "wait p50/p90", "wake p50/p90", "work p50/p90", "total p50/p90", "cost"], align: ["left", "right", "right", "right", "right", "right", "right", "right"] },
    );
  });
} else if (cmd === "skeletons") {
  // skeletons (Nat 2026-12-10: "can you make a cli to close these skeletons?"): the herdr spaces sleep left with no
  // agent, each pane with what it runs; --close closes them (bin/cli/skeletons.ts). herdr on this machine, no server.
  const sk = await import("./cli/skeletons");
  if (!Bun.which("herdr")) die("herdr is not installed on this machine");
  const run: import("./cli/skeletons").HerdrRun = (hs, args) => {
    const r = Bun.spawnSync(["herdr", ...(hs && hs !== "default" ? ["--session", hs] : []), ...args], { stdout: "pipe", stderr: "pipe", timeout: 8000 });
    return { ok: r.exitCode === 0, out: r.stdout.toString(), err: r.stderr.toString() };
  };
  const inPane = process.env.HERDR_SESSION || undefined;
  const hsessions = typeof flags.session === "string" ? [flags.session] : inPane && !flags.all ? [inPane] : sk.herdrSessions(run);
  if (!hsessions.length) die("no herdr session is running on this machine");
  const found = sk.listSkeletons(hsessions, run, { hsession: inPane, workspace: process.env.HERDR_WORKSPACE_ID }, sk.listeningPorts);
  const { chosen, problems } = sk.pick(pos.slice(1), found);
  if (problems.length) die(problems.join("\n"), "purrbot skeletons lists the spaces with no agent");
  const where = hsessions.length === 1 ? `herdr session ${hsessions[0]}` : `herdr sessions ${hsessions.join(", ")}`;
  const ports = (p: { ports: number[] }) => (p.ports.length ? P.cyan(` :${p.ports.join(" :")}`) : "");
  if (!flags.close) {
    const shown = pos.length > 1 ? chosen : found.skeletons;
    out({ ok: true, hsessions, skeletons: shown, errors: found.errors }, () => {
      for (const e of found.errors) console.error(PE.dim(`${e}`));
      if (!shown.length) return none(`no space without an agent in ${where}`);
      console.log(`${where}: ${shown.length} space${shown.length === 1 ? "" : "s"} with no agent left\n`);
      for (const s of shown) {
        const open = s.worktrees.filter((w) => !found.skeletons.some((k) => k.hsession === s.hsession && k.id === w.id));
        const after = s.worktrees.length ? (open.length ? P.yellow(`  · stays: its worktree spaces ${open.map((w) => w.label).join(", ")} have agents`) : P.dim(`  · closes after its worktree space${s.worktrees.length === 1 ? "" : "s"} ${s.worktrees.map((w) => w.label).join(", ")}`)) : "";
        const n = s.panes.length;
        console.log(`  ${P.bold(s.label)}  ${P.dim(`${hsessions.length > 1 ? `${s.hsession} ` : ""}${s.id} · ${n} pane${n === 1 ? "" : "s"}`)}${s.keep ? P.yellow(`  · stays open: ${s.keep}`) : ""}${after}`);
        for (const p of s.panes) console.log(`      ${P.dim(p.pane.padEnd(8))} ${p.idle ? P.dim(p.runs) : p.runs}${ports(p)}`);
      }
      const can = shown.filter((s) => !s.keep).length;
      if (can) console.log(P.dim(`\nclose ${pos.length > 1 ? "them" : "all"}: purrbot skeletons ${pos.slice(1).join(" ")}${pos.length > 1 ? " " : ""}--close${pos.length > 1 ? "" : "  ·  some: purrbot skeletons <space>... --close"}\nclosing stops what runs in them (servers, tunnels); folders and worktrees stay`));
    });
  } else {
    if (!chosen.length) die(`nothing to close in ${where}`, found.skeletons.length ? "every space with no agent there stays open (see purrbot skeletons)" : undefined);
    const rs = sk.closeSkeletons(chosen, run);
    const ok = rs.every((r) => r.result === "closed");
    out({ ok, hsessions, closed: rs }, () => {
      for (const r of rs) {
        const mark = r.result === "closed" ? P.green("closed ") : r.result === "skipped" ? P.yellow("skipped") : P.red("failed ");
        console.log(`${mark}  ${r.label} ${P.dim(`(${r.id})`)}${r.why ? `: ${r.why}` : ""}${r.result === "closed" && r.stopped.length ? P.dim(`  stopped ${r.stopped.join(" · ")}`) : ""}`);
      }
    });
    if (!ok) process.exitCode = 1;
  }
} else if (cmd === "stop") {
  if (!pos[1]) usage("stop needs a session id or a bot");
  // a session id, or a bot: every turn running in that bot's folder (maw stop <oracle>)
  const ids = /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(pos[1])
    ? [pos[1]]
    : await (async () => {
        const { cwd } = await resolveBot(pos[1]);
        const working = new Set(await purr.working());
        const all = await purr.sessions.list({ limit: 500 });
        return all.filter((s) => working.has(s.sessionId) && s.cwd === cwd).map((s) => s.sessionId);
      })();
  const rs = await Promise.all(ids.map(async (sessionId) => ({ sessionId, ...(await purr.stop(sessionId)) })));
  out(rs, () => (rs.length ? rs.forEach((r) => console.log(`${r.sessionId}  ${r.stopped ? P.green("stopped") : P.dim("nothing running")}`)) : none(`nothing running for ${pos[1]}`)));
} else if (cmd === "who") {
  // who (Nat 2026-12-11: "who is online? what process, what oracle, what repo?"): one row per agent, from the server's
  // two views joined: /api/spaces (repo, worktree, branch, pane, pid, RAM) and /api/agents (title, background, headless)
  const [sp, ag] = await Promise.all([purr.spaces.list(), purr.agents.list({ sdk: !flags["no-sdk"] })]);
  const title = new Map(ag.rows.map((x) => [x.sessionId, x.title ?? ""]));
  const gb = (m: number) => (m >= 1024 ? `${(m / 1024).toFixed(1)} GB` : `${m} MB`);
  const oracle = (repo: string) => repo.replace(/-oracle$/, "") || "-";
  type W = { oracle: string; repo: string; where: string; status: string; pid: string; agentMb: number; allMb: number; mcp: number; session: string; title: string; agent: string };
  const rows: W[] = [];
  for (const s of sp.spaces)
    for (const p of s.panes.filter((x) => x.agent)) {
      const mcp = p.parts.filter((x) => x.what.startsWith("MCP ")).reduce((n, x) => n + x.n, 0);
      // the pane's own folder names the oracle: an agent can sit in another oracle's space (phonebooth and matcho-erp in
      // nonsense-matters' space, 2026-12-11); the space's repo only when the pane is inside the space's checkout
      const own = !p.cwd || p.cwd === s.checkout || p.cwd.startsWith(`${s.checkout}/`) ? null : (p.cwd.match(/github\.com\/[^/]+\/([^/]+)/)?.[1] ?? null);
      if (own) { rows.push({ oracle: oracle(own), repo: `${own} (in ${s.label}'s space)`, where: `${s.hsession} ${p.pane}`, status: p.status, pid: p.pid ? String(p.pid) : "-", agentMb: p.agentMb, allMb: p.rssMb, mcp, session: p.sessionId, title: title.get(p.sessionId) ?? "", agent: p.agent! }); continue; }
      rows.push({ oracle: oracle(s.repo), repo: `${s.repo || "-"}${s.linked ? ` wt:${s.branch}` : s.branch && s.branch !== "main" ? ` @${s.branch}` : ""}`, where: `${s.hsession} ${p.pane}`, status: p.status, pid: p.pid ? String(p.pid) : "-", agentMb: p.agentMb, allMb: p.rssMb, mcp, session: p.sessionId, title: title.get(p.sessionId) ?? "", agent: p.agent! });
    }
  for (const x of ag.rows.filter((x) => x.kind !== "pane")) {
    const repo = (x.cwd ?? "").match(/github\.com\/[^/]+\/([^/]+)/)?.[1] ?? "-";
    rows.push({ oracle: oracle(repo), repo, where: x.kind === "background" ? "background" : "no pane", status: x.status, pid: "-", agentMb: 0, allMb: 0, mcp: 0, session: x.sessionId, title: x.title ?? "", agent: x.agent });
  }
  const order: Record<string, number> = { working: 0, busy: 0, blocked: 1, headless: 2, done: 3, idle: 4 };
  rows.sort((a, b) => (order[a.status] ?? 5) - (order[b.status] ?? 5) || b.allMb - a.allMb);
  out(rows, () => {
    const inPanes = rows.filter((r) => r.pid !== "-");
    console.log(`${rows.length} agents online · ${inPanes.length} in herdr panes · RAM: agents ${gb(inPanes.reduce((n, r) => n + r.agentMb, 0))} + what they started ${gb(inPanes.reduce((n, r) => n + r.allMb - r.agentMb, 0))}`);
    printTable(
      rows.map((r) => [r.oracle, r.repo, r.where, r.status, r.agent === "claude" ? "" : r.agent, r.pid, r.agentMb ? gb(r.agentMb) : "-", r.allMb ? gb(r.allMb) : "-", r.mcp ? String(r.mcp) : "", r.session.slice(0, 8), r.title]),
      { head: ["oracle", "repo / worktree", "where", "status", "kind", "pid", "agent RAM", "pane RAM", "MCP", "session", "title"], flex: 10 },
    );
  });
} else if (cmd === "focus" || cmd === "unfocus" || cmd === "lean") {
  // focus mode (Nat 2026-12-11): every idle herdr agent on THIS machine goes to sleep through herdr-sleep (a card with
  // its exact command, Discord flag included, and a 4-line bookmark), and comes back with `purrbot unfocus`.
  // Without --go it only prints the plan. The record of each focus is in <data>/focus.json (newest last).
  // lean (Nat: "make purrbot lean is better? how to have both?"): the same thing by itself, gentler: only agents not
  // used for --idle minutes (60), Discord bots stay online, and with --every it runs again every N minutes.
  const rec = dataDir("focus.json");
  const group = <T,>(xs: T[], k: (x: T) => string) => { const m = new Map<string, T[]>(); for (const x of xs) m.set(k(x), [...(m.get(k(x)) ?? []), x]); return m; };
  type Item = { hsession: string; pane: string; space: string; label: string; slept: boolean; woke?: string };
  type Rec = { at: string; day: string; kind?: "focus" | "lean"; items: Item[]; woke?: string };
  const load = (): Rec[] => (existsSync(rec) ? JSON.parse(readFileSync(rec, "utf8")) : []);
  const save = (rs: Rec[]) => writeFileSync(rec, JSON.stringify(rs, null, 2));
  const hsTool = Bun.which("herdr-sleep") ?? join(homedir(), ".local/bin/herdr-sleep");
  const runTool = async (args: string[]) => {
    const p = Bun.spawn([hsTool, ...args], { stdout: "pipe", stderr: "pipe" });
    const [o, e] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
    await p.exited;
    return (o + e).trim();
  };
  const cardsDir = join(homedir(), ".local/state/herdr-sleep");
  const readCards = (): SleepCard[] => {
    if (!existsSync(cardsDir)) return [];
    const out: SleepCard[] = [];
    for (const day of readdirSync(cardsDir).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)))
      for (const f of readdirSync(join(cardsDir, day)).filter((f) => f.endsWith(".json"))) {
        try {
          const c = JSON.parse(readFileSync(join(cardsDir, day, f), "utf8"));
          out.push({ label: f.slice(0, -5), day, slept: String(c.slept ?? day), woke: c.woke ? String(c.woke) : undefined, hsession: String(c.herdr_session ?? ""), cwd: String(c.space?.cwd ?? ""), session: c.agent?.session ? String(c.agent.session) : undefined, pane: c.agent?.pane ? String(c.agent.pane) : undefined, argv: Array.isArray(c.agent?.argv) ? c.agent.argv.map(String) : undefined });
        } catch {}
      }
    return out;
  };
  const ago = (iso?: string) => {
    if (!iso) return "-";
    const m = (Date.now() - Date.parse(iso.length === 16 ? `${iso}:00+07:00` : iso)) / 60000;
    return Number.isNaN(m) ? iso : m < 90 ? `${Math.round(m)}m` : m < 2880 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`;
  };

  if (flags.log) {
    // the log: per folder, how often it was put to sleep and woken again, from every herdr-sleep card
    const live = await purr.spaces.list().catch(() => null);
    const rows = sleepLog(readCards(), new Set((live?.spaces ?? []).flatMap((s) => s.panes.filter((p) => p.agent).map((p) => p.cwd ?? s.checkout))));
    out(rows, () => {
      const never = rows.filter((r) => r.wakes === 0 && r.sleeps > 1).length;
      console.log(`${rows.length} folders put to sleep at least once · ${rows.filter((r) => r.asleep).length} asleep now · ${never} slept more than once and never woken`);
      printTable(rows.map((r) => [r.label, String(r.sleeps), String(r.wakes), ago(r.lastSlept), ago(r.lastWoke), r.asleep ? "asleep" : "awake", r.hsession]), { head: ["card", "slept", "woken", "last slept", "last woke", "now", "session"], flex: 0 });
      console.log(`\nslept often, never woken = not in use · wake one: purrbot unfocus <card>`);
    });
    process.exit(0);
  }

  // a parked warm process of the session (an ad hoc talk while it slept) lets go before the pane resumes it: two
  // processes on one session answer from different copies (engine test 2026-12-11). No server: nothing is parked.
  const letGo = async (sessions: (string | undefined)[]) => {
    const ids = sessions.filter((s): s is string => Boolean(s));
    if (!ids.length) return;
    const r = await purr.pool.release(ids).catch(() => null);
    if (r?.released.length) console.log(`warm process let go first: ${r.released.map((s) => s.slice(0, 8)).join(", ")}`);
  };

  // a card whose pane is still open as a bare shell in its folder (the agent slept inside a room, space kept) wakes
  // there, so the room keeps its layout; herdr-sleep wake would open a new flat space beside it. Nat 2026-12-11:
  // matcho-erp and phonebooth, slept out of the nsm room w8, would have come back as two loose spaces.
  const herdrJson = async (args: string[]) => {
    const p = Bun.spawn(["herdr", ...args], { stdout: "pipe", stderr: "ignore" });
    const t = await new Response(p.stdout).text();
    return (await p.exited) === 0 ? JSON.parse(t) : null;
  };
  const cardFile = (c: SleepCard) => join(cardsDir, c.day, `${c.label}.json`);
  const wakeInPlace = async (c: SleepCard): Promise<string | null> => {
    if (!c.pane || !c.argv?.length || !c.hsession) return null;
    const got = await herdrJson(["--session", c.hsession, "pane", "get", c.pane]).catch(() => null);
    const pane = got?.result?.pane;
    if (!pane || pane.agent || (pane.cwd && c.cwd && pane.cwd !== c.cwd)) return null;
    const q = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`;
    const cmd = `cd ${q(c.cwd)} && direnv exec . ${inPlaceArgv(c.argv, c.session).map(q).join(" ")}`;
    const run = Bun.spawn(["herdr", "--session", c.hsession, "pane", "run", c.pane, cmd], { stdout: "ignore", stderr: "ignore" });
    if ((await run.exited) !== 0) return null;
    const card = JSON.parse(readFileSync(cardFile(c), "utf8"));
    card.woke = new Date().toISOString();
    writeFileSync(cardFile(c), JSON.stringify(card, null, 2));
    Bun.spawn(["herdr", "--session", c.hsession, "agent", "rename", c.pane, c.label], { stdout: "ignore", stderr: "ignore" });
    return `${c.label}: awake in its own pane ${c.pane} (${c.hsession}, layout kept)`;
  };
  // wake these cards: in place where the pane is still there, the rest through herdr-sleep (grouped per session + day)
  const wakeCards = async (cs: SleepCard[]) => {
    const rest: SleepCard[] = [];
    for (const c of cs) {
      const done = await wakeInPlace(c);
      if (done) console.log(done);
      else rest.push(c);
    }
    const outs = await Promise.all([...group(rest, (c) => `${c.hsession} ${c.day}`)].map(([k, g]) => runTool(["wake", ...g.map((c) => c.label), "--session", k.split(" ")[0], "--day", k.split(" ")[1]])));
    for (const o of outs) console.log(o);
  };

  if (cmd === "unfocus" || flags.end) {
    const recs = load();
    const picks = pos.slice(1);
    if (picks.length) {
      // wake only these cards: the newest unwoken card of each label, any day, any herdr session
      const cards = readCards();
      const todo = picks.map((l) => [l, cards.filter((c) => c.label === l && !c.woke).sort((a, b) => b.slept.localeCompare(a.slept))[0]] as const);
      for (const [l, c] of todo) if (!c) console.log(`${l}: no sleeping card with that name (purrbot focus --log lists them)`);
      const found = todo.flatMap(([, c]) => (c ? [c] : []));
      await letGo(found.map((c) => c.session));
      await wakeCards(found);
      const now = new Date().toISOString();
      for (const r of recs) for (const it of r.items) if (found.some((c) => c.label === it.label && c.day === r.day && c.hsession === it.hsession)) it.woke = now;
      for (const r of recs) if (!r.woke && r.items.filter((i) => i.slept).every((i) => i.woke)) r.woke = now;
      save(recs);
      process.exit(0);
    }
    const last = [...recs].reverse().find((r) => !r.woke && r.items.some((i) => i.slept && !i.woke));
    if (!last) { console.log("nothing to wake: no focus on record (purrbot focus --go starts one)"); process.exit(0); }
    const asleep = last.items.filter((i) => i.slept && !i.woke);
    console.log(`waking ${asleep.length} agents put to sleep ${last.at} ...`);
    const cards = readCards();
    const mine = asleep.map((i) => cards.find((c) => c.label === i.label && c.day === last.day && c.hsession === i.hsession) ?? { label: i.label, day: last.day, slept: last.day, hsession: i.hsession, cwd: "" });
    await letGo(mine.map((c) => c.session));
    await wakeCards(mine);
    last.woke = new Date().toISOString();
    for (const i of asleep) i.woke = last.woke;
    save(recs);
    process.exit(0);
  }

  const lean = cmd === "lean";
  const keep = String(flags.keep ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const idleMin = flags.idle !== undefined ? Number(flags.idle) : lean ? 60 : 0;
  const noDiscord = lean ? !flags["with-discord"] : !!flags["no-discord"];
  const go = lean || !!flags.go;
  const gb = (m: number) => (m >= 1024 ? `${(m / 1024).toFixed(1)} GB` : `${m} MB`);
  const once = async () => {
    const [sp, ag] = await Promise.all([purr.spaces.list(), idleMin ? purr.agents.list() : Promise.resolve(null)]);
    const ages = new Map((ag?.rows ?? []).filter((r) => r.pane).map((r) => [`${r.hsession} ${r.pane}`, r.ageMin] as const));
    const plan = planFocus(sp.spaces, { hsession: process.env.HERDR_SESSION, pane: process.env.HERDR_PANE_ID }, keep, { idleMin, ages, noDiscord });
    const stamp = lean ? `[${new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}] ` : "";
    out(plan, () => {
      const d = plan.sleep.filter((x) => x.discord).length;
      console.log(`${stamp}${go ? "putting to sleep" : "would put to sleep"}: ${plan.sleep.length} agents · frees about ${gb(plan.sleep.reduce((n, x) => n + x.rssMb, 0))}${d ? ` · ${d} Discord bots go offline until unfocus` : ""}`);
      if (plan.sleep.length) printTable(plan.sleep.map((x) => [x.hsession, x.pane, x.space, x.label, gb(x.rssMb), x.discord ? "discord" : "", x.closeSpace ? "close" : "keep (other panes run)"]), { head: ["session", "pane", "space", "card", "RAM", "", "space"], flex: 2 });
      if (plan.skip.length && !lean) {
        console.log(`\nstay awake: ${plan.skip.length}`);
        printTable(plan.skip.map((x) => [x.hsession, x.pane, x.space, x.why]), { head: ["session", "pane", "space", "why"], flex: 3 });
      }
      if (!go) console.log(`\nrun it: purrbot focus --go${keep.length ? ` --keep ${keep.join(",")}` : ""}${idleMin ? ` --idle ${idleMin}` : ""}   ·   back: purrbot unfocus`);
    });
    if (!go || !plan.sleep.length) return;
    const day = new Date().toLocaleDateString("sv-SE"); // herdr-sleep files cards under the local date (date +%F)
    const recs = load();
    const r: Rec = { at: new Date().toISOString(), day, kind: lean ? "lean" : "focus", items: plan.sleep.map((x) => ({ hsession: x.hsession, pane: x.pane, space: x.space, label: x.label, slept: false })) };
    recs.push(r);
    save(recs);
    // one herdr-sleep per herdr session (sessions run side by side)
    const extra = flags["no-bookmark"] ? ["--no-bookmark"] : [];
    const outs = await Promise.all(
      [...group(plan.sleep, (x) => x.hsession)].map(async ([hs, items]) => {
        const close = items.filter((x) => x.closeSpace).map((x) => `${x.pane}=${x.label}`);
        const keepOpen = items.filter((x) => !x.closeSpace).map((x) => `${x.pane}=${x.label}`);
        // the ones that keep their space first: a space closes only with its last agent, after the others are asleep
        const kept = keepOpen.length ? await runTool(["sleep", ...keepOpen, "--session", hs, "--keep-space", ...extra]) : "";
        const closed = close.length ? await runTool(["sleep", ...close, "--session", hs, ...extra]) : "";
        return [kept, closed].filter(Boolean).join("\n");
      }),
    );
    const text = outs.join("\n");
    console.log(text);
    const esc = (l: string) => l.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    for (const it of r.items) it.slept = new RegExp(`^${esc(it.label)}: (slept|card written)`, "m").test(text) && !new RegExp(`^${esc(it.label)}: card written, but`, "m").test(text);
    save(recs);
    console.log(`\n${r.items.filter((i) => i.slept).length} asleep · back: purrbot unfocus (all) or purrbot unfocus <card>`);
  };
  await once();
  const every = Number(flags.every ?? 0);
  if (lean && every > 0) {
    console.log(`lean: again every ${every} min (Ctrl-C stops; nothing it put to sleep wakes when it stops)`);
    for (;;) {
      await Bun.sleep(every * 60_000);
      await once().catch((e) => console.log(`lean: ${e instanceof Error ? e.message : e}`));
    }
  }
  process.exit(0);
} else if (cmd === "spaces") {
  // spaces (Nat 2026-12-11: "ไม่ครบ ในแต่ละ workspace มี worktree ด้วยหรือเปล่า? list ด้วยว่าใครกิน RAM เท่าไหร่")
  const r = await purr.spaces.list();
  const spaces = typeof flags.session === "string" ? r.spaces.filter((s) => s.hsession === flags.session) : r.spaces;
  out({ ...r, spaces }, () => {
    const gb = (m: number) => (m >= 1024 ? `${(m / 1024).toFixed(1)} GB` : `${m} MB`);
    const short = (c: string) => c.replace(/^\/opt\/Code\/github\.com\//, "").replace(homedir(), "~");
    const inPanes = spaces.reduce((n, s) => n + s.rssMb, 0);
    const outMb = r.outside.reduce((n, p) => n + p.rssMb, 0);
    console.log(`${spaces.length} spaces · ${spaces.reduce((n, s) => n + s.panes.length, 0)} panes · ${spaces.reduce((n, s) => n + s.panes.filter((p) => p.agent).length, 0)} agents · RAM in panes ${gb(inPanes)} · outside herdr ${gb(outMb)} · machine ${gb(r.totalMb)}`);
    for (const hs of [...new Set(spaces.map((s) => s.hsession))]) {
      const mine = spaces.filter((s) => s.hsession === hs);
      console.log(`\n${P.bold(hs)}  ${mine.length} spaces · ${gb(mine.reduce((n, s) => n + s.rssMb, 0))}`);
      // default: the herdr sidebar's own layout (worktree spaces under their header); --table: one row per pane
      if (!flags.table) {
        for (const l of sidebarLines(mine, P, { width: process.stdout.columns ?? (Number(process.env.COLUMNS) || 100), ram: Boolean(flags.ram) })) console.log(l);
        continue;
      }
      const rows: string[][] = [];
      for (const s of mine) {
        rows.push([s.id, s.label.length > 34 ? s.label.slice(0, 33) + "…" : s.label, s.linked ? "wt" : s.repo ? "main" : "-", s.branch + (s.dirty ? ` +${s.dirty}` : ""), "", "", "", gb(s.rssMb), short(s.checkout)]);
        for (const p of [...s.panes].sort((a, b) => b.rssMb - a.rssMb)) {
          rows.push(["", "  " + p.pane, "", "", p.agent ?? "shell", p.agent ? p.status : "", p.sessionId.slice(0, 8), gb(p.rssMb), p.top]);
          // --ram: what the pane's RAM is made of (the agent itself, its MCP servers, a dev server ...)
          if (flags.ram) for (const x of p.parts.filter((x) => x.rssMb >= 20)) rows.push(["", "", "", "", "", "", "", P.dim(gb(x.rssMb)), P.dim(`  ${x.what}${x.n > 1 ? ` ×${x.n}` : ""}`)]);
        }
      }
      printTable(rows, { head: ["space", "label / pane", "kind", "branch", "agent", "status", "session", "RAM", "folder / biggest process"], flex: 8 });
    }
    const closed = r.closed.filter((c) => !flags.session || spaces.some((s) => s.repo === c.repo));
    if (closed.length) {
      console.log(`\nclosed worktrees on disk (no open space): ${closed.length}`);
      if (flags.closed) printTable(closed.map((c) => [c.repo, c.branch, short(c.path)]), { head: ["repo", "branch", "path"], flex: 2 });
      else console.log("  " + Object.entries(closed.reduce<Record<string, number>>((m, c) => ((m[c.repo] = (m[c.repo] ?? 0) + 1), m), {})).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(" · ") + P.dim("   (--closed lists them)"));
    }
    // who eats RAM, the whole machine: by what it is and where it runs, so it can be closed in the right place
    // (Nat 2026-12-11: "table ย่อยว่าในแต่ละอันใครกิน RAM เท่าไหร่ คืออะไร เราจะได้จัดการมันได้")
    if (!flags.session) {
      const n = Number(flags.top ?? 25);
      // by kind, inside the panes: the same MCP servers start once per agent, so their sum is the number to watch
      const kinds = new Map<string, { mb: number; n: number }>();
      for (const s of r.spaces) for (const p of s.panes) for (const x of p.parts) {
        const k = x.what.startsWith("MCP ") ? "MCP servers (one set per agent)" : x.what.startsWith("claude (agent") ? "claude agents" : null;
        if (k) { const g = kinds.get(k) ?? kinds.set(k, { mb: 0, n: 0 }).get(k)!; g.mb += x.rssMb; g.n += x.n; }
      }
      if (kinds.size) console.log(`\nby kind, in panes: ${[...kinds].map(([k, v]) => `${k} ${gb(v.mb)} (${v.n} processes)`).join(" · ")}`);
      console.log(`\nwho eats RAM (top ${n}, by what + where; apps summed with their helpers)`);
      printTable(r.top.slice(0, n).map((g) => [gb(g.rssMb), g.what + (g.n > 1 ? ` ×${g.n}` : ""), g.where, g.pids.slice(0, 3).join(" ") + (g.pids.length > 3 ? " …" : "")]), { head: ["RAM", "what", "where", "pid"], flex: 1 });
    }
  });
} else if (cmd === "agents" || cmd === "stale") {
  // stale (Nat 2026-12-11: "and purrbot stale"): the same list, only the agents that need a look: idle past --hours
  // (default 12), a working turn that stopped writing, a permission prompt, a pane with no shell, a dead background record
  if (cmd === "stale") flags.flagged = true;
  if (cmd === "stale" && flags.hours) flags.stale = flags.hours;
  const r = await purr.agents.list({ minutes: flags.minutes ? Number(flags.minutes) : undefined, stalledMin: flags.stalled ? Number(flags.stalled) : undefined, staleHours: flags.stale ? Number(flags.stale) : undefined, sdk: !flags["no-sdk"] });
  const rows = flags.flagged ? r.rows.filter((x) => x.flag) : r.rows;
  out({ ...r, rows }, () => {
    const count = (k: (x: (typeof rows)[number]) => string) => Object.entries(rows.reduce<Record<string, number>>((m, x) => ((m[k(x)] = (m[k(x)] ?? 0) + 1), m), {}));
    const flagged = count((x) => x.flag).filter(([k]) => k);
    console.log(`${rows.length} agents${rows.length ? " · " + count((x) => x.status).map(([k, v]) => `${k} ${v}`).join(" · ") : ""} · ${flagged.length ? "flagged: " + flagged.map(([k, v]) => `${k} ${v}`).join(", ") : "nothing flagged"}${r.daemon ? "" : " · no claude daemon running"}`);
    const thr = Object.entries(r.throwaway);
    if (thr.length) console.log(P.dim(`plus throwaway headless turns (temp or probe folders): ${thr.map(([k, v]) => `${k} ${v}`).join(", ")}`));
    const age = (m: number | null) => (m === null ? "-" : m < 90 ? `${Math.round(m)}m` : m < 2880 ? `${(m / 60).toFixed(1)}h` : `${Math.round(m / 1440)}d`);
    const where = (x: (typeof rows)[number]) => (x.kind === "pane" ? `${x.hsession} ${x.pane}` : x.kind === "background" ? "background" : "no pane");
    const short = (c?: string | null) => (c ?? "").replace(/^\/opt\/Code\/github\.com\//, "").replace(homedir(), "~");
    if (rows.length)
      printTable(
        rows.map((x) => [x.flag, x.status + (x.programmatic ? "·sdk" : ""), age(x.ageMin), where(x), (x.name ?? "") + (x.agent !== "claude" ? ` [${x.agent}]` : ""), x.sessionId.slice(0, 8), x.title ?? "", short(x.cwd)]),
        { head: ["flag", "status", "age", "where", "name", "session", "title", "folder"], flex: 6 },
      );
  });
} else if (cmd === "online") {
  // online (Nat 2026-12-10: "ตอนนี้มี session ไหนออนไลน์ใน herdr บ้าง? purrbot มันไม่เห็นรู้เลย"): every agent open in
  // herdr, in every running herdr session, idle ones too (active shows only what wrote in the last minutes), then the
  // writers outside herdr: purrbot turns and headless runs. One row each: where it runs, its status, how long since it
  // last wrote, the folder, and its newest transcript line. Read only (issue #79).
  const proj = join(homedir(), ".claude", "projects");
  const mins = Number(flags.minutes ?? 15);
  const t0 = Date.now();
  type Live = { sessionId: string; pane: string; hsession?: string; status: string; cwd?: string | null };
  const live: Live[] = await purr.herdr.agents();
  const working = new Set(await purr.working().catch(() => [] as string[]));
  let dirs: string[] | undefined; // read once, only when a transcript is not where its folder says
  const fileOf = (id: string, cwd?: string): string | null => {
    if (cwd) {
      const f = join(claudeDir(cwd), `${id}.jsonl`);
      if (existsSync(f)) return f;
    }
    dirs ??= (() => { try { return readdirSync(proj); } catch { return []; } })();
    for (const d of dirs) if (existsSync(join(proj, d, `${id}.jsonl`))) return join(proj, d, `${id}.jsonl`);
    return null;
  };
  type Row = { how: string; hsession: string | null; pane: string | null; status: string; session: string; cwd: string; ageSeconds: number | null; last: { kind: string; text: string } };
  const rowOf = (id: string, base: Omit<Row, "session" | "cwd" | "ageSeconds" | "last">, cwd?: string): Row => {
    const f = fileOf(id, cwd);
    let age: number | null = null, last = { kind: "", text: "" }, where = cwd ?? "";
    if (f) {
      const st = statSync(f);
      age = Math.round((t0 - st.mtimeMs) / 1000);
      const e = transcriptLastEvent(transcriptTail(f, st.size, 512 * 1024)); // a big tool result can fill the last 64 KB
      last = { kind: e.kind, text: e.text.replace(/\s+/g, " ").slice(0, 300) };
      where ||= e.cwd ?? "";
    }
    return { ...base, session: id, cwd: where, ageSeconds: age, last };
  };
  let rows: Row[] = live.map((a) => rowOf(a.sessionId, { how: "herdr", hsession: a.hsession ?? null, pane: a.pane, status: working.has(a.sessionId) && a.status !== "working" ? `${a.status}+turn` : a.status }, a.cwd ?? undefined));
  const inHerdr = new Set(live.map((a) => a.sessionId));
  // outside herdr: a purrbot turn running now, and transcripts written in the last --minutes by no pane
  for (const id of working) if (!inHerdr.has(id)) rows.push(rowOf(id, { how: "purrbot turn", hsession: null, pane: null, status: "working" }));
  const seen = new Set(rows.map((r) => r.session));
  const fs = await import("node:fs");
  const cut = t0 - mins * 60_000;
  for (const d of fs.readdirSync(proj)) {
    let names: string[] = [];
    try { names = fs.readdirSync(join(proj, d)); } catch { continue; }
    for (const n of names) {
      if (!n.endsWith(".jsonl") || seen.has(n.slice(0, -6))) continue;
      let st;
      try { st = statSync(join(proj, d, n)); } catch { continue; }
      if (st.mtimeMs < cut) continue;
      const e = transcriptLastEvent(transcriptTail(join(proj, d, n), st.size));
      if (!e.kind) continue; // probes and sessions that only started
      rows.push({ how: e.who === "sdk-cli" ? "headless" : "no pane", hsession: null, pane: null, status: "-", session: n.slice(0, -6), cwd: e.cwd ?? "", ageSeconds: Math.round((t0 - st.mtimeMs) / 1000), last: { kind: e.kind, text: e.text.replace(/\s+/g, " ").slice(0, 300) } });
    }
  }
  if (typeof flags.session === "string") rows = rows.filter((r) => r.hsession === flags.session);
  if (typeof flags.status === "string") rows = rows.filter((r) => r.status.startsWith(String(flags.status)));
  const order = (r: Row) => (r.how === "herdr" ? 0 : r.how === "purrbot turn" ? 1 : 2);
  rows.sort((a, b) => order(a) - order(b) || (a.hsession ?? "").localeCompare(b.hsession ?? "") || (a.ageSeconds ?? 1e12) - (b.ageSeconds ?? 1e12));
  const herdrN = rows.filter((r) => r.how === "herdr");
  const per = [...new Set(herdrN.map((r) => r.hsession))].map((h) => `${h} ${herdrN.filter((r) => r.hsession === h).length}`).join(" · ");
  if (asJson) {
    console.log(JSON.stringify({ ok: true, now: new Date(t0).toISOString(), minutes: mins, agents: rows }, null, 2));
    process.exit(0);
  }
  const W = process.stdout.columns ?? (Number(process.env.COLUMNS) || 160);
  const other = rows.length - herdrN.length;
  console.log(`· ${herdrN.length} open in herdr${per ? ` (${per})` : ""} · ${other} other writer${other === 1 ? "" : "s"} in the last ${mins} min`);
  // --table (Nat 2026-12-11, after the reboot): one aligned row per agent, the newest line cut to fit, instead of cards
  if (flags.table) {
    if (rows.length)
      printTable(
        rows.map((r) => [r.how === "herdr" ? r.hsession ?? "" : r.how, r.pane ?? "", r.status, r.ageSeconds === null ? "-" : ago(r.ageSeconds * 1000), r.session.slice(0, 8), r.cwd.replace(homedir(), "~").replace(/^\/opt\/Code\/github\.com\//, ""), r.last.kind ? `${r.last.kind} ${r.last.text}` : ""]),
        { head: ["where", "pane", "status", "age", "session", "folder", "newest line"], flex: 6 },
      );
    process.exit(0);
  }
  for (const r of rows) {
    const where = r.how === "herdr" ? `${r.hsession} ${r.pane}` : r.how;
    const folder = r.cwd.replace(homedir(), "~").replace(/^\/opt\/Code\/github\.com\//, "");
    console.log("");
    console.log(`${where.padEnd(18).slice(0, 18)} ${r.status.padEnd(10).slice(0, 10)} ${(r.ageSeconds === null ? "-" : ago(r.ageSeconds * 1000)).padStart(4)}  ${r.session.slice(0, 8)}  ${folder}`.slice(0, W));
    if (r.last.kind) console.log(`${" ".repeat(19)}${r.last.kind.padEnd(4)} ${r.last.text}`.slice(0, W));
  }
} else if (cmd === "active") {
  // active (Nat 2026-12-06: "1 herdr with current active running jsonl"): every Claude Code transcript written in the
  // last few minutes, newest first: how long ago, who writes it (a herdr pane, a headless purrbot turn, or neither),
  // the folder, and its newest line. Reads only the last 64 KB of each file. --watch redraws every 5 s (run it in a pane).
  const fs = await import("node:fs");
  const proj = join(homedir(), ".claude", "projects");
  const mins = Number(flags.minutes ?? 15);
  const loc = (ms: number) => { const d = new Date(ms); return [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, "0")).join(":"); };
  const tail = transcriptTail;
  const lastEvent = transcriptLastEvent;
  const prevSeen = new Map<string, number>();
  // --tab (Nat 2026-12-06: "we should new tab and split pane in herdr! easy!"): no drawing of our own. One new herdr
  // tab, split into a grid (--cols, default 3; at most --max panes, default 6), one `purrbot peek <id> --follow` per
  // active session, each pane named after its folder. herdr does the layout, the panes stay live.
  if (flags.tab) {
    const me = String(process.argv[1]);
    const j = Bun.spawnSync([process.execPath, me, "active", "--json", "--minutes", String(mins)], { stdout: "pipe", stderr: "pipe" });
    const ses = (JSON.parse(j.stdout.toString()).sessions as { session: string; cwd: string }[]).filter((x) => x.session !== process.env.PURRBOT_SELF_SKIP);
    const list = ses.slice(0, Number(flags.max ?? 6));
    if (!list.length) die(`no transcript written in the last ${mins} min`, "look further back: --minutes 60");
    const ws = typeof flags.workspace === "string" ? flags.workspace : String(process.env.HERDR_PANE_ID ?? "").split(":")[0];
    if (!ws) usage("active --tab needs a herdr workspace: run it inside herdr, or pass --workspace <id>");
    const h = (args: string[]) => {
      const r = Bun.spawnSync(["herdr", ...args], { stdout: "pipe", stderr: "pipe" });
      if (r.exitCode !== 0) die(`herdr ${args.slice(0, 2).join(" ")}: ${r.stderr.toString().slice(0, 200)}`);
      try { return JSON.parse(r.stdout.toString()).result; } catch { return {}; } // pane run / rename print nothing
    };
    const cols = Math.max(1, Math.min(Number(flags.cols ?? 3), list.length)), rows = Math.ceil(list.length / cols);
    // --no-focus: the parser never gives `focus` the value false, so the old `!flags.focus` test could not fire
    const t = h(["tab", "create", "--workspace", ws, "--cwd", homedir(), "--label", "active", flags["no-focus"] ? "--no-focus" : "--focus"]);
    // columns first (each split takes an equal share of what is left), then rows inside each column
    const colTop: string[] = [t.root_pane.pane_id];
    for (let c = 1; c < cols; c++) colTop.push(h(["pane", "split", colTop[c - 1], "--direction", "right", "--ratio", String(1 / (cols - c + 1)), "--no-focus"]).pane.pane_id);
    const grid: string[][] = colTop.map((top) => [top]);
    for (let c = 0; c < cols; c++) {
      const inCol = list.filter((_, k) => k % cols === c).length;
      for (let r = 1; r < inCol; r++) grid[c].push(h(["pane", "split", grid[c][r - 1], "--direction", "down", "--ratio", String(1 / (inCol - r + 1)), "--no-focus"]).pane.pane_id);
    }
    const placed = list.map((x, k) => {
      const pane = grid[k % cols][Math.floor(k / cols)];
      const name = x.cwd.split("/").filter(Boolean).slice(-1)[0] ?? x.session.slice(0, 8);
      h(["pane", "rename", pane, `${name} ${x.session.slice(0, 8)}`]);
      h(["pane", "run", pane, `${PROG} peek ${x.session} --last 40 --follow`]);
      return { pane, session: x.session, name };
    });
    out({ ok: true, tab: t.tab.tab_id, cols, rows, panes: placed }, () => {
      console.log(`tab ${t.tab.tab_id} "active": ${placed.length} session${placed.length > 1 ? "s" : ""} in ${cols} x ${rows}${ses.length > placed.length ? ` (${ses.length - placed.length} more: --max)` : ""}`);
      placed.forEach((p) => console.log(`  ${p.pane.padEnd(8)} ${p.session.slice(0, 8)}  ${p.name}`));
    });
    process.exit(0);
  }
  // the newest few events of a transcript (oldest first), one line each: for the fluid --cols cards
  const recent = (lines: string[], k: number): { kind: string; text: string }[] => {
    const o: { kind: string; text: string }[] = [];
    for (let i = lines.length - 1; i >= 0 && o.length < k; i--) {
      let d: any;
      try { d = JSON.parse(lines[i]); } catch { continue; }
      const c = d.message?.content;
      if (d.type === "user" && typeof c === "string") o.push({ kind: "USER", text: c });
      else if (d.type === "user" && Array.isArray(c) && c[0]?.type === "tool_result") {
        const r = c[0].content; o.push({ kind: "<-", text: typeof r === "string" ? r : (r ?? []).map((y: any) => y.text ?? "").join(" ") });
      } else if (d.type === "assistant" && Array.isArray(c))
        for (const x of [...c].reverse()) {
          if (o.length >= k) break;
          if (x.type === "tool_use") o.push({ kind: "->", text: `${x.name} ${JSON.stringify(x.input)}` });
          else if (x.type === "text" && x.text.trim()) o.push({ kind: "SAY", text: x.text });
        }
    }
    return o.reverse().map((e) => ({ kind: e.kind, text: e.text.replace(/\s+/g, " ") }));
  };
  const draw = async () => {
    const t0 = Date.now(), cut = t0 - mins * 60_000;
    const rows: { id: string; f: string; m: number; size: number }[] = [];
    for (const d of fs.readdirSync(proj)) {
      let names: string[] = [];
      try { names = fs.readdirSync(join(proj, d)); } catch { continue; }
      for (const n of names) {
        if (!n.endsWith(".jsonl")) continue;
        try { const st = statSync(join(proj, d, n)); if (st.mtimeMs >= cut) rows.push({ id: n.slice(0, -6), f: join(proj, d, n), m: st.mtimeMs, size: st.size }); } catch {}
      }
    }
    rows.sort((a, b) => b.m - a.m);
    const live = await purr.herdr.agents().catch(() => [] as LiveAgent[]);
    const working = new Set(await purr.working().catch(() => [] as string[]));
    const all_ = rows.map((r) => {
      const tl = tail(r.f, r.size, flags.cols ? 256 * 1024 : 65536); // fluid cards list many events: read deeper
      const e = lastEvent(tl);
      const h = live.find((a) => a.sessionId === r.id);
      const writer = h ? `herdr ${h.hsession ?? ""} ${h.pane} ${h.status}` : working.has(r.id) ? "purrbot turn" : e.who === "sdk-cli" ? "headless (done?)" : "no pane";
      return { session: r.id, file: r.f, modified: new Date(r.m).toISOString(), ageSeconds: Math.round((t0 - r.m) / 1000), mb: +(r.size / 1e6).toFixed(1), writer, cwd: e.cwd ?? "", last: { kind: e.kind, text: e.text.replace(/\s+/g, " ").slice(0, 300) }, recent: recent(tl, 40) };
    });
    // a transcript with no prompt, tool or text yet (probes, sessions that only started) is noise: --all shows it
    const out = flags.all ? all_ : all_.filter((o) => o.last.kind);
    const hidden = all_.length - out.length;
    if (asJson) return console.log(JSON.stringify({ ok: true, now: new Date(t0).toISOString(), minutes: mins, sessions: out }, null, 2));
    const W = process.stdout.columns ?? (Number(process.env.COLUMNS) || 160);
    const lines = [`· now ${loc(t0)} · ${out.length} transcript${out.length === 1 ? "" : "s"} written in the last ${mins} min${hidden ? ` (+${hidden} empty, --all)` : ""} · scan ${Date.now() - t0} ms${flags.watch ? " · every 5 s, Ctrl-C to stop" : ""}`, ""];
    for (const o of out) {
      const age = ago(o.ageSeconds * 1000); // 42s 7m 3h 2d: 4 columns at most, so the rows stay straight
      const folder = o.cwd.replace(homedir(), "~").replace(/^\/opt\/Code\/github\.com\//, "");
      lines.push(`${loc(Date.parse(o.modified))} ${age.padStart(4)}  ${o.session.slice(0, 8)}  ${o.writer.padEnd(30).slice(0, 30)} ${folder}`.slice(0, W));
      lines.push(`${" ".repeat(16)}${o.last.kind.padEnd(4)} ${o.last.text}`.slice(0, W));
    }
    // --cols N: block cards in N columns with shared borders (Nat 2026-12-06: "block card", "3 cols"). A card whose
    // transcript moved since the last redraw is marked * in amber; the dot is green while its pane works.
    const want = Number(flags.cols ?? 0);
    if (want > 0) {
      const cols = Math.max(1, Math.min(want, Math.floor((W - 1) / 25))); // a narrow pane gets fewer columns, never a wrapped grid
      // fit: n columns exactly, Thai marks and wide characters measured (bin/cli/format.ts). Colours only when P is on
      const [A, G, D, B, R] = P.on ? ["\x1b[38;5;214m", "\x1b[38;5;78m", "\x1b[38;5;245m", "\x1b[1m", "\x1b[0m"] : ["", "", "", "", ""];
      const cell = Math.max(24, Math.floor((W - 1) / cols) - 1);
      lines[0] = fit(lines[0], W - 1).trimEnd();
      // fluid (Nat 2026-12-06: "can we fluid full?"): cards share the pane's height; the extra lines list the
      // session's newest events, one per line, newest at the bottom. Re-measured on every redraw (resize works).
      const nRows = Math.max(1, Math.ceil(out.length / cols));
      const H = process.stdout.rows ?? (Number(process.env.LINES) || 40);
      const L = Math.max(6, Math.floor((H - 3 - (nRows + 1)) / nRows));
      const evN = L - 4;
      const cards = out.map((o) => {
        const age = ago(o.ageSeconds * 1000);
        const changed = (prevSeen.get(o.session) ?? 0) < Date.parse(o.modified) && prevSeen.size > 0;
        const working = /working/.test(o.writer);
        const dot = working ? `${G}●${R}` : o.writer.startsWith("herdr") ? `${D}●${R}` : `${A}○${R}`;
        const name = o.cwd.split("/").filter(Boolean).slice(-1)[0] ?? "?";
        const head = fit(`${o.session.slice(0, 8)}${changed ? " *" : ""}`, cell - 3 - age.length - 1) + age + " ";
        const evs = (o as any).recent.slice(-evN) as { kind: string; text: string }[];
        const body = evs.map((x, i) => {
          const tag = x.kind === "->" ? `${A}->${R}` : x.kind === "<-" ? `${D}<-${R}` : x.kind === "USER" ? `${G}${B}U ${R}` : `${B}SY${R}`;
          return ` ${tag} ${i === evs.length - 1 ? "" : D}${fit(x.text, cell - 5)}${R} `;
        });
        while (body.length < evN) body.unshift(` ${fit("", cell - 1)}`);
        return [
          ` ${dot} ${(changed ? A : "") + head}${R}`,
          ` ${B}${fit(name, cell - 1)}${R}`,
          ` ${D}${fit(o.writer, cell - 1)}${R}`,
          ` ${D}${"·".repeat(cell - 2)}${R} `,
          ...body,
        ];
      });
      out.forEach((o) => prevSeen.set(o.session, Date.parse(o.modified)));
      const g: string[] = [lines[0], ""];
      const bar = (l: string, m: string, r: string, n: number) => l + Array(n).fill("─".repeat(cell)).join(m) + r;
      for (let i = 0; i < cards.length; i += cols) {
        const row = cards.slice(i, i + cols);
        while (row.length < cols) row.push(Array(L).fill(" ".repeat(cell)));
        g.push(i === 0 ? bar("┌", "┬", "┐", cols) : bar("├", "┼", "┤", cols));
        for (let k = 0; k < L; k++) g.push("│" + row.map((c) => c[k]).join("│") + "│");
      }
      if (cards.length) g.push(bar("└", "┴", "┘", cols));
      // one line always: a wrapped legend pushes the header off the top of a full-height grid
      const keys = `${A}->${R} tool  ${D}<-${R} result  ${B}SY${R} said  ${G}${B}U${R} prompt`;
      g.push(W >= 150
        ? `${A}*${R} changed since the last redraw   ${G}●${R} working   ${D}●${R} idle/done pane   ${A}○${R} no pane (headless)   ${keys}`
        : W >= 78 ? `${A}*${R} changed  ${G}●${R} working  ${D}●${R} idle  ${A}○${R} headless   ${keys}`
        : `${A}*${R} changed  ${G}●${R} working  ${D}●${R} idle  ${A}○${R} headless`);
      if (flags.watch) process.stdout.write("\x1b[3J\x1b[H\x1b[2J");
      return console.log(g.join("\n"));
    }
    if (flags.watch) process.stdout.write("\x1b[3J\x1b[H\x1b[2J"); // scrollback too: no old lines above the board
    console.log(lines.join("\n"));
  };
  await draw();
  if (flags.watch) while (true) { await Bun.sleep(5000); await draw(); }
} else if (cmd === "locate") {
  // locate (Nat 2026-12-10: "maw locate can use as lib to have purr locate?"): where `purrbot ask <ref>` would go, found
  // the way ask finds it (workspace bot, folder, maw-cli's registry, herdr panes, the ghq tree, the owner/remote check).
  // Nothing is sent.
  const ref = pos[1];
  if (flags.prefer !== undefined) {
    // --prefer saves the orgs that win when a name is in several (cli.json), then locates the name if one was given
    const prefer = parsePrefer(String(flags.prefer));
    if (!prefer) usage(`--prefer takes GitHub orgs, comma separated, or none: ${flags.prefer}`);
    const { prefer: _old, ...rest } = cfg();
    saveCfg(prefer.length ? { ...rest, prefer } : rest);
    console.error(prefer.length ? `prefer: ${prefer.join(", ")} first when a name matches oracles in several orgs (${CFG})` : `prefer: none, every match is listed again (${CFG})`);
    if (!ref) process.exit(0);
  }
  if (!ref) usage("locate needs a bot, a folder or an oracle");
  const { cwd, bot, ws, oracle } = await resolveBot(ref);
  const how = bot ? `workspace bot ${bot.name} (${ws?.id})` : oracle ? (oracle.via ?? "maw locate") : "folder";
  const remote = remoteName(cwd);
  if (asJson) console.log(JSON.stringify({ ref, cwd, how, oracle: oracle ? { name: oracle.name, org: oracle.org, repo: oracle.repo } : null, bot: bot ? { id: bot.id, name: bot.name, machine: (bot as { machine?: string }).machine ?? null } : null, remote }, null, 2));
  else console.log(`${oracle ? `${oracle.name}\t${oracle.org}/${oracle.repo}` : bot ? `${bot.name}\t-` : `${cwd.split("/").at(-1)}\t-`}\t${cwd}\t${how}`);
} else if (cmd === "peek") {
  // peek (Nat 2026-12-06: "can you peek his jsonl?" ... "make purrbot cli? check date time too"): what a session is
  // doing right now, read from its transcript, every line in LOCAL time (the jsonl stores UTC), with now and the file's
  // age on top so a stale session is obvious. Read only. A bot / folder / oracle peeks its live pane's session, else
  // its newest session.
  const ref = pos[1];
  if (!ref) usage("peek needs a session id, a bot, a folder or an oracle");
  const proj = join(homedir(), ".claude", "projects");
  let id = /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(ref) ? ref : "";
  let file = "";
  if (id) {
    for (const d of (await import("node:fs")).readdirSync(proj)) if (existsSync(join(proj, d, `${id}.jsonl`))) { file = join(proj, d, `${id}.jsonl`); break; }
  } else {
    const { cwd } = await resolveBot(ref);
    const live = (await purr.herdr.agents()).find((a) => a.cwd === cwd);
    const dir = claudeDir(cwd); // named the way Claude Code names it: by the folder's real path, a link resolved
    if (live && existsSync(join(dir, `${live.sessionId}.jsonl`))) id = live.sessionId;
    else {
      const fs = await import("node:fs");
      const newest = existsSync(dir) ? fs.readdirSync(dir).filter((n) => n.endsWith(".jsonl")).map((n) => ({ n, t: statSync(join(dir, n)).mtimeMs })).sort((a, b) => b.t - a.t)[0] : undefined;
      if (!newest) die(`no transcripts for ${cwd}`);
      id = newest.n.replace(/\.jsonl$/, "");
    }
    file = join(dir, `${id}.jsonl`);
  }
  if (!file || !existsSync(file)) die(`no transcript for session ${id} in ${proj.replace(homedir(), "~")}`, "peek reads this machine's transcripts: is the session on another machine? purrbot sessions lists the ones here");
  const loc = (iso: string) => {
    const d = new Date(iso);
    return isNaN(+d) ? "--:--:--" : `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}:${String(d.getSeconds()).padStart(2, "0")}`;
  };
  const one = (x: string, n: number) => x.replace(/\s+/g, " ").trim().slice(0, n);
  type Ev = { at: string; kind: string; text: string; who?: string };
  const parse = (line: string): Ev[] => {
    let d: any;
    try { d = JSON.parse(line); } catch { return []; }
    const at = d.timestamp ?? "", c = d.message?.content, who = d.entrypoint;
    if (d.type === "user") {
      if (typeof c === "string") return [{ at, kind: "USER", text: c, who }];
      return (Array.isArray(c) ? c : []).filter((x: any) => x.type === "tool_result").map((x: any) => ({
        at, kind: "<-", text: typeof x.content === "string" ? x.content : (x.content ?? []).map((y: any) => y.text ?? "").join(" "),
      }));
    }
    if (d.type === "assistant" && Array.isArray(c))
      return c.flatMap((x: any) => x.type === "tool_use" ? [{ at, kind: "->", text: `${x.name} ${JSON.stringify(x.input)}` }]
        : x.type === "text" && x.text.trim() ? [{ at, kind: "SAY", text: x.text }] : []);
    return [];
  };
  const read = () => readFileSync(file, "utf8").split("\n").filter(Boolean);
  const lines = read();
  let evs = lines.flatMap(parse);
  const since = typeof flags.since === "string" ? flags.since : "";
  if (since) {
    const hm = since.match(/^(\d{1,2}):(\d{2})$/);
    const i = hm
      ? evs.findIndex((e) => loc(e.at).slice(0, 5) >= `${hm[1].padStart(2, "0")}:${hm[2]}` && new Date(e.at).toDateString() === new Date().toDateString())
      : evs.map((e) => e.kind === "USER" && e.text.includes(since)).lastIndexOf(true);
    evs = i >= 0 ? evs.slice(i) : [];
  } else evs = evs.slice(-Number(flags.last ?? 25));
  const st = statSync(file);
  const now = new Date();
  const ageS = Math.round((now.getTime() - st.mtimeMs) / 1000);
  const tz = -now.getTimezoneOffset() / 60;
  if (asJson) {
    console.log(JSON.stringify({ ok: true, session: id, file, bytes: st.size, modified: new Date(st.mtimeMs).toISOString(), ageSeconds: ageS, now: now.toISOString(), events: evs }, null, 2));
  } else {
    const show = (e: Ev) => {
      const w = Math.max(40, (process.stdout.columns ?? 140) - 16);
      const tag = e.kind === "USER" ? `USER${e.who && e.who !== "cli" ? `(${e.who})` : ""}` : e.kind === "SAY" ? "SAY" : `  ${e.kind}`;
      console.log(`${loc(e.at)} ${tag.padEnd(5)} ${one(e.text, w - tag.length)}`);
    };
    console.log(`· session ${id} · ${(st.size / 1e6).toFixed(1)} MB · ${file.replace(homedir(), "~")}`);
    console.log(`· now ${loc(now.toISOString())} (UTC${tz >= 0 ? "+" : ""}${tz}) · last write ${loc(new Date(st.mtimeMs).toISOString())} (${ageS < 90 ? `${ageS} s` : `${Math.round(ageS / 60)} min`} ago) · times below are local`);
    evs.forEach(show);
    if (flags.follow) {
      let seen = lines.length;
      while (true) {
        await Bun.sleep(2000);
        const all = read();
        if (all.length > seen) { all.slice(seen).flatMap(parse).forEach(show); seen = all.length; }
      }
    }
  }
} else if (cmd === "herdr") {
  const live = await purr.herdr.agents();
  out(live, () => {
    if (!live.length) return none("no live Claude Code panes in herdr", "open a session in one: purrbot summon <session-id>");
    printTable(
      live.map((a) => [a.hsession ?? "", a.pane, a.status === "working" ? P.cyan(a.status) : a.status, a.sessionId, P.dim((a.cwd ?? "").replace(homedir(), "~"))]),
      { head: ["herdr", "pane", "status", "session", "folder"] },
    );
  });
} else if (cmd === "move") {
  let ids = pos.slice(1);
  if (flags.bot && flags.bot !== true) {
    const want = String(flags.bot);
    const live = await purr.herdr.agents();
    ids = live.filter((a) => (a.cwd ?? "").includes(want) && a.status !== "working").map((a) => a.sessionId);
    if (!ids.length) die(`no idle herdr panes under "${want}"`, "purrbot herdr lists the live panes");
  }
  if (!ids.length) usage("move needs session ids, or --bot <folder-or-oracle>");
  const r = await purr.herdr.move({ sessionIds: ids, workspace: wsId() });
  out(r, () => {
    r.moved.forEach((m) => console.log(`moved   ${m.sessionId}  (closed ${m.hsession} ${m.pane})`));
    r.filed.forEach((f) => console.log(`filed   ${f.sessionId}  under ${f.name} in ${f.workspace}`));
    r.skipped.forEach((s) => console.log(`skipped ${s.sessionId}  ${s.reason}`));
  });
} else if (cmd === "file") {
  if (!pos[1]) usage("file needs a session id");
  const r = await purr.sessions.file(pos[1], { workspace: wsId() });
  out(r, () => console.log(`filed under ${r.name} in ${r.workspace}`));
} else if (cmd === "brain") {
  const build = pos[1] === "build";
  const ref = build ? pos[2] : pos[1];
  if (!ref) usage(build ? "brain build needs a bot or a folder" : "brain needs a bot or a folder");
  const { cwd, bot, ws } = await resolveBot(ref);
  if (!build) {
    const st = await purr.brain.status(cwd);
    out(st, () => console.log(st.here === false ? "folder is on another machine" : st.built ? `${st.points} memories · built ${st.builtAt} · recall ${st.on ? "on" : "off"}` : `not built ${P.dim(`· build it: purrbot brain build ${ref}`)}`));
  } else {
    for await (const e of purr.brain.build({ cwd, name: bot?.name ?? ref, title: bot?.title, model: bot?.model, workspace: ws?.id })) {
      if (asJson) console.log(JSON.stringify(e));
      else if (e.type === "log") console.log(e.line);
      else if (e.type === "done") console.log(`\n· brain ready: ${e.status.points} memories in ${e.status.seconds} s`);
      else if (e.type === "error") die(e.message);
    }
  }
} else if (cmd === "recall") {
  if (!pos[1] || !pos[2]) usage("recall needs a bot (or folder) and a question");
  const { cwd } = await resolveBot(pos[1]);
  // no brain yet: say so, instead of the search's own error (it was "maw: unknown command brain" on a fresh box)
  const st = await purr.brain.status(cwd);
  if (st.here !== false && !st.built) die(`${pos[1]} has no brain yet: nothing to recall`, `build it first: purrbot brain build ${pos[1]}`);
  const r = await purr.brain.search({ cwd, q: pos.slice(2).join(" ") });
  out(r, () => {
    console.log(`· ${r.hits.length} notes in ${r.ms} ms`);
    r.hits.forEach((h) => console.log(`\n## ${h.where} (${h.score.toFixed(2)})\n${h.text}`));
  });
} else if (cmd === "tree") {
  if (!pos[1]) usage("tree needs a bot");
  if (wsId() === "local") usage("tree works on a team bot: add --ws <id>, or pick a team with purrbot ws use <id>");
  const { bot, ws } = await resolveBot(pos[1]);
  if (!bot || !ws) die(`no bot "${pos[1]}" in workspace ${wsId()}`, `purrbot bots --ws ${wsId()} lists them`);
  const t = await purr.orchestra.tree(ws.id, bot.id);
  out(t, () => console.log(`main: ${t.main ?? "(none yet)"}\n\n${t.report}`));
} else if (cmd === "sync") {
  if (!pos[1]) usage("sync needs a bot");
  if (wsId() === "local") usage("sync works on a team bot: add --ws <id>, or pick a team with purrbot ws use <id>");
  const { bot, ws } = await resolveBot(pos[1]);
  if (!bot || !ws) die(`no bot "${pos[1]}" in workspace ${wsId()}`, `purrbot bots --ws ${wsId()} lists them`);
  type S = { id: string; main: string | null; reports: { session: string; branch: string | null; via: string; where: { machine: string; herdr?: string; pane?: string }; text: string | null; at: number | null }[]; delivered: null | { to?: string; error?: string } };
  let s: S = await purr.orchestra.sync({ ws: ws.id, bot: bot.id, ask: typeof flags.ask === "string" ? flags.ask : undefined, minutes: flags.minutes ? Number(flags.minutes) : undefined });
  if (!asJson) console.log(`· sync ${s.id} → ${s.reports.length} worktree sessions of ${bot.name}, main ${s.main?.slice(0, 8) ?? "(none)"}`);
  const shown = new Set<string>();
  const show = () => {
    for (const r of s.reports)
      if (r.at !== null && !shown.has(r.session)) {
        shown.add(r.session);
        if (!asJson) console.log(`\n✓ ${r.branch ?? r.session.slice(0, 8)}  [${r.via} · ${r.where.machine}${r.where.herdr ? ` herdr ${r.where.herdr} ${r.where.pane}` : ""}]\n  ${(r.text ?? "").replace(/\s+/g, " ").slice(0, 400)}`);
      }
  };
  show();
  while (!flags["no-wait"] && !s.delivered) {
    await new Promise((r) => setTimeout(r, 2000));
    s = await purr.orchestra.syncState(s.id);
    show();
  }
  out(s, () => console.log(s.delivered ? `\n→ ${"to" in s.delivered && s.delivered.to ? `delivered to ${s.delivered.to}` : `not delivered: ${s.delivered.error}`}` : `\n(not waiting) purrbot sync status: ${BASE}/api/orchestra/sync/${s.id}`));
} else if (cmd === "send") {
  if (!pos[1] || !pos[2]) usage(`${typed} needs a bot and a text`);
  const ws = wsId();
  // who am I: a purrbot turn (reply comes back to my session) or a herdr pane (typed into it)
  const replyTo = flags["no-reply"]
    ? undefined
    : process.env.PURRBOT_TURN
    ? { turn: process.env.PURRBOT_TURN }
    : process.env.HERDR_PANE_ID
      ? { pane: process.env.HERDR_PANE_ID, hsession: process.env.HERDR_SESSION || undefined }
      : undefined;
  const r = await purr.orchestra.send({
    ws,
    bot: pos[1],
    to: typeof flags.to === "string" ? flags.to : "main",
    text: pos.slice(2).join(" "),
    replyTo,
    from: process.env.PURRBOT_BOT_NAME || undefined,
  });
  out(r, () => {
    console.log(`sent to ${pos[1]}${replyTo ? ` · the answer comes back ${"turn" in replyTo ? "to this session as a new turn, after this turn ends" : `into pane ${replyTo.pane}`}` : " · no reply address (not in a purrbot turn or a herdr pane)"}`);
    for (const x of r.sent) console.log(`  ${x.how === "busy" || x.how === "error" ? "✕" : "✓"} ${x.branch ?? (x.session ? x.session.slice(0, 8) : "new session")} · ${x.how}${x.note ? ` · ${x.note}` : ""}`);
  });
} else if (cmd === "reply") {
  if (!pos[1] || !pos[2]) usage("reply needs a session and a text");
  await purr.orchestra.reply({ session: pos[1], text: pos.slice(2).join(" ") });
  out({ ok: true }, () => console.log("reply queued: it lands in that session as soon as it is free"));
} else if (cmd === "report") {
  if (!pos[1] || !pos[2] || !pos[3]) usage("report needs a sync id, a session and a text");
  const r = await purr.orchestra.report(pos[1], { session: pos[2], text: pos.slice(3).join(" ") });
  out(r, () => console.log(`reported · ${r.waiting} still waiting${r.delivered ? " · sent to main" : ""}`));
} else if (cmd === "open") {
  // a session id is checked like wake/sleep/keep: a typo is a usage error, not a link to a page that finds nothing
  if (pos[1] && !/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(pos[1])) usage(`"${pos[1]}" is not a session id (8-4-4-4-12 hex, as purrbot sessions prints)`);
  const url = pos[1] ? `${BASE}/#/s/${pos[1]}` : `${BASE}/`;
  out({ url }, () => console.log(url));
} else usage(`unknown command "${cmd}"`, null);
