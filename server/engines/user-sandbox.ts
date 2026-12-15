// A turn of a person with role user runs Claude Code fenced in (security reviews 1 and 2, 2026-12-11). A bot runs
// commands on this computer as purrbot's own OS user, and purrbot trusts this computer (127.0.0.1 is admin): without a
// fence, a user could have their bot `curl 127.0.0.1:4747/api/users/<me>` and make themselves admin, read the pair
// token, other people's transcripts or any repo's .envrc.
//
// Four locks, all on every user turn:
//   1. Claude Code's sandbox (--settings, below): Bash runs under Seatbelt (macOS) or bubblewrap (Linux) with NO
//      network at all (strict allowlist, empty), and reads an allowlist, not a denylist: the home folder, the ghq
//      tree, /Volumes and the temp folders are closed as a whole, and only the bot's folder (read) and the person's
//      own scratch folder (read + write) are opened again, plus the toolchains under home (read). failIfUnavailable:
//      a sandbox that cannot start stops the turn instead of running open. Read / Edit / WebFetch get matching deny
//      rules (deny rules hold in every permission mode); WebFetch and WebSearch are off for users.
//   2. A user's chat works in their own scratch folder (<bot>/.purrbot-users/<login>/), never the bot's folder: what
//      they write cannot become the bot's CLAUDE.md, justfile or sources that later run unsandboxed in an admin turn.
//   3. The permission asks of a user turn for anything but planning and to-dos (reading outside their folder,
//      commands, writes, fetches, MCP tools) are answered by an admin, never by the user (app.ts canUse, roles.ts).
//   4. The turn's environment is a short allowlist (userTurnEnv): no server secrets, no direnv, and Claude Code's own
//      login is scrubbed from what its tools see (CLAUDE_CODE_SUBPROCESS_ENV_SCRUB).
// Where the sandbox is missing (Linux without bwrap + socat, anything not macOS or Linux) user turns still run, asking
// every time (userPermission forced to ask), with lock 3 holding: an admin approves each command.
// PURRBOT_USER_SANDBOX=0 turns lock 1 off (tests of the fallback), =1 claims it is there.
import { existsSync, mkdirSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { homedir, platform, tmpdir } from "node:os";
import { join } from "node:path";
import { dataDir } from "../core/datadir";

export function userSandbox(): { on: boolean; why: string } {
  const forced = process.env.PURRBOT_USER_SANDBOX;
  if (forced === "0") return { on: false, why: "turned off (PURRBOT_USER_SANDBOX=0)" };
  if (forced === "1") return { on: true, why: "turned on (PURRBOT_USER_SANDBOX=1)" };
  if (platform() === "darwin") return existsSync("/usr/bin/sandbox-exec") ? { on: true, why: "macOS Seatbelt" } : { on: false, why: "no /usr/bin/sandbox-exec" };
  if (platform() === "linux") return Bun.which("bwrap") && Bun.which("socat") ? bwrapStarts() : { on: false, why: "Linux without bwrap + socat (apt-get install bubblewrap socat)" };
  return { on: false, why: `no sandbox on ${platform()}` };
}

// bwrap on PATH is not a working sandbox: Ubuntu 24's AppArmor (kernel.apparmor_restrict_unprivileged_userns=1) stops
// it from making a user namespace, Claude Code then refuses to start (failIfUnavailable) and every user's turn died in
// half a second as "the oracle could not answer" (white, 2026-12-14). So start it once, the way the sandbox does, and
// remember the answer: when it cannot start, user turns take the no-sandbox road (every command asks an admin).
let bwrapSeen: { on: boolean; why: string } | null = null;
export function bwrapStarts(): { on: boolean; why: string } {
  if (bwrapSeen) return bwrapSeen;
  const r = Bun.spawnSync(["bwrap", "--ro-bind", "/", "/", "--unshare-user", "--unshare-net", "--", "true"], { stdout: "ignore", stderr: "pipe" });
  const err = r.stderr.toString().trim().split("\n")[0] ?? "";
  bwrapSeen = r.exitCode === 0
    ? { on: true, why: "Linux bubblewrap" }
    : { on: false, why: `Linux bubblewrap cannot start (${err || `exit ${r.exitCode}`}); on Ubuntu add bubblewrap's AppArmor profile (/etc/apparmor.d/bwrap with userns), then restart purrbot` };
  return bwrapSeen;
}

// the only tools a user's turn has (--tools), and the ones denied outright besides
export const USER_TOOLS = ["Bash", "TodoWrite"];
export const USER_DENIED_TOOLS = ["Read", "Write", "Edit", "NotebookEdit", "Glob", "Grep", "Skill", "Agent", "Task", "WebFetch", "WebSearch"];
// the claude flags of a user's turn (with the sandbox): its settings, Bash and to-dos only, no skills or slash
// commands, no MCP server but purrbot's own approval one
export function userTurnArgs(scratch: string, bot: string): Record<string, string | null> {
  return { settings: userTurnSettings(scratch, bot), tools: USER_TOOLS.join(","), "disallowed-tools": USER_DENIED_TOOLS.join(","), "disable-slash-commands": null, "strict-mcp-config": null, "setting-sources": "user" };
}
// the tools a user may allow for themselves: planning and to-dos. Everything that reads outside their folder, runs,
// writes or fetches is an admin's to allow (reading inside the turn's folder needs no ask at all)
export const USER_ANSWERS = new Set(["TodoWrite", "ExitPlanMode"]);
export const adminAnswers = (tool: string) => !USER_ANSWERS.has(tool);

const real = (p: string) => {
  try {
    return realpathSync(p);
  } catch {
    return p;
  }
};
const both = (p: string) => [...new Set([p, real(p)])];

// a person's own folder inside a bot's folder: their chats work and write there (lock 2)
const SAFE_LOGIN = (login: string) => login.toLowerCase().replace(/[^a-z0-9._-]+/g, "_").slice(0, 80) || "_";
export function userScratch(botCwd: string, login: string): string {
  const root = join(botCwd, ".purrbot-users");
  const dir = join(root, SAFE_LOGIN(login));
  mkdirSync(join(dir, ".home"), { recursive: true });
  mkdirSync(join(dir, ".tmp"), { recursive: true });
  // never committed with the bot's repo
  if (!existsSync(join(root, ".gitignore"))) writeFileSync(join(root, ".gitignore"), "*\n");
  return dir;
}

// A person's folder is theirs to write (review 4 #1): a CLAUDE.local.md, or a nested .git with .claude/settings.json
// hooks, left there steered and ran an admin turn continuing their chat. So the rule: nothing runs in such a folder
// unfenced. A chat turn there is fenced exactly like the person's own (app.ts), and herdr, a fork into herdr and the
// terminal refuse it (scratchRefusal).
export function scratchOf(dir: string | null | undefined): { bot: string; login: string } | null {
  if (!dir) return null;
  for (const p of both(dir)) {
    const m = /^(.*?)\/\.purrbot-users(?:\/([^/]+))?(?:\/|$)/.exec(p);
    if (m) return { bot: m[1] || "/", login: m[2] ?? "" };
  }
  return null;
}
export function scratchRefusal(dir: string | null | undefined): string | null {
  const s = scratchOf(dir);
  return s ? `this is ${s.login || "a person"}'s chat folder: it runs only fenced, as their chat does. Continue it in the chat (fenced like theirs), not in herdr or a terminal.` : null;
}

// the ghq tree (every repo, with its .envrc / .env), wherever this machine keeps it
function ghqRoot(): string | null {
  if (process.env.GHQ_ROOT) return process.env.GHQ_ROOT;
  try {
    const r = Bun.spawnSync(["ghq", "root"], { stdout: "pipe", stderr: "ignore", timeout: 2000 });
    const p = r.stdout.toString().trim();
    return p || null;
  } catch {
    return null;
  }
}

// folders no user turn may read (closed as a whole; lock 1)
// both homes: $HOME, and the OS account's own (passwd), which differ when purrbot runs with a HOME of its own
// (Bun's os.userInfo().homedir follows $HOME too, so the passwd entry is asked through the shell's ~user)
let accountHome: string | null = null;
const homes = () => {
  if (accountHome === null) {
    try {
      // (and its username is "unknown" without $USER): id -un asks the system
      const r = Bun.spawnSync(["/bin/sh", "-c", 'u=$(id -un) && case "$u" in *[!A-Za-z0-9._-]*) exit 1;; esac && eval echo ~"$u"'], { stdout: "pipe", stderr: "ignore", env: { PATH: "/usr/bin:/bin" } });
      const p = r.stdout.toString().trim();
      accountHome = p.startsWith("/") ? p : "";
    } catch {
      accountHome = "";
    }
  }
  return [...new Set([homedir(), accountHome].filter(Boolean))];
};
// Each home is closed as a whole, and every entry in it as well (fresh each turn), so a toolchain opened again below
// (allowRead) can never widen to its parent
const OPEN_IN_HOME = new Set([".bun", ".cargo", ".rustup", ".nvm", ".volta", ".pyenv", ".deno", "go", ".npm-global"]);
function homeEntries(): string[] {
  return homes().flatMap((h) => {
    try {
      return readdirSync(h).flatMap((e) => (OPEN_IN_HOME.has(e) ? [] : e === ".local" ? readdirSync(join(h, e)).filter((x) => x !== "bin").map((x) => join(h, e, x)) : [join(h, e)]));
    } catch {
      return [];
    }
  });
}
// The roots are closed as a whole (review 3 #2: a denylist always misses a folder: another account's transcripts,
// decrypted keys in /opt/Downloads, a .envrc in /opt/tmp); the homes and their entries are listed too, so a toolchain
// opened again inside a home can never widen to its parent
const ROOTS = ["/Users", "/opt", "/Volumes", "/var", "/private/var", "/home", "/mnt", "/srv", "/root", "/media", "/Library/Keychains"];
// /tmp is the one root closed entry by entry: Claude Code's Bash keeps its cwd file in /tmp/claude-<uid>/cwd-*
// whatever CLAUDE_CODE_TMPDIR says, and a closed parent of it breaks every command (exit 1, review 3 #4; proven on
// m5, claude 2.1.345). So everything in /tmp is closed but that folder, and in it everything but the cwd files
// (other sessions' task output lives there).
function tmpEntries(): string[] {
  const own = `claude-${process.getuid?.() ?? ""}`;
  const list = (d: string) => {
    try {
      return readdirSync(d);
    } catch {
      return [];
    }
  };
  return ["/private/tmp"].flatMap((t) => [
    ...list(t).filter((e) => e !== own).map((e) => join(t, e)),
    ...list(join(t, own)).filter((e) => !e.startsWith("cwd-")).map((e) => join(t, own, e)),
  ]).flatMap((p) => [p, p.replace(/^\/private\/tmp/, "/tmp")]);
}
const claudeTmp = () => (process.getuid ? [`/private/tmp/claude-${process.getuid()}`, `/tmp/claude-${process.getuid()}`] : []);
export function closedFolders(): string[] {
  const g = ghqRoot();
  return [...ROOTS, ...tmpEntries(), ...homes(), ...homeEntries(), g, tmpdir(), dataDir(), process.env.CLAUDE_CONFIG_DIR]
    .filter((x): x is string => Boolean(x))
    .flatMap(both)
    // a server started without $TMPDIR has tmpdir() = /tmp: never close /tmp as a whole (tmpEntries does it piece by piece)
    .filter((x) => x !== "/tmp" && x !== "/private/tmp")
    .filter((x, i, a) => a.indexOf(x) === i);
}
// opened again for reading inside the closed roots: what a shell and its toolchains need
function systemFolders(): string[] {
  return ["/private/var/db/timezone", "/private/var/select", "/opt/homebrew", "/opt/local", "/usr/local", "/home/linuxbrew/.linuxbrew"].filter(existsSync);
}
// what is opened again for reading: the bot's folder, and the toolchains that live under home
export function toolFolders(): string[] {
  return homes().flatMap((h) => [".bun", ".cargo/bin", ".rustup", ".local/bin", ".nvm", ".volta", ".pyenv", ".deno/bin", "go/bin", ".npm-global/bin"].map((p) => join(h, p))).filter(existsSync);
}
// still closed inside the bot's folder: its secrets
// review 3 #3: found by walking the bot's folder (fresh each turn, a few levels deep, node_modules skipped)
const SECRET_NAME = /^(\.envrc|\.env(\..*)?|\.dev\.vars|\.mcp\.json|\.claude|\.git|\.npmrc|\.pypirc|\.netrc|\.ssh|\.aws|\.gnupg|ψ|.*\.(pem|key|p12|pfx|keystore|jks)|.*(service[-_]?account|credential|secret|token).*\.json|id_(rsa|ed25519|ecdsa)(\.pub)?)$/i;
export function botSecrets(bot: string): string[] {
  const out: string[] = [];
  let seen = 0;
  const walk = (dir: string, depth: number) => {
    let entries: import("node:fs").Dirent[];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (++seen > 50_000) return;
      const p = join(dir, e.name);
      if (SECRET_NAME.test(e.name)) out.push(p);
      else if (e.isDirectory() && depth < 6 && e.name !== "node_modules" && e.name !== ".purrbot-users") walk(p, depth + 1);
    }
  };
  walk(bot, 0);
  return out;
}
// other people's scratch folders in the same bot
function othersScratch(bot: string, scratch: string): string[] {
  const root = join(bot, ".purrbot-users");
  try {
    return readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => join(root, d.name)).filter((d) => real(d) !== real(scratch));
  } catch {
    return [];
  }
}

