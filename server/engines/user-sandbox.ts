// A turn of a person with role user runs Claude Code fenced in (security review #1, 2026-12-11). A bot runs commands on
// this computer as purrbot's own OS user, and purrbot trusts this computer (127.0.0.1 is admin): without a fence, a user
// could have their bot `curl 127.0.0.1:4747/api/users/<me>` and make themselves admin, or read the pair token.
//
// Two locks, both on every user turn:
//   1. Claude Code's sandbox (--settings, below): Bash runs under Seatbelt (macOS) or bubblewrap (Linux) with NO network
//      at all (strict allowlist, empty), writes only in the bot's folder and $TMPDIR, and cannot read purrbot's data,
//      Claude Code's own folder (other people's transcripts) or the usual key folders. failIfUnavailable: a sandbox that
//      cannot start stops the turn instead of running open. The Read / Edit / WebFetch tools get the same fences as deny
//      rules (deny rules hold in every permission mode).
//   2. The permission asks of a user turn that could reach outside the fence (Bash that is not sandboxed, Write, Edit,
//      WebFetch, MCP tools: everything but reading and searching) are answered by an admin, never by the user
//      (app.ts canUse, roles.ts approvalGuard).
// Where the sandbox is missing (Linux without bwrap + socat, anything not macOS or Linux) user turns still run, asking
// every time (userPermission forced to ask), with lock 2 holding: an admin approves each command.
// PURRBOT_USER_SANDBOX=0 turns lock 1 off (tests of the fallback), =1 claims it is there.
import { existsSync } from "node:fs";
import { homedir, platform } from "node:os";
import { join } from "node:path";
import { dataDir } from "../core/datadir";

export function userSandbox(): { on: boolean; why: string } {
  const forced = process.env.PURRBOT_USER_SANDBOX;
  if (forced === "0") return { on: false, why: "turned off (PURRBOT_USER_SANDBOX=0)" };
  if (forced === "1") return { on: true, why: "turned on (PURRBOT_USER_SANDBOX=1)" };
  if (platform() === "darwin") return existsSync("/usr/bin/sandbox-exec") ? { on: true, why: "macOS Seatbelt" } : { on: false, why: "no /usr/bin/sandbox-exec" };
  if (platform() === "linux") return Bun.which("bwrap") && Bun.which("socat") ? { on: true, why: "Linux bubblewrap" } : { on: false, why: "Linux without bwrap + socat (apt-get install bubblewrap socat)" };
  return { on: false, why: `no sandbox on ${platform()}` };
}

// the tools a user may allow for themselves: reading and searching, nothing that writes, runs or fetches
export const USER_ANSWERS = new Set(["Read", "Glob", "Grep", "LS", "NotebookRead", "TodoWrite", "WebSearch", "Task", "ExitPlanMode"]);
export const adminAnswers = (tool: string) => !USER_ANSWERS.has(tool);

// folders no user turn may read or write: purrbot's data (users, tokens, pair key, memory, origins), Claude Code's own
// folder (every session's transcript), and the usual key stores
export function fencedFolders(): string[] {
  const h = homedir();
  return [
    dataDir(),
    process.env.CLAUDE_CONFIG_DIR || join(h, ".claude"),
    join(h, ".config"),
    join(h, ".purrbot"),
    join(h, ".ssh"),
    join(h, ".aws"),
    join(h, ".gnupg"),
    join(h, ".password-store"),
    join(h, ".netrc"),
    join(h, "Library", "Keychains"),
    join(h, ".local", "share", "purr-tools"),
  ].filter((x, i, a) => x && a.indexOf(x) === i);
}

// the --settings of a user turn in `cwd` (the bot's folder)
export function userTurnSettings(cwd: string): string {
  const abs = (p: string) => `/${p.replace(/\/+$/, "")}`; // a rule's absolute path starts with "//"
  const fenced = fencedFolders();
  return JSON.stringify({
    sandbox: {
      enabled: true,
      failIfUnavailable: true,
      autoAllowBashIfSandboxed: true,
      allowUnsandboxedCommands: false,
      network: { allowedDomains: [], strictAllowlist: true, allowLocalBinding: false, allowUnixSockets: [], allowAllUnixSockets: false },
      filesystem: { allowWrite: [cwd], denyRead: fenced },
    },
    permissions: {
      deny: [
        ...fenced.flatMap((f) => [`Read(${abs(f)}/**)`, `Edit(${abs(f)}/**)`]),
        // the bot's own Claude Code settings and MCP list: hooks and MCP servers run outside the sandbox
        "Edit(./.claude/**)",
        "Edit(./.mcp.json)",
        "WebFetch(domain:localhost)",
        "WebFetch(domain:127.0.0.1)",
        "WebFetch(domain:[::1])",
        "WebFetch(domain:0.0.0.0)",
      ],
    },
    enableAllProjectMcpServers: false,
    disableAllHooks: true,
  });
}
