#!/usr/bin/env bun
// purrbot CLI: drive the local purrbot server from a terminal (or from another agent).
// It only calls the server's HTTP API (http://127.0.0.1:4747 by default, PURRBOT_URL to change).
//
//   purrbot status
//   purrbot pair [--new]                the phone link + QR (tailnet HTTPS via tailscale serve); --new unpairs every device
//   purrbot ws [ls] | ws new <name> | ws use <id> | ws show [id]
//   purrbot bots [--ws <id>]
//   purrbot add <folder> [--ws <id>] [--title "..."]
//   purrbot sessions [--ws <id>] [--limit 20]
//   purrbot ask <bot-id|folder|oracle> "<message>" [--ws <id>] [--session <id>|--resume] [--model <m>] [--edits|--skip|--ask] [--json]
//                                      oracle = any name `maw locate` knows (mycelium, laris-co/drdo-oracle)
//                                      --where: the reply ends with WHERE machine/folder/worktree/branch/session
//                                      (on by default for an oracle found through maw; --no-where turns it off)
//   purrbot talk <bot|folder|oracle> "<message>" [--wait] [--minutes 10] [--new]
//                                      = ask --live: an agent already open in herdr in that folder gets the message
//                                      typed into its pane (maw hey), with your pane as the reply address; none open
//                                      -> an ad-hoc ask as above. Busy -> ad-hoc too, unless --wait (until idle).
//                                      --wait also waits for the answer (read from its transcript) and prints it.
//                                      --new: always ad-hoc. Prints where it went: herdr session, pane, session id
//                                      ad hoc, talk CONTINUES its last session in that folder (remembered in cli.json)
//                                      on the warm pool engine: ~2 s a turn after the first; --new starts a fresh one
//                                      --dry: print the plan (target, herdr check, session, engine, model) and stop
//                                      one claude -p turn, nothing opened; prints session id, file path, what ran
//                                      --zai (Z.ai GLM) | --auth server|token:<n>|provider:<id> · --engine cli|pool|oneshot
//                                       permission: the folder's own choice unless a flag says otherwise
//   purrbot chat <bot|folder|oracle> [--new]   a terminal chat: continues the talk session on the warm pool engine,
//                                       replies stream; /new /where /hey <text> /session /json /quit, Ctrl-C stops a reply
//   --trace  under the hood as it happens: thinking, each tool (-> input, <- result + time), recall, cost
//   --debug  --trace plus the server's own log of the turn: hooks, tools + MCP at init, the claude command that ran,
//            rate limit, tokens in/cache/out and cost (--debug raw: every server line whole)
//   output: normal = the reply on stdout, the plan and facts on stderr
//           --json   = ONE object at the end: ok, mode (adhoc|live), target, how, session, engine, model, reply,
//                      where {checked, reported}, ms, turns, ran, file, steps (thinking + every tool call with input,
//                      result, time), costUsd (errors: {ok:false, error}); --verbose keeps stderr
//           --ndjson = every server event as it streams (the old --json of ask)
//   purrbot discord <oracle|folder> [--token-pass discord/<repo>-token] [--state ~/.claude/channels/<repo>] [--dry] [--allow-all]
//                                       --allow-all (or --skip): Skip all (bypassPermissions) for a one-time wake, but
//                                       only when the writer is a trusted human (access.json top-level allowFrom);
//                                       anyone else a room lets in gets the folder's own permission mode
//                                       the oracle's Discord bot, answered by the purrbot engine (no claude --channels
//                                       session): the gateway runs here, each allowed message is one turn in the oracle's
//                                       folder on the pool engine, one continuing session per chat (thread/channel/DM).
//                                       Who may talk: the channel plugin's access.json (dmPolicy, allowFrom, groups,
//                                       guilds, requireMention). Bot key from pass, never printed. Run it in a herdr pane.
//                                       Like talk: the oracle open + idle in herdr gets the message typed into its pane
//                                       (maw hey) and its answer, read from that session's transcript, goes back to
//                                       Discord; nothing open or busy -> a one-time wake (ad hoc). --adhoc: always wake.
//                                       --stateless: always wake AND forget: a new session per message, no pane
//                                       Like the sbs channel: threadOnMention (a tag opens a thread, follow-ups need no
//                                       tag, one session per thread), "!here [30m|2h]" / "!lock" (answer untagged in a
//                                       room until idle), access.local.json (this machine only; deny: true = silent).
//                                       In Discord: "!new" starts a fresh session for that chat, "!where" says where it runs
//                                       "!stay" (trusted only) opens the chat's session in a herdr pane (long run, live,
//                                       woken again after a restart);
//                                       "!sleep" closes it again: back to one-time wakes, same session
//   purrbot summon <session-id> [--hsession <s>] [--show]   the same session into a persistent herdr pane
//   purrbot release <session-id>       close the herdr pane holding it (refused while it works)
//   purrbot wake <session-id> [--quiet <min>]   long run: awake in herdr, woken again after a restart (--quiet: it
//                                       falls asleep after that many quiet minutes). wake <bot> = one turn, as before
//   purrbot sleep <session-id> [--short] ad hoc again: its herdr pane closes, each message wakes it for one turn
//                                       (--short: stays warm 5 min after each answer)
//   purrbot keep [<session-id> <adhoc|short|longrun|default>]   every session's Sleep choice, or set one
//   purrbot stop <session-id|bot>      a session, or every running turn of a bot
//   purrbot hey <bot> "<msg>" | wake <bot> [--prompt "..."] | serve      maw's verbs (send --no-reply / ask / status)
//   purrbot herdr                       live Claude Code panes in every herdr session
//   purrbot active [--minutes 15] [--cols 3] [--watch] [--all] [--json]
//   purrbot active --tab [--cols 3] [--max 6] [--minutes 15]   a new herdr tab: one peek --follow pane per active session   every transcript being written now: who writes it, newest line
//   purrbot peek <session|bot|folder> [--last 25] [--since "<prompt text>"|HH:MM] [--follow] [--json]
//                                       what a session is doing, from its transcript, in local time (read only)
//   purrbot move <session-id...> [--ws <id>] | move --bot <folder-or-oracle> [--ws <id>]
//   purrbot file <session-id> [--ws <id>]
//   purrbot brain <bot-id|folder> [--ws <id>]          status
//   purrbot brain build <bot-id|folder> [--ws <id>]    streams the build log
//   purrbot recall <bot-id|folder> "<question>" [--ws <id>]
//   purrbot open [session-id]          prints the page URL
//   purrbot tree <bot> [--ws <id>]                     main + worktree sessions: branch, git, who is writing
//   purrbot sync <bot> [--ask "..."] [--minutes 6] [--no-wait]
//                                       ask every worktree session, collect the reports, hand them to main
//   purrbot report <sync-id> <session> "<text>"        a live worktree agent answers a sync (it is told to)
//   purrbot send <bot> "<text>" [--to main|all|<session>] [--ws <id>]
//                                       ask another bot through the hub; the answer comes back to whoever ran this:
//                                       inside a purrbot turn ($PURRBOT_TURN) as a new turn in that session,
//                                       inside a herdr pane ($HERDR_PANE_ID) typed into the pane
//                                       --no-reply: a report, the receiver's answer is not sent back
//   purrbot reply <session> "<text>"   a live bot answers a session that asked it
//   purrbot task <bot> "<title>" [--detail "..."] [--later] [--by <name>]
//                                       give a bot a task: it runs now (one turn, fresh session) unless --later
//   purrbot tasks [--ws <id>]          the task board: status, bot, result
//   purrbot rooms [--ws <id>]          group and one-to-one rooms
//   purrbot room new <bot>[,<bot>...] [--name "..."]   make a room
//   purrbot room <room-id> "<text>" [--from <bot>]     say something in a room (a bot posts --from itself)
//   purrbot data                       what purrbot keeps: what, where, how many files, how big
//   purrbot data export [file]         all of it (not the transcripts) as one JSON file; default ./purrbot-data-<date>.json
//
// The workspace for --ws defaults to the one set with `purrbot ws use` (~/.config/purrbot/cli.json),
// else "local" (This computer).
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pairQrText, servedBase } from "../pair";

const BASE = (process.env.PURRBOT_URL ?? "http://127.0.0.1:4747").replace(/\/+$/, "");
const CFG = join(homedir(), ".config", "purrbot", "cli.json");
const cfg = (): { workspace?: string; talk?: Record<string, string> } => {
  try {
    return JSON.parse(readFileSync(CFG, "utf8"));
  } catch {
    return {};
  }
};

// args: positionals + --flags (a flag followed by a non-flag takes it as its value)
const argv = process.argv.slice(2);
const pos: string[] = [];
const flags: Record<string, string | true> = {};
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a.startsWith("--")) {
    const [k, v] = a.slice(2).split("=", 2);
    flags[k] = v ?? (argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[++i] : true);
  } else pos.push(a);
}
const wsId = () => String(flags.ws ?? cfg().workspace ?? "local");
const asJson = Boolean(flags.json);