// the --settings of a user turn: `scratch` is the person's own folder (cwd of the turn), `bot` the bot's folder
export function userTurnSettings(scratch: string, bot: string = scratch): string {
  const rule = (p: string) => `/${p.replace(/\/+$/, "")}`; // a rule's absolute path starts with "//"
  const closed = closedFolders();
  const secrets = botSecrets(bot).flatMap(both);
  // what steers or runs Claude Code or git, at EVERY depth of the person's folder and of Claude's own temp folder (a
  // folder made there could be moved in): never written by a user's turn (review 4 #1; globs work on macOS, proven)
  const STEER = ["CLAUDE*.md", ".claude", ".claude/**", ".git", ".git/**", ".mcp.json", ".envrc", ".env*", ".tool-versions", "mise.toml", ".mise.toml", ".nvmrc"];
  const scratchSecrets = [...both(scratch), ...claudeTmp()].flatMap((s) => [
    ...[".claude", ".git", "CLAUDE.md", "CLAUDE.local.md", ".mcp.json", ".envrc", ".env"].map((x) => join(s, x)),
    ...STEER.map((x) => `${s}/**/${x}`),
    ...STEER.map((x) => `${s}/${x}`),
  ]);
  const own = both(scratch);
  const out = JSON.stringify({
    sandbox: {
      enabled: true,
      failIfUnavailable: true,
      autoAllowBashIfSandboxed: true,
      allowUnsandboxedCommands: false,
      network: { allowedDomains: [], strictAllowlist: true, allowLocalBinding: false, allowUnixSockets: [], allowAllUnixSockets: false },
      filesystem: {
        // + Claude Code's Bash cwd file (/tmp/claude-<uid>/cwd-*), never the other sessions' folders beside it
        allowWrite: [...own, ...claudeTmp()],
        denyWrite: [...scratchSecrets, ...tmpEntries().filter((p) => p.includes(`/claude-${process.getuid?.() ?? ""}/`))],
        denyRead: [...closed, ...secrets, ...othersScratch(bot, scratch).flatMap(both)],
        allowRead: [...both(bot), ...own, ...systemFolders(), ...toolFolders()],
      },
    },
    permissions: {
      // Bash runs without asking only because it runs in the sandbox above (no unsandboxed escape). With
      // CLAUDE_CODE_SUBPROCESS_ENV_SCRUB Claude Code ignores autoAllowBashIfSandboxed and wants this rule instead.
      allow: ["Bash"],
      // review 3 #1: the file tools run in Claude Code's own process, outside the sandbox, and a skill's
      // allowed-tools would grant them with no ask: a user's turn has none of them (userTurnArgs also leaves them out
      // of --tools). Files are read and written only by Bash, inside the sandbox.
      deny: [...USER_DENIED_TOOLS],
    },
    enableAllProjectMcpServers: false,
    disableAllHooks: true,
  });
  // tests of the sandbox itself (scripts/prove-user-sandbox.ts) read what a turn got
  if (process.env.PURRBOT_SANDBOX_DUMP) writeFileSync(process.env.PURRBOT_SANDBOX_DUMP, out);
  return out;
}