async function api<T = unknown>(path: string, body?: unknown, method?: string, base = BASE): Promise<T> {
  const r = await fetch(base + path, {
    method: method ?? (body === undefined ? "GET" : "POST"),
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).catch(() => null);
  if (!r) die(`purrbot server is not answering at ${BASE} (start it: bun server.ts)`);
  const text = await r.text();
  let data: unknown = text;
  try {
    data = JSON.parse(text);
  } catch {}
  if (!r.ok) die((data as { error?: string })?.error ?? `HTTP ${r.status}`);
  return data as T;
}

async function* ndjson(path: string, body: unknown, base = BASE, signal?: AbortSignal) {
  const r = await fetch(base + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal }).catch(() => null);
  if (!r && signal?.aborted) return;
  if (!r) die(`purrbot server is not answering at ${base}`);
  if (!r.ok || !r.body) die(((await r.json().catch(() => ({}))) as { error?: string }).error ?? `HTTP ${r.status}`);
  const dec = new TextDecoder();
  let buf = "";
  for await (const chunk of r.body as unknown as AsyncIterable<Uint8Array>) {
    buf += dec.decode(chunk, { stream: true });
    const lines = buf.split("\n");
    buf = lines.pop() ?? "";
    for (const l of lines) if (l.trim()) yield JSON.parse(l) as Record<string, any>;
  }
}

// a long-running body (purrbot discord) must outlive one failed call: there die() throws, and the message handler
// answers with the error instead of the process exiting (the server restarting killed the bridge, 2026-12-05)
let keepAlive = false;
// like api(), but an error comes back as { error } instead of ending the process (the Discord bridge must live on)
async function soft<T extends { error?: string }>(path: string, body?: unknown): Promise<T> {
  try {
    const r = await fetch(BASE + path, {
      method: body === undefined ? "GET" : "POST",
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await r.text();
    let d: any;
    try { d = JSON.parse(text); } catch { d = { error: text.slice(0, 200) }; }
    return (r.ok ? d : { ...d, error: d?.error ?? `HTTP ${r.status}` }) as T;
  } catch (e) {
    return { error: `purrbot server not answering at ${BASE}: ${(e as Error).message}` } as T;
  }
}
function die(msg: string): never {
  if (keepAlive) throw new Error(msg);
  // --json: a script reads stdout, so the failure is a JSON object there too
  if (asJson) console.log(JSON.stringify({ ok: false, error: msg }, null, 2));
  console.error(`purrbot: ${msg}`);
  process.exit(1);
}
// progress and plan lines (stderr). --json is quiet unless --verbose: the final object carries the same facts
const note = (s: string) => {
  if (!asJson || flags.verbose) process.stderr.write(s);
};
const out = (v: unknown, pretty: () => void) => (asJson ? console.log(JSON.stringify(v, null, 2)) : pretty());

type WsBot = { id: string; name: string; title?: string; cwd: string; model?: string; token?: string; soul?: string; aliases?: string[] };
type Workspace = { id: string; name: string; bots: WsBot[] };

// A bot is named by its id in the workspace, given as a folder path, or named as an oracle maw knows
// (`maw locate`: "mycelium", "laris-co/drdo-oracle"; an ambiguous short name prints maw's choices).
type Oracle = { name: string; org: string; repo: string; local_path: string; via?: string };
// maw locate only knows registered oracles: one budded later, or living in another herdr session (viral, nsm...), is
// missed ("praedaeng not found in 312 registered", 2026-12-05). Fallback: the agents open in herdr (every session),
// then the ghq tree, matched on the folder name without "-oracle" and without separators ("sai samorn" =
// sai-samorn-oracle). Two or more matches -> say which, never guess.
const squash = (x: string) => x.toLowerCase().replace(/-oracle$/, "").replace(/[^a-z0-9]/g, "");
// live herdr agents a name points at by what a person sees: the herdr workspace label ("homekeeper-oracle") or the
// agent's own name. Homekeeper runs in laris-co/homelab under a workspace named homekeeper-oracle, so neither maw
// locate (homekeeper-oracle checkout, nothing open there) nor the folder name found it (Nat 2026-12-06)
async function liveByLabel(ref: string): Promise<LiveAgent[]> {
  const want = squash(ref.split("/").pop() ?? ref);
  if (!want) return [];
  const all = await api<LiveAgent[]>("/api/herdr").catch(() => [] as LiveAgent[]);
  return all.filter((a) => a.cwd && [a.workspace, a.name].some((n) => n && squash(n) === want));
}
async function findByName(ref: string): Promise<Oracle | null> {
  const want = squash(ref.split("/").pop() ?? ref);
  if (!want) return null;
  const asOracle = (path: string, via: string): Oracle => {
    const parts = path.split("/");
    return { name: parts.at(-1)!.replace(/-oracle$/, ""), org: parts.at(-2) ?? "", repo: parts.at(-1)!, local_path: path, via };
  };
  const live = (await api<LiveAgent[]>("/api/herdr").catch(() => [] as LiveAgent[])).filter((a) => a.cwd && squash(a.cwd.split("/").pop()!) === want);
  const liveDirs = [...new Set(live.map((a) => a.cwd!))];
  if (liveDirs.length === 1) return asOracle(liveDirs[0], `found open in herdr ${live[0].hsession} ${live[0].pane}`);
  if (liveDirs.length > 1) die(`"${ref}" matches several folders open in herdr: ${liveDirs.join(", ")}: give the path`);
  const byLabel = await liveByLabel(ref);
  const labelDirs = [...new Set(byLabel.map((a) => a.cwd!))];
  if (labelDirs.length === 1) return asOracle(labelDirs[0], `found open in herdr ${byLabel[0].hsession} ${byLabel[0].pane} (workspace ${byLabel[0].workspace ?? byLabel[0].name})`);
  const g = Bun.spawnSync(["ghq", "list", "-p"], { stdout: "pipe", stderr: "ignore" });
  const dirs = g.stdout.toString().split("\n").filter((d) => d && squash(d.split("/").pop()!) === want);
  if (dirs.length === 1) return asOracle(dirs[0], "found in the ghq tree");
  if (dirs.length > 1) die(`"${ref}" matches several repos: ${dirs.join(", ")}: give the path`);
  return null;
}

async function resolveBot(ref: string): Promise<{ cwd: string; bot?: WsBot; ws?: Workspace; oracle?: Oracle }> {
  const id = wsId();
  if (id !== "local") {
    const ws = await api<Workspace>(`/api/workspaces/${id}`);
    const low = ref.toLowerCase();
    const bot = ws.bots.find((b) => b.id === ref || b.cwd === resolve(ref) || [b.name, ...(b.aliases ?? [])].some((n) => n.toLowerCase() === low || n.toLowerCase().replace(/ oracle$/, "") === low));
    if (bot) return { cwd: bot.cwd, bot, ws };
  }
  // an explicit path (/, ./, ../, ~) is a folder; a bare name is an oracle first, then a folder here. Folder-first sent
  // "talk neo" run from /opt/tmp into /opt/tmp/neo, a scratch folder, not neo-oracle (2026-12-05)
  const explicit = /^(\/|\.{1,2}(\/|$)|~(\/|$))/.test(ref);
  const p = resolve(ref.replace(/^~(?=\/|$)/, homedir()));
  if (explicit) {
    if (existsSync(p)) return { cwd: p };
    die(`no such folder: ${p}`);
  }
  const oracle = mawLocate(ref);
  if (oracle) {
    // maw's checkout has nothing open, but a herdr workspace with that name runs the oracle in another folder: use it
    const all = await api<LiveAgent[]>("/api/herdr").catch(() => [] as LiveAgent[]);
    if (!all.some((a) => a.cwd === oracle.local_path)) {
      const byLabel = await liveByLabel(ref);
      const dirs = [...new Set(byLabel.map((a) => a.cwd!))];
      if (dirs.length === 1) return { cwd: dirs[0], oracle: { ...oracle, local_path: dirs[0], via: `maw locate, but open in herdr ${byLabel[0].hsession} ${byLabel[0].pane} (workspace ${byLabel[0].workspace ?? byLabel[0].name})` } };
    }
    return { cwd: oracle.local_path, oracle };
  }
  if (existsSync(p)) return { cwd: p };
  const found = await findByName(ref);
  if (found) return { cwd: found.local_path, oracle: found };
  die(`no bot "${ref}" in workspace ${id}, no such folder, maw does not know it, and no herdr pane or ghq repo matches`);
}

// maw's registry of oracles. null when maw is missing or the name is unknown; dies on an ambiguous name
// (maw lists the full names to pick from) or when the oracle has no checkout on this machine.
function mawLocate(ref: string): Oracle | null {
  if (!Bun.which("maw") || /^[.~\/]/.test(ref)) return null;
  const r = Bun.spawnSync(["maw", "locate", ref, "--json", "--no-remote"], { stdout: "pipe", stderr: "pipe", timeout: 8000 });
  const err = (r.stderr.toString() + r.stdout.toString()).trim();
  if (/matches \d+ oracles/.test(err)) die(err.replace(/^maw: /, ""));
  if (r.exitCode !== 0) return null;
  let o: Oracle;
  try {
    o = JSON.parse(r.stdout.toString());
  } catch {
    return null;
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

// talk memory key: the machine the session lives on (a peer bot's sessions are on that peer), then the folder
const base0 = (bot?: { machine?: string }) => bot?.machine ?? "local";

type LiveAgent = { sessionId: string; pane: string; hsession: string; status: string; cwd?: string; title?: string; name?: string; workspace?: string };
const IDLE = new Set(["idle", "done"]);
// talk: find the agent open in herdr in this folder; idle -> type the message into its pane and say where it went.
// none open, or busy without --wait -> null, and the caller asks ad hoc.
type LiveSent = { mode: "live"; sent: boolean; herdr: string; pane: string; session: string; status: string; replyTo: string | null; where: Where };
async function talkLive(cwd: string, text: string, askWhere: boolean, name: string): Promise<LiveSent | null> {
  const here = (await api<LiveAgent[]>("/api/herdr")).filter((a) => a.cwd === cwd);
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
      a = (await api<LiveAgent[]>("/api/herdr")).filter((x) => x.cwd === cwd).find((x) => IDLE.has(x.status));
    }
  }
  if (!a) {
    note(`· busy in herdr ${here.map((x) => `${x.hsession} ${x.pane} (${x.status})`).join(", ")}: asking ad hoc instead (--wait to wait for it)\n`);
    return null;
  }
  // the reply address: my herdr pane (maw hey style), else a purrbot turn; with neither, the answer stays in its pane
  // only a pane with an agent in it can take "herdr agent prompt": a plain shell pane (a script, a human's terminal)
  // would get the answer typed in as a command (proof run 2026-12-05, wQR:p3), so it is no reply address
  const mine = process.env.HERDR_PANE_ID;
  const me = mine && (await api<LiveAgent[]>("/api/herdr")).some((x) => x.pane === mine && x.hsession === (process.env.HERDR_SESSION || x.hsession)) ? mine : undefined;
  const from = process.env.PURRBOT_BOT_NAME || (me ? `${process.env.HERDR_SESSION ?? "default"} ${me}` : "purrbot CLI");
  const back = me
    ? `\nAnswer back with: herdr${process.env.HERDR_SESSION ? ` --session ${process.env.HERDR_SESSION}` : ""} agent prompt ${me} "[reply from ${name}] <your answer>"`
    : "";
  const where = askWhere ? WHERE_ASK.replace("End your reply", "End your answer") : "";
  const w = whereOf(cwd);
  const res: LiveSent = { mode: "live", sent: false, herdr: a.hsession, pane: a.pane, session: a.sessionId, status: a.status, replyTo: me ?? null, where: w };
  if (flags.dry) {
    note(`· plan: open + ${a.status} in herdr ${a.hsession} ${a.pane} (session ${a.sessionId}) -> would type into that pane; reply address ${me ?? "none"}\n· dry run: nothing sent\n`);
    return res;
  }
  const r = await api<{ sent?: boolean; to?: string }>(`/api/sessions/${a.sessionId}/send`, { text: `[from ${from}] ${text}${back}${where}` });
  res.sent = r.sent !== false;
  if (!asJson) console.log(`sent into ${a.hsession} ${a.pane} (${r.to ?? "herdr"}) · ${me ? `the answer comes back into pane ${me}` : "no reply address: read it with herdr pane read " + a.pane}`);
  note(`· where (checked): machine=${w.machine} folder=${w.folder} worktree=${w.worktree} branch=${w.branch} herdr=${a.hsession} pane=${a.pane} session=${a.sessionId}\n`);
  return res;
}

// the answer of a live herdr session to what talkLive just typed in: read from its transcript (the jsonl grows as it
// works), done when the pane is idle again and the last thing written is assistant text. Tool calls are reported on
// the way. Up to --minutes (default 10).
async function liveAnswer(cwd: string, live: LiveSent, marker: string, onTool: (name: string) => void): Promise<{ text: string; ms: number }> {
  const file = join(homedir(), ".claude", "projects", cwd.replace(/[^a-zA-Z0-9]/g, "-"), `${live.session}.jsonl`);
  const { statSync, openSync, readSync, closeSync } = await import("node:fs");
  const size = () => (existsSync(file) ? statSync(file).size : 0);
  // talkLive sent already: the offset is a moment late, so step back to our own user line (it starts with "[from ")
  let off = Math.max(0, size() - 200_000);
  const t0 = Date.now();
  const until = t0 + Number(flags.minutes ?? 10) * 60_000;
  let text = "";
  let started = false;
  let locked = false; // the answer is final: what came after it belongs to another turn
  let quiet = 0;
  const seenTools = new Set<string>();
  while (Date.now() < until) {
    await Bun.sleep(2000);
    const end = size();
    let lines: string[] = [];
    if (end > off) {
      const fd = openSync(file, "r");
      const buf = Buffer.alloc(end - off);
      readSync(fd, buf, 0, buf.length, off);
      closeSync(fd);
      const chunk = buf.toString("utf8");
      const cut = chunk.lastIndexOf("\n");
      if (cut >= 0) (lines = chunk.slice(0, cut).split("\n")), (off += Buffer.byteLength(chunk.slice(0, cut + 1)));
    }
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
      if (e.type === "user" && (typeof content === "string" ? has(content) : Array.isArray(content) && content.some((b: any) => b.type === "text" && has(b.text)))) {
        (started = true), (text = ""), (locked = false);
        continue;
      }
      if (!started) continue;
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
        if (b.type === "text" && b.text?.trim()) text = b.text.trim();
      }
    }
    if (locked) break; // answered; the agent went on into another turn (a hook), no need to wait for it
    const st = (await api<LiveAgent[]>("/api/herdr")).find((a) => a.pane === live.pane && a.hsession === live.herdr);
    if (!st) break; // the pane closed
    // done: idle again after it started on our message, with an answer written; two quiet polls in a row
    if (started && IDLE.has(st.status) && text) {
      if (++quiet >= 2) break;
    } else quiet = 0;
  }
  return { text, ms: Date.now() - t0 };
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
  "branch=<git branch --show-current> session=<your Claude Code session id: $PURRBOT_SESSION if set, else the newest .jsonl name in ~/.claude/projects/<this folder with / as ->/, without .jsonl>";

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
type Target = { ref: string; cwd: string; bot?: WsBot & { machine?: string }; ws?: Workspace; oracle?: Oracle; kind: string; name: string; askWhere: boolean; remote: boolean; permissionMode?: string };
async function target(ref: string): Promise<Target> {
  const { cwd, bot, ws, oracle } = await resolveBot(ref);
  const b = bot as (WsBot & { machine?: string }) | undefined;
  const kind = bot ? "workspace bot" : oracle ? "oracle" : "folder";
  // plan lines: every decision this command makes, so a surprising target, session or engine can be seen (--dry stops
  // before anything is sent)
  note(`· plan: "${ref}" -> ${bot ? `workspace bot ${bot.name} (${ws?.id})` : oracle ? `oracle ${oracle.org}/${oracle.repo} (${oracle.via ?? "maw locate"})` : "folder"} -> ${cwd}${b?.machine ? ` on ${b.machine}` : ""}\n`);
  // a bot on a peer: only this machine's herdr is seen, so it goes the ad-hoc way
  const remote = b?.machine ? !(await api<{ local: boolean }>(`/api/peer?machine=${encodeURIComponent(b.machine)}`)).local : false;
  return { ref, cwd, bot: b, ws, oracle, kind, name: bot?.name ?? oracle?.name ?? ref, askWhere: !flags["no-where"] && (Boolean(flags.where) || Boolean(oracle)), remote };
}

type Pick = { sessionId?: string; how: string };
async function pickSession(t: Target): Promise<Pick> {
  const { cwd, bot } = t;
  // --resume: carry on the bot's newest conversation without opening anything; never one a herdr pane is writing
  let sessionId = typeof flags.session === "string" ? flags.session : undefined;
  let how = sessionId ? "resume (--session)" : "new session";
  if (flags.resume && !sessionId) {
    const all = await api<{ sessionId: string; cwd?: string; lastModified: number }[]>("/api/sessions?limit=500");
    sessionId = all.filter((x) => x.cwd === cwd).sort((a, b) => b.lastModified - a.lastModified)[0]?.sessionId;
    if (!sessionId) die(`no session yet in ${cwd}: drop --resume to start one`);
    how = "resume newest (--resume)";
  }
  // talk/chat continue the session used last time in this folder (one conversation, warm in the pool), unless --new
  if (flags.live && !sessionId && !flags.new && !flags.fresh) {
    const last = cfg().talk?.[`${base0(bot)}|${cwd}`];
    const file = last && join(homedir(), ".claude", "projects", cwd.replace(/[^a-zA-Z0-9]/g, "-"), `${last}.jsonl`);
    const open = last ? (await api<LiveAgent[]>("/api/herdr")).find((a) => a.sessionId === last) : undefined;
    if (last && open) note(`· last talk session ${last.slice(0, 8)} is open in herdr ${open.hsession ?? "default"} ${open.pane} now: starting a new one\n`);
    else if (last && (bot?.machine || (file && existsSync(file)))) (sessionId = last), (how = "continue talk session"), note(`· continuing session ${last} (--new for a fresh one)\n`);
    // nothing remembered: resolve the folder's newest session and resume it (not one a herdr pane is writing)
    if (!sessionId && !bot?.machine) {
      const live = new Set((await api<LiveAgent[]>("/api/herdr")).map((a) => a.sessionId));
      const all = await api<{ sessionId: string; cwd?: string; lastModified: number }[]>("/api/sessions?limit=500");
      const newest = all.filter((x) => x.cwd === cwd && !live.has(x.sessionId)).sort((a, b) => b.lastModified - a.lastModified)[0];
      if (newest) {
        sessionId = newest.sessionId;
        how = "resume newest session in folder";
        note(`· resuming the newest session in this folder: ${newest.sessionId} (${new Date(newest.lastModified).toISOString().slice(0, 16).replace("T", " ")} UTC; --new for a fresh one)\n`);
      }
    }
  }
  if (sessionId) {
    const live = (await api<LiveAgent[]>("/api/herdr")).find((a) => a.sessionId === sessionId);
    if (live) die(`session ${sessionId} is open in herdr ${live.hsession ?? "default"} ${live.pane}: two writers would split it. Use: purrbot hey ${t.ref} "..." (types into the pane), or ask without --resume`);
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
  ran?: { engine?: string; dest?: string; model?: string; creds?: string[] } | null;
  file: string; where: { checked: Where; reported: Record<string, string> | null } | null;
  streamed?: boolean;
  // what happened under the hood, in order: thinking, each tool call with its input, result and time
  steps: Step[];
  costUsd?: number;
};
type Step = { t: number; kind: "recall" | "thinking" | "tool"; name?: string; input?: unknown; ok?: boolean; result?: string; ms?: number; text?: string; hits?: number };

// --trace: under the hood, printed as it happens (time since send, thinking, tool -> input, <- result)
// --debug: --trace plus the server's own log for this turn (/api/debug: SDK messages, the proof, claude --debug lines)
const C = (code: string) => (x: string) => (process.stdout.isTTY ? `\x1b[${code}m${x}\x1b[0m` : x);
const dimC = C("2"), italC = C("2;3"), redC = C("31"), cyanC = C("36");
const oneLine = (v: unknown, n = 160) => {
  const x = (typeof v === "string" ? v : JSON.stringify(v)) ?? "";
  return x.replace(/\s+/g, " ").slice(0, n) + (x.length > n ? "…" : "");
};
function toolInput(input: Record<string, unknown> | undefined): string {
  if (!input) return "";
  const pick = input.command ?? input.file_path ?? input.pattern ?? input.url ?? input.query ?? input.prompt ?? input.description;
  return oneLine(pick ?? input, 200);
}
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
  const r = await fetch(`${base}/api/debug?session=${session}`, { signal }).catch(() => null);
  if (!r?.body) return void write(dimC("  [debug] server log not reachable\n"));
  const dec = new TextDecoder();
  let buf = "";
  try {
    for await (const chunk of r.body as unknown as AsyncIterable<Uint8Array>) {
      buf += dec.decode(chunk, { stream: true });
      const parts = buf.split("\n\n");
      buf = parts.pop() ?? "";
      for (const p of parts) {
        const line = p.split("\n").find((l) => l.startsWith("data: "));
        if (!line) continue;
        const e = JSON.parse(line.slice(6)) as { t: number; session: string | null; kind: string; data: unknown };
        if (e.session !== session) continue; // server-wide lines (other requests) are noise here
        if (e.kind === "sdk.stream_event") continue; // the same deltas --trace already shows
        // assistant/user messages are what --trace prints already; --debug raw keeps every line whole
        if (flags.debug !== "raw" && (e.kind === "sdk.assistant" || e.kind === "sdk.user")) continue;
        const d = flags.debug === "raw" ? oneLine(e.data, 2000) : debugLine(e.kind, e.data as Record<string, any>);
        write(dimC(`${prefix()}  [server ${new Date(e.t).toISOString().slice(11, 23)}] ${e.kind.replace(/^sdk\./, "")} ${d}\n`));
      }
    }
  } catch {}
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
    // engine: claude -p unless asked (cli | pool | oneshot | omp)
    // talk/chat: the pool engine keeps the process warm between turns of one session (2-3 s a turn instead of 7-12 s)
    engine: typeof flags.engine === "string" ? flags.engine : flags.live ? "pool" : "cli",
    // only when asked for: otherwise the folder's own choice in purrbot (Skip all / Accept edits / Ask me) applies
    ...(t.permissionMode ? { permissionMode: t.permissionMode } : flags.skip ? { permissionMode: "bypassPermissions" } : flags.edits ? { permissionMode: "acceptEdits" } : flags.ask ? { permissionMode: "default" } : {}),
    ...(bot && ws ? { workspace: ws.id, bot: bot.id } : {}),
  };
  // a member that lives on another machine is asked on that machine, through its purrbot (never a copy of its
  // folder here: hermes-oracle has a checkout on m5 too, and the first ask ran there, 2026-11-29)
  let base = BASE;
  if (bot?.machine && t.remote) {
    const pe = await api<{ local: boolean; machine?: string; url?: string | null }>(`/api/peer?machine=${encodeURIComponent(bot.machine)}`);
    if (!pe.url) die(`${bot.name} lives on ${bot.machine}, and no purrbot peer is set for it (PURRBOT_PEERS)`);
    base = pe.url;
    delete (body as { workspace?: string }).workspace;
    delete (body as { bot?: string }).bot;
    note(`· on ${bot.machine} (its purrbot ${base})\n`);
  }
  const r: TurnResult = {
    ok: false, mode: "adhoc",
    target: { ref: t.ref, kind: t.kind, name: t.name, cwd, machine: bot?.machine ?? whereOf(cwd).machine },
    how: pick.how, session: pick.sessionId ?? "", engine: body.engine, model: body.model ?? null, auth: auth ?? null,
    on: base === BASE ? "this machine" : base, reply: "", file: "", where: null, steps: [],
  };
  if (print === "text" || print === "events") note(`· plan: ${pick.sessionId ? `${pick.how} ${pick.sessionId}` : "new session"} · engine ${body.engine} · model ${body.model ?? "default"} · auth ${auth ?? "server default"} · on ${r.on}\n`);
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
  const dbg = new AbortController();
  signal?.addEventListener("abort", () => dbg.abort());
  for await (const e of ndjson("/api/turn", body, base, signal)) {
    if (print === "events") console.log(JSON.stringify(e));
    onEvent?.(e);
    if (trace) {
      if (e.type === "init") {
        tw(`${at()} ${cyanC("init")} ${dimC(`session ${e.sessionId} · ${e.model ?? "?"} · claude code ${e.claudeCode ?? "?"} · ${e.cwd ?? cwd}`)}\n`);
        if (flags.debug) void debugTail(e.sessionId, base, tw, dbg.signal, nl);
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
      if (print === "text" && !trace) note(`· session ${e.sessionId} · ${e.model ?? ""}\n`);
    } else if (e.type === "recall") {
      if (print === "text") note(`· remembered ${e.hits.length} notes\n`);
    } else if (e.type === "delta") {
      streamed += e.text;
      if (print === "text" || print === "chat") process.stdout.write(e.text);
    } else if (e.type === "assistant") {
      for (const b of e.blocks) {
        if (b.type === "tool_use" && print === "text" && !trace) note(`\n· ${b.name}\n`);
        if (b.type === "tool_use" && print === "chat" && !trace) process.stdout.write(`${streamed && !streamed.endsWith("\n") ? "\n" : ""}${process.stdout.isTTY ? `\x1b[2m· ${b.name}\x1b[0m` : `· ${b.name}`}\n`), (streamed += "\n");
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
        c.talk = { ...(c.talk ?? {}), [`${base0(bot)}|${cwd}`]: id };
        mkdirSync(join(homedir(), ".config", "purrbot"), { recursive: true });
        writeFileSync(CFG, JSON.stringify(c, null, 2));
      }
      // proof of what really ran: engine | endpoint | model | which key, written by the server for this turn
      const pr = (await api<{ session?: string; engine?: string; dest?: string; model?: string; creds?: string[] }[]>("/api/proof?limit=50", undefined, undefined, base).catch(() => [])).find((x) => x.session === id);
      r.ran = pr ? { engine: pr.engine, dest: pr.dest, model: pr.model, creds: pr.creds } : null;
      r.file = join(homedir(), ".claude", "projects", cwd.replace(/[^a-zA-Z0-9]/g, "-"), `${id}.jsonl`);
    } else if (e.type === "error") {
      r.error = e.message;
      if (print === "text") die(e.message);
    }
  }
  dbg.abort();
  r.reply = (streamed || whole).trim();
  r.streamed = Boolean(streamed);
  // the facts this CLI can check itself, next to what the AI reported (a peer's folder is on its own machine)
  if (t.askWhere) {
    const checked = base === BASE ? whereOf(cwd) : { machine: bot?.machine ?? "?", folder: cwd, worktree: "?", branch: "?" };
    r.where = { checked, reported: parseWhere(r.reply) };
  }
  if (print === "text" && r.subtype) {
    const w = r.where?.checked;
    if (w) note(`\n· where (checked): machine=${w.machine} folder=${w.folder} worktree=${w.worktree} branch=${w.branch} session=${r.session}`);
    note(
      `\n· ${r.subtype} · ${r.turns} turns · ${Math.round((r.ms ?? 0) / 1000)} s${r.denied?.length ? ` · denied: ${r.denied.join(", ")}` : ""}` +
        (r.ran ? `\n· ran: ${[r.ran.engine, r.ran.dest, r.ran.model, r.ran.creds?.join("+")].filter(Boolean).join(" | ")}` : "") +
        `\n· session ${r.session}\n· file ${r.file.replace(homedir(), "~")}\n· continue: purrbot ask ${t.ref} "..." --session ${r.session}${flags.zai ? " --zai" : ""}\n`,
    );
  }
  return r;
}

// maw's verbs, so muscle memory works here too (Nat 2026-11-29): hey / wake / stop / serve map onto purrbot's own.
//   hey <bot> "<msg>"       = send <bot> "<msg>" --to main --no-reply   (fire and forget, like maw hey)
//   wake <bot> [--prompt t] = ask <bot> "<t>"   (a turn on the bot's main; default: read your soul and say you are up)
//   stop <bot|session>      = stop that session, or every running turn of that bot
//   serve                   = status (purrbot IS the server: bun server.ts)
const MAW_WAKE = "Wake up: read your soul (ψ/memory/resonance) and say in one line what you are ready to do.";
if (pos[0] === "hey") (pos[0] = "send"), (flags["no-reply"] ??= true);
else if (pos[0] === "talk") (pos[0] = "ask"), (flags.live ??= true);
else if (pos[0] === "wake" && pos[1] && !/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(pos[1])) (pos[0] = "ask"), pos.splice(2, pos.length - 2, typeof flags.prompt === "string" ? flags.prompt : pos.slice(2).join(" ") || MAW_WAKE);
else if (pos[0] === "serve") (pos[0] = "status"), process.stderr.write("purrbot is the server (bun server.ts); this is its status. maw's own: maw herdr serve\n");
const cmd = pos[0] ?? "help";

if (cmd === "help" || flags.help) {
  // the whole header comment, up to the first line that is not a comment (a fixed slice cut off commands added
  // later: send, report, reply)
  const head = readFileSync(import.meta.path, "utf8").split("\n").slice(1);
  const end = head.findIndex((l) => !l.startsWith("//"));
  console.log(head.slice(0, end < 0 ? head.length : end).map((l) => l.replace(/^\/\/ ?/, "")).join("\n"));
} else if (cmd === "pair") {
  // the phone link: this server's tailnet HTTPS address (tailscale serve) + the pairing token, as text and a QR code
  const r = await api<{ token: string; port: number }>("/api/pair", { renew: Boolean(flags.new) });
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
} else if (cmd === "status") {
  const info = await api<Record<string, unknown>>("/api/info");
  const herdr = await api<unknown[]>("/api/herdr");
  out({ server: BASE, workspace: wsId(), info, herdrPanes: herdr.length }, () => {
    console.log(`server     ${BASE}`);
    console.log(`workspace  ${wsId()}`);
    console.log(`gateway    ${info.gateway ?? "-"}`);
    console.log(`terminals  ${(info.terminals as unknown[] | undefined)?.length ?? 0}`);
    console.log(`herdr      ${herdr.length} live Claude Code panes`);
  });
} else if (cmd === "ws") {
  const sub = pos[1] ?? "ls";
  if (sub === "ls") {
    const list = await api<{ id: string; name: string; kind: string; bots?: number }[]>("/api/workspaces");
    out(list, () => list.forEach((w) => console.log(`${w.id === wsId() ? "*" : " "} ${w.id.padEnd(28)} ${String(w.bots ?? "").padStart(4)}  ${w.name}`)));
  } else if (sub === "new") {
    if (!pos[2]) die("ws new <name>");
    const w = await api<Workspace>("/api/workspaces/new", { name: pos.slice(2).join(" ") });
    out(w, () => console.log(`made workspace ${w.id} (${w.name})`));
  } else if (sub === "use") {
    if (!pos[2]) die("ws use <id>");
    mkdirSync(join(homedir(), ".config", "purrbot"), { recursive: true });
    writeFileSync(CFG, JSON.stringify({ ...cfg(), workspace: pos[2] }, null, 2));
    console.log(`the CLI now uses workspace ${pos[2]} (the page keeps its own choice)`);
  } else if (sub === "show") {
    const w = await api<Workspace>(`/api/workspaces/${pos[2] ?? wsId()}`);
    out(w, () => {
      console.log(`${w.name} (${w.id}) · ${w.bots.length} bots`);
      w.bots.forEach((b) => console.log(`  ${b.id.padEnd(28)} ${b.name}${b.title ? ` · ${b.title}` : ""}`));
    });
  } else die(`unknown: ws ${sub}`);
} else if (cmd === "task") {
  if (!pos[1] || !pos[2]) die('task <bot> "<title>" [--detail "..."] [--later]');
  if (wsId() === "local") die("tasks belong to a team workspace: --ws <id> or purrbot ws use <id>");
  const { bot } = await resolveBot(pos[1]);
  if (!bot) die(`no bot "${pos[1]}" in workspace ${wsId()}`);
  const t = await api<{ id: string; status: string }>("/api/tasks", {
    workspace: wsId(),
    bot: bot.id,
    title: pos.slice(2).join(" "),
    detail: typeof flags.detail === "string" ? flags.detail : "",
    by: typeof flags.by === "string" ? flags.by : process.env.PURRBOT_BOT_NAME || "you",
    run: !flags.later,
  });
  out(t, () => console.log(`task ${t.id} for ${bot.name}: ${t.status}${t.status === "doing" ? " (purrbot tasks to see the report)" : ""}`));
} else if (cmd === "tasks") {
  if (wsId() === "local") die("tasks belong to a team workspace: --ws <id>");
  const ts = await api<{ id: string; title: string; bot: string; by: string; status: string; result?: string }[]>(`/api/tasks?workspace=${wsId()}`);
  out(ts, () => ts.forEach((t) => console.log(`${t.id}  ${t.status.padEnd(6)} ${t.bot.padEnd(24)} ${t.title}${t.result ? `\n          ${t.result.replace(/\s+/g, " ").slice(0, 160)}` : ""}`)));
} else if (cmd === "data") {
  if (pos[1] === "export") {
    const file = resolve(pos[2] ?? `purrbot-data-${new Date().toISOString().slice(0, 10)}.json`);
    const data = await api("/api/data/export");
    writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
    out({ file }, () => console.log(file));
  } else {
    const ds = await api<{ what: string; path: string; files: number; bytes: number }[]>("/api/data");
    const human = (b: number) => (b >= 2 ** 30 ? `${(b / 2 ** 30).toFixed(1)} GB` : b >= 2 ** 20 ? `${(b / 2 ** 20).toFixed(1)} MB` : `${(b / 1024).toFixed(1)} KB`);
    out(ds, () => ds.forEach((d) => console.log(`${human(d.bytes).padStart(9)}  ${String(d.files).padStart(7)} files  ${d.what}  ${d.path}`)));
  }
} else if (cmd === "rooms") {
  if (wsId() === "local") die("rooms belong to a team workspace: --ws <id>");
  const rs = await api<{ id: string; name: string; members: string[]; count: number; busy: string | null }[]>(`/api/rooms?workspace=${wsId()}`);
  out(rs, () => rs.forEach((r) => console.log(`${r.id}  ${r.name.padEnd(30)} ${r.members.join(",")} · ${r.count} messages${r.busy ? ` · ${r.busy} answering` : ""}`)));
} else if (cmd === "room") {
  if (pos[1] === "new") {
    if (!pos[2]) die('room new <bot>[,<bot>...] [--name "..."]');
    const ids = await Promise.all(pos[2].split(",").map(async (x) => (await resolveBot(x.trim())).bot?.id ?? die(`no bot "${x}"`)));
    const r = await api<{ id: string; name: string }>("/api/rooms", { workspace: wsId(), members: ids, name: typeof flags.name === "string" ? flags.name : "" });
    out(r, () => console.log(`room ${r.id}: ${r.name}  (${BASE}/#/rooms/${r.id})`));
  } else {
    if (!pos[1] || !pos[2]) die('room <room-id> "<text>" [--from <bot>]');
    const from = typeof flags.from === "string" ? flags.from : process.env.PURRBOT_BOT_NAME;
    const m = await api<{ id: string }>(`/api/rooms/${pos[1]}/messages`, { text: pos.slice(2).join(" "), ...(from ? { from } : {}) });
    out(m, () => console.log(`said in room ${pos[1]} (${m.id})`));
  }
} else if (cmd === "bots") {
  if (wsId() === "local") die("bots lists a team workspace: --ws <id> or purrbot ws use <id>");
  const w = await api<Workspace>(`/api/workspaces/${wsId()}`);
  out(w.bots, () => w.bots.forEach((b) => console.log(`${b.id.padEnd(28)} ${b.name.padEnd(22)} ${b.model ?? "default"}${b.token ? ` · ${b.token}` : ""}  ${b.cwd}`)));
} else if (cmd === "add") {
  if (!pos[1]) die("add <folder> [--ws <id>] [--title ...]");
  if (wsId() === "local") die("add needs a team workspace: --ws <id>");
  const b = await api<WsBot>(`/api/workspaces/${wsId()}/add`, { cwd: resolve(pos[1].replace(/^~(?=\/|$)/, homedir())), title: flags.title === true ? undefined : flags.title });
  out(b, () => console.log(`added ${b.name} (${b.id}) to ${wsId()}`));
} else if (cmd === "sessions") {
  const limit = Number(flags.limit ?? 20);
  const all = await api<{ sessionId: string; summary?: string; customTitle?: string; firstPrompt?: string; cwd?: string; lastModified: number; tag?: string }[]>(`/api/sessions?limit=${Math.max(limit, 200)}`);
  const id = wsId();
  const list = (id === "local" ? all : all.filter((s) => s.tag?.startsWith(`purrbot:${id}:`))).sort((a, b) => b.lastModified - a.lastModified).slice(0, limit);
  out(list, () =>
    list.forEach((s) => console.log(`${s.sessionId}  ${new Date(s.lastModified).toISOString().slice(5, 16).replace("T", " ")}  ${(s.customTitle || s.summary || s.firstPrompt || "").replace(/\s+/g, " ").slice(0, 60)}${s.tag ? `  [${s.tag.split(":").pop()}]` : ""}`)),
  );
} else if (cmd === "ask") {
  if (!pos[1] || !pos[2]) die('ask <bot-id|folder> "<message>"');
  const text = pos.slice(2).join(" ");
  const t = await target(pos[1]);
  // --live (purrbot talk): a session already open in herdr in this folder hears it in its own pane (maw hey), not a
  // second session beside it
  if (flags.live && !flags.new && !flags.session && !flags.resume && !t.remote) {
    const sent = await talkLive(t.cwd, text, t.askWhere, t.name);
    if (sent) {
      // --wait: also wait for the answer, read from that session's transcript (the Discord bridge does the same), so a
      // script or a pane without a reply address still gets it on stdout
      let answer: { text: string; ms: number } | undefined;
      if (flags.wait && sent.sent && !flags.dry) {
        note(`· waiting for the answer in ${sent.herdr} ${sent.pane} (up to ${flags.minutes ?? 10} min)\n`);
        answer = await liveAnswer(t.cwd, sent, text.slice(0, 80), (tool) => note(`· ${tool}\n`));
        if (!asJson) console.log(answer.text || `(no answer written in ${Math.round(answer.ms / 1000)} s)`);
      }
      if (asJson) console.log(JSON.stringify({ ok: true, ...sent, reply: answer?.text, ms: answer?.ms, target: { ref: t.ref, kind: t.kind, name: t.name, cwd: t.cwd }, dry: Boolean(flags.dry) }, null, 2));
      process.exit(answer && !answer.text ? 1 : 0);
    }
  }
  const r = await turn(t, text, await pickSession(t), asJson ? "none" : flags.ndjson ? "events" : "text");
  // --json: one object at the end (target, how, session, engine, reply, where checked + reported, timing)
  if (asJson) console.log(JSON.stringify({ ...r, streamed: undefined, dry: Boolean(flags.dry) }, null, 2));
  if (!r.ok && !flags.dry) process.exit(1);
} else if (cmd === "chat") {
  // a terminal chat with one bot, folder or oracle: the talk session continues (the same conversation talk uses),
  // the pool engine keeps it warm, every reply streams. /hey types a line into the agent open in herdr instead.
  if (!pos[1]) die("chat <bot|folder|oracle> [--new] [--engine pool|cli] [--model m]");
  flags.live ??= true;
  const t = await target(pos[1]);
  t.askWhere = false; // /where asks for it on demand
  let pick = await pickSession(t);
  const dim = (x: string) => (process.stdout.isTTY ? `\x1b[2m${x}\x1b[0m` : x);
  const bold = (x: string) => (process.stdout.isTTY ? `\x1b[1m${x}\x1b[0m` : x);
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
      console.log(dim(`· ${((r.ms ?? Date.now() - t0) / 1000).toFixed(1)} s · ${r.turns ?? 0} turns · ${r.session.slice(0, 8)}${r.denied?.length ? ` · denied: ${r.denied.join(", ")}` : ""}`));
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
      if (pick.sessionId) await api("/api/turn/stop", { sessionId: pick.sessionId }).catch(() => {});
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
    else if (c === "/session") console.log(dim(pick.sessionId ? `${pick.sessionId} · ${join(homedir(), ".claude", "projects", t.cwd.replace(/[^a-zA-Z0-9]/g, "-"), `${pick.sessionId}.jsonl`).replace(homedir(), "~")} · engine ${engine}` : "no session yet"));
    else if (c === "/trace" || c === "/debug") {
      const on = !flags[c.slice(1)];
      flags[c.slice(1)] = on;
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
    const file = join(homedir(), ".config", "purrbot", "channel.mcp.json");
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
  if (!pos[1]) die("discord <oracle|folder> [--token-pass <pass path>] [--state <channel state dir>]");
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
  if (!token) {
    const r = Bun.spawnSync(["pass", "show", passPath], { stdout: "pipe", stderr: "pipe" });
    token = r.stdout.toString().split("\n")[0].trim();
    if (!token) die(`no bot key: set DISCORD_BOT_TOKEN or put it in pass ${passPath} (--token-pass <path>)`);
  }
  note(`· bot key from ${process.env.DISCORD_BOT_TOKEN ? "DISCORD_BOT_TOKEN" : `pass ${passPath}`}\n`);
  // one session per chat, kept across restarts: ~/.config/purrbot/discord/<repo>.json { chatId: sessionId }
  const memFile = join(homedir(), ".config", "purrbot", "discord", `${repo}.json`);
  const mem: Record<string, string> = (() => {
    try {
      return JSON.parse(readFileSync(memFile, "utf8"));
    } catch {
      return {};
    }
  })();
  // threads this bot opened or was tagged in: follow-ups there need no tag (kept across restarts, like joined.json)
  const joinedFile = join(homedir(), ".config", "purrbot", "discord", `${repo}.joined.json`);
  const joined = new Set<string>(readJson<string[]>(joinedFile) ?? []);
  const join_ = (id: string) => {
    if (joined.has(id)) return;
    joined.add(id);
    mkdirSync(join(homedir(), ".config", "purrbot", "discord"), { recursive: true });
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
    mkdirSync(join(homedir(), ".config", "purrbot", "discord"), { recursive: true });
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
      const r = await soft<{ summoned?: string; released?: string; hsession?: string; pane?: string; error?: string; note?: string }>(
        `/api/sessions/${sid}/${text === "!stay" ? "summon" : "release"}`, text === "!stay" ? { show: false } : {});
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
        out = a.text || `(${t.name} got it in herdr ${live.herdr} ${live.pane}, but wrote no answer in ${Math.round(a.ms / 1000)} s)`;
        session = live.session;
        // one chat, one memory (Nat 2026-12-06): the chat now follows the pane's session, so a later one-time wake
        // (the pane closed) resumes the session that saw these turns, not the chat's older wake session
        if (!flags.stateless) remember(chat, live.session);
      } else {
        const run = (p: Pick) =>
          turn({ ...t, askWhere: where, permissionMode: permFor(m.author.id) }, where ? "Where are you running?" : prompt, p, "none", undefined, (e) => {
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
          const fk = await api<{ sessionId?: string; error?: string }>(`/api/sessions/${pick.sessionId}/fork`, { title: `discord ${place}` }).catch((e) => ({ error: String(e) }));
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
  type KeepView = { sleep: string; chosen: string | null; fallback: string; keep: { quietMin?: number; state?: string; note?: string } | null; live: { hsession: string; pane: string } | null };
  const id = pos[1];
  if (cmd === "keep" && !id) {
    const all = await api<Record<string, { sleep: string; cwd?: string; state?: string; note?: string; quietMin?: number }>>("/api/keep");
    out(all, () => {
      const rows = Object.entries(all);
      if (!rows.length) console.log("no session has a Sleep choice here: each one follows its folder's engine (ad hoc unless changed)");
      for (const [sid, k] of rows)
        console.log(`${sid.slice(0, 8)}  ${k.sleep}${k.quietMin ? ` (sleeps after ${k.quietMin} quiet min)` : ""}${k.state ? `  ${k.state}` : ""}  ${k.cwd ?? ""}${k.note ? `\n          ${k.note}` : ""}`);
    });
  } else {
    if (!id || !/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(id))
      die(cmd === "wake" ? "wake <session-id> [--quiet <min>]" : cmd === "sleep" ? "sleep <session-id> [--short]" : "keep [<session-id> <adhoc|short|longrun|default>] [--quiet <min>]");
    const sleep = cmd === "wake" ? "longrun" : cmd === "sleep" ? (flags.short ? "short" : "adhoc") : pos[2] === "default" ? null : pos[2];
    if (cmd === "keep" && sleep !== null && !["adhoc", "short", "longrun"].includes(String(sleep))) die("keep <session-id> <adhoc|short|longrun|default>");
    const r = await api<KeepView>(`/api/sessions/${id}/keep`, { sleep, ...(flags.quiet ? { quietMin: Number(flags.quiet) } : {}) });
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
  if (!id || !/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(id)) die(`${cmd} <session-id>${cmd === "summon" ? " [--hsession <herdr session>] [--show]" : ""}`);
  const r = await api<Record<string, string>>(`/api/sessions/${id}/${cmd}`, cmd === "summon" ? { show: !!flags.show, ...(typeof flags.hsession === "string" ? { hsession: flags.hsession } : {}) } : {});
  out(r, () => console.log(cmd === "summon" ? `${r.summoned === "already" ? "already open" : "opened"} in herdr ${r.hsession} ${r.pane}` : r.released === "closed" ? `closed herdr ${r.hsession} ${r.pane}` : (r.note ?? r.released)));
} else if (cmd === "stop") {
  if (!pos[1]) die("stop <session-id|bot>");
  // a session id, or a bot: every turn running in that bot's folder (maw stop <oracle>)
  const ids = /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(pos[1])
    ? [pos[1]]
    : await (async () => {
        const { cwd } = await resolveBot(pos[1]);
        const working = new Set(await api<string[]>("/api/working"));
        const all = await api<{ sessionId: string; cwd?: string }[]>("/api/sessions?limit=500");
        return all.filter((s) => working.has(s.sessionId) && s.cwd === cwd).map((s) => s.sessionId);
      })();
  const rs = await Promise.all(ids.map(async (sessionId) => ({ sessionId, ...(await api<{ stopped: boolean }>("/api/turn/stop", { sessionId })) })));
  out(rs, () => (rs.length ? rs.forEach((r) => console.log(`${r.sessionId}  ${r.stopped ? "stopped" : "nothing running"}`)) : console.log("nothing running for that bot")));
} else if (cmd === "active") {
  // active (Nat 2026-12-06: "1 herdr with current active running jsonl"): every Claude Code transcript written in the
  // last few minutes, newest first: how long ago, who writes it (a herdr pane, a headless purrbot turn, or neither),
  // the folder, and its newest line. Reads only the last 64 KB of each file. --watch redraws every 5 s (run it in a pane).
  const fs = await import("node:fs");
  const proj = join(homedir(), ".claude", "projects");
  const mins = Number(flags.minutes ?? 15);
  const loc = (ms: number) => { const d = new Date(ms); return [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, "0")).join(":"); };
  const tail = (f: string, size: number, max = 65536) => {
    const n = Math.min(size, max), fd = fs.openSync(f, "r"), b = Buffer.alloc(n);
    fs.readSync(fd, b, 0, n, size - n); fs.closeSync(fd);
    return b.toString("utf8").split("\n").slice(1).filter(Boolean);
  };
  const lastEvent = (lines: string[]): { kind: string; text: string; cwd?: string; who?: string } => {
    let cwd: string | undefined, who: string | undefined;
    for (let i = lines.length - 1; i >= 0; i--) {
      let d: any;
      try { d = JSON.parse(lines[i]); } catch { continue; }
      cwd ??= d.cwd; who ??= d.entrypoint;
      const c = d.message?.content;
      if (d.type === "user" && typeof c === "string") return { kind: "USER", text: c, cwd, who };
      if (d.type === "user" && Array.isArray(c) && c[0]?.type === "tool_result") {
        const r = c[0].content; return { kind: "<-", text: typeof r === "string" ? r : (r ?? []).map((y: any) => y.text ?? "").join(" "), cwd, who };
      }
      if (d.type === "assistant" && Array.isArray(c)) {
        const x = [...c].reverse().find((y: any) => y.type === "tool_use" || (y.type === "text" && y.text.trim()));
        if (x) return x.type === "tool_use" ? { kind: "->", text: `${x.name} ${JSON.stringify(x.input)}`, cwd, who } : { kind: "SAY", text: x.text, cwd, who };
      }
    }
    return { kind: "", text: "", cwd, who };
  };
  const prevSeen = new Map<string, number>();
  // --tab (Nat 2026-12-06: "we should new tab and split pane in herdr! easy!"): no drawing of our own. One new herdr
  // tab, split into a grid (--cols, default 3; at most --max panes, default 6), one `purrbot peek <id> --follow` per
  // active session, each pane named after its folder. herdr does the layout, the panes stay live.
  if (flags.tab) {
    const me = String(process.argv[1]);
    const j = Bun.spawnSync([process.execPath, me, "active", "--json", "--minutes", String(mins)], { stdout: "pipe", stderr: "pipe" });
    const ses = (JSON.parse(j.stdout.toString()).sessions as { session: string; cwd: string }[]).filter((x) => x.session !== process.env.PURRBOT_SELF_SKIP);
    const list = ses.slice(0, Number(flags.max ?? 6));
    if (!list.length) die(`no transcript written in the last ${mins} min`);
    const ws = typeof flags.workspace === "string" ? flags.workspace : String(process.env.HERDR_PANE_ID ?? "").split(":")[0];
    if (!ws) die("not inside herdr: pass --workspace <id>");
    const h = (args: string[]) => {
      const r = Bun.spawnSync(["herdr", ...args], { stdout: "pipe", stderr: "pipe" });
      if (r.exitCode !== 0) die(`herdr ${args.slice(0, 2).join(" ")}: ${r.stderr.toString().slice(0, 200)}`);
      try { return JSON.parse(r.stdout.toString()).result; } catch { return {}; } // pane run / rename print nothing
    };
    const cols = Math.min(Number(flags.cols ?? 3), list.length), rows = Math.ceil(list.length / cols);
    const t = h(["tab", "create", "--workspace", ws, "--cwd", homedir(), "--label", "active", typeof flags.focus === "boolean" && !flags.focus ? "--no-focus" : "--focus"]);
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
      h(["pane", "run", pane, `purrbot peek ${x.session} --last 40 --follow`]);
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
    const live = await api<{ sessionId: string; pane: string; hsession?: string; status: string }[]>("/api/herdr").catch(() => []);
    const working = new Set(await api<string[]>("/api/working").catch(() => [] as string[]));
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
      const age = o.ageSeconds < 90 ? `${o.ageSeconds}s` : `${Math.round(o.ageSeconds / 60)}m`;
      const folder = o.cwd.replace(homedir(), "~").replace(/^\/opt\/Code\/github\.com\//, "");
      lines.push(`${loc(Date.parse(o.modified))} ${age.padStart(4)}  ${o.session.slice(0, 8)}  ${o.writer.padEnd(30).slice(0, 30)} ${folder}`.slice(0, W));
      lines.push(`${" ".repeat(16)}${o.last.kind.padEnd(4)} ${o.last.text}`.slice(0, W));
    }
    // --cols N: block cards in N columns with shared borders (Nat 2026-12-06: "block card", "3 cols"). A card whose
    // transcript moved since the last redraw is marked * in amber; the dot is green while its pane works.
    const want = Number(flags.cols ?? 0);
    if (want > 0) {
      const cols = Math.max(1, Math.min(want, Math.floor((W - 1) / 25))); // a narrow pane gets fewer columns, never a wrapped grid
      const zero = /[\u0300-\u036f\u0e31\u0e34-\u0e3a\u0e47-\u0e4e\u200b-\u200f\ufe0f]/;
      const wide = /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6]|[\ud800-\udbff][\udc00-\udfff]/;
      const cw = (ch: string) => (zero.test(ch) ? 0 : wide.test(ch) ? 2 : 1);
      const fit = (t: string, n: number) => { let o = "", w = 0; for (const ch of t) { const c = cw(ch); if (w + c > n) break; o += ch; w += c; } return o + " ".repeat(n - w); };
      const wrap2 = (t: string, n: number) => { const a = fit(t, n); const rest = [...t].slice([...a.trimEnd()].length).join("").trimStart(); return [a, fit(rest, n)]; };
      const A = "\x1b[38;5;214m", G = "\x1b[38;5;78m", D = "\x1b[38;5;245m", B = "\x1b[1m", R = "\x1b[0m";
      const cell = Math.max(24, Math.floor((W - 1) / cols) - 1);
      lines[0] = fit(lines[0], W - 1).trimEnd();
      // fluid (Nat 2026-12-06: "can we fluid full?"): cards share the pane's height; the extra lines list the
      // session's newest events, one per line, newest at the bottom. Re-measured on every redraw (resize works).
      const nRows = Math.max(1, Math.ceil(out.length / cols));
      const H = process.stdout.rows ?? (Number(process.env.LINES) || 40);
      const L = Math.max(6, Math.floor((H - 3 - (nRows + 1)) / nRows));
      const evN = L - 4;
      const cards = out.map((o) => {
        const age = o.ageSeconds < 90 ? `${o.ageSeconds}s` : `${Math.round(o.ageSeconds / 60)}m`;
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
} else if (cmd === "peek") {
  // peek (Nat 2026-12-06: "can you peek his jsonl?" ... "make purrbot cli? check date time too"): what a session is
  // doing right now, read from its transcript, every line in LOCAL time (the jsonl stores UTC), with now and the file's
  // age on top so a stale session is obvious. Read only. A bot / folder / oracle peeks its live pane's session, else
  // its newest session.
  const ref = pos[1];
  if (!ref) die("peek <session-id|bot|folder|oracle> [--last 25] [--since <text or HH:MM>] [--follow] [--json]");
  const proj = join(homedir(), ".claude", "projects");
  let id = /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(ref) ? ref : "";
  let file = "";
  if (id) {
    for (const d of (await import("node:fs")).readdirSync(proj)) if (existsSync(join(proj, d, `${id}.jsonl`))) { file = join(proj, d, `${id}.jsonl`); break; }
  } else {
    const { cwd } = await resolveBot(ref);
    const live = (await api<{ sessionId: string; cwd?: string; pane: string; hsession?: string }[]>("/api/herdr")).find((a) => a.cwd === cwd);
    const dir = join(proj, cwd.replace(/[^A-Za-z0-9]/g, "-"));
    if (live && existsSync(join(dir, `${live.sessionId}.jsonl`))) id = live.sessionId;
    else {
      const fs = await import("node:fs");
      const newest = existsSync(dir) ? fs.readdirSync(dir).filter((n) => n.endsWith(".jsonl")).map((n) => ({ n, t: statSync(join(dir, n)).mtimeMs })).sort((a, b) => b.t - a.t)[0] : undefined;
      if (!newest) die(`no transcripts for ${cwd}`);
      id = newest.n.replace(/\.jsonl$/, "");
    }
    file = join(dir, `${id}.jsonl`);
  }
  if (!file || !existsSync(file)) die(`no transcript for session ${id}`);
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
  const live = await api<{ sessionId: string; pane: string; hsession?: string; status: string; title: string; cwd?: string }[]>("/api/herdr");
  out(live, () => live.forEach((a) => console.log(`${(a.hsession ?? "").padEnd(10)} ${a.pane.padEnd(8)} ${a.status.padEnd(8)} ${a.sessionId}  ${(a.cwd ?? "").replace(homedir(), "~")}`)));
} else if (cmd === "move") {
  let ids = pos.slice(1);
  if (flags.bot && flags.bot !== true) {
    const want = String(flags.bot);
    const live = await api<{ sessionId: string; status: string; cwd?: string }[]>("/api/herdr");
    ids = live.filter((a) => (a.cwd ?? "").includes(want) && a.status !== "working").map((a) => a.sessionId);
    if (!ids.length) die(`no idle herdr panes under "${want}"`);
  }
  if (!ids.length) die("move <session-id...> | move --bot <folder-or-oracle>");
  const r = await api<{ moved: { sessionId: string; pane: string; hsession: string }[]; skipped: { sessionId: string; reason: string }[]; filed: { sessionId: string; name: string; workspace: string }[] }>("/api/herdr/move", { sessionIds: ids, workspace: wsId() });
  out(r, () => {
    r.moved.forEach((m) => console.log(`moved   ${m.sessionId}  (closed ${m.hsession} ${m.pane})`));
    r.filed.forEach((f) => console.log(`filed   ${f.sessionId}  under ${f.name} in ${f.workspace}`));
    r.skipped.forEach((s) => console.log(`skipped ${s.sessionId}  ${s.reason}`));
  });
} else if (cmd === "file") {
  if (!pos[1]) die("file <session-id> [--ws <id>]");
  const r = await api<{ workspace: string; name: string }>(`/api/sessions/${pos[1]}/file`, { workspace: wsId() });
  out(r, () => console.log(`filed under ${r.name} in ${r.workspace}`));
} else if (cmd === "brain") {
  const build = pos[1] === "build";
  const ref = build ? pos[2] : pos[1];
  if (!ref) die("brain [build] <bot-id|folder>");
  const { cwd, bot, ws } = await resolveBot(ref);
  if (!build) {
    const st = await api<Record<string, unknown>>(`/api/brain?cwd=${encodeURIComponent(cwd)}`);
    out(st, () => console.log(st.here === false ? "folder is on another machine" : st.built ? `${st.points} memories · built ${st.builtAt} · recall ${st.on ? "on" : "off"}` : "not built"));
  } else {
    for await (const e of ndjson("/api/brain/build?stream=1", { cwd, name: bot?.name ?? ref, title: bot?.title, model: bot?.model, workspace: ws?.id })) {
      if (asJson) console.log(JSON.stringify(e));
      else if (e.type === "log") console.log(e.line);
      else if (e.type === "done") console.log(`\n· brain ready: ${e.status.points} memories in ${e.status.seconds} s`);
      else if (e.type === "error") die(e.message);
    }
  }
} else if (cmd === "recall") {
  if (!pos[1] || !pos[2]) die('recall <bot-id|folder> "<question>"');
  const { cwd } = await resolveBot(pos[1]);
  const r = await api<{ hits: { where: string; score: number; text: string }[]; ms: number }>("/api/brain/search", { cwd, q: pos.slice(2).join(" ") });
  out(r, () => {
    console.log(`· ${r.hits.length} notes in ${r.ms} ms`);
    r.hits.forEach((h) => console.log(`\n## ${h.where} (${h.score.toFixed(2)})\n${h.text}`));
  });
} else if (cmd === "tree") {
  if (!pos[1]) die("tree <bot> [--ws <id>]");
  const { bot, ws } = await resolveBot(pos[1]);
  if (!bot || !ws) die("tree needs a workspace bot (purrbot ws use <id>)");
  const t = await api<{ main: string | null; report: string }>(`/api/orchestra/tree?ws=${ws.id}&bot=${bot.id}`);
  out(t, () => console.log(`main: ${t.main ?? "(none yet)"}\n\n${t.report}`));
} else if (cmd === "sync") {
  if (!pos[1]) die('sync <bot> [--ask "..."] [--minutes 6] [--no-wait]');
  const { bot, ws } = await resolveBot(pos[1]);
  if (!bot || !ws) die("sync needs a workspace bot (purrbot ws use <id>)");
  type S = { id: string; main: string | null; reports: { session: string; branch: string | null; via: string; where: { machine: string; herdr?: string; pane?: string }; text: string | null; at: number | null }[]; delivered: null | { to?: string; error?: string } };
  let s = await api<S>("/api/orchestra/sync", { ws: ws.id, bot: bot.id, ask: typeof flags.ask === "string" ? flags.ask : undefined, minutes: flags.minutes ? Number(flags.minutes) : undefined });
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
    s = await api<S>(`/api/orchestra/sync/${s.id}`);
    show();
  }
  out(s, () => console.log(s.delivered ? `\n→ ${"to" in s.delivered && s.delivered.to ? `delivered to ${s.delivered.to}` : `not delivered: ${s.delivered.error}`}` : `\n(not waiting) purrbot sync status: ${BASE}/api/orchestra/sync/${s.id}`));
} else if (cmd === "send") {
  if (!pos[1] || !pos[2]) die('send <bot> "<text>" [--to main|all|<session>] [--ws <id>]');
  const ws = wsId();
  // who am I: a purrbot turn (reply comes back to my session) or a herdr pane (typed into it)
  const replyTo = flags["no-reply"]
    ? undefined
    : process.env.PURRBOT_TURN
    ? { turn: process.env.PURRBOT_TURN }
    : process.env.HERDR_PANE_ID
      ? { pane: process.env.HERDR_PANE_ID, hsession: process.env.HERDR_SESSION || undefined }
      : undefined;
  const r = await api<{ sent: { session: string; branch: string | null; how: string; note?: string }[] }>("/api/orchestra/send", {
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
  if (!pos[1] || !pos[2]) die('reply <session> "<text>"');
  await api("/api/orchestra/reply", { session: pos[1], text: pos.slice(2).join(" ") });
  out({ ok: true }, () => console.log("reply queued: it lands in that session as soon as it is free"));
} else if (cmd === "report") {
  if (!pos[1] || !pos[2] || !pos[3]) die('report <sync-id> <session> "<text>"');
  const r = await api<{ waiting: number; delivered: unknown }>(`/api/orchestra/sync/${pos[1]}/report`, { session: pos[2], text: pos.slice(3).join(" ") });
  out(r, () => console.log(`reported · ${r.waiting} still waiting${r.delivered ? " · sent to main" : ""}`));
} else if (cmd === "open") {
  console.log(pos[1] ? `${BASE}/#/s/${pos[1]}` : `${BASE}/`);
} else die(`unknown command "${cmd}" (purrbot help)`);