// lock 4: the environment of a user turn. Only what a shell needs, the person's own HOME and TMPDIR in their scratch
// folder, Claude Code's folder (its transcripts must land where purrbot reads them), and Claude's own login, which
// CLAUDE_CODE_SUBPROCESS_ENV_SCRUB keeps away from the tools (Bash) it runs.
const KEEP = ["PATH", "LANG", "LC_ALL", "LC_CTYPE", "TERM", "USER", "LOGNAME", "SHELL", "CLAUDE_CONFIG_DIR"];
const LOGIN = /^(CLAUDE_CODE_OAUTH_TOKEN|ANTHROPIC_API_KEY|ANTHROPIC_AUTH_TOKEN|ANTHROPIC_BASE_URL|ANTHROPIC_MODEL|ANTHROPIC_DEFAULT_\w+_MODEL|ANTHROPIC_SMALL_FAST_MODEL|CLAUDE_CODE_USE_\w+|API_TIMEOUT_MS)$/;
export function userTurnEnv(full: Record<string, string>, scratch: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(full)) if (KEEP.includes(k) || LOGIN.test(k)) env[k] = v;
  env.CLAUDE_CONFIG_DIR = full.CLAUDE_CONFIG_DIR || join(full.HOME || homedir(), ".claude");
  env.HOME = join(scratch, ".home");
  env.TMPDIR = join(scratch, ".tmp");
  // no CLAUDE_CODE_TMPDIR: Claude Code then allows writes under $CLAUDE_CODE_TMPDIR/claude-<uid>, while its Bash still
  // writes its cwd file to /tmp/claude-<uid> and fails (review 3 #4; tmpEntries keeps that one folder open)
  env.CLAUDE_CODE_SUBPROCESS_ENV_SCRUB = "1";
  return env;
}
