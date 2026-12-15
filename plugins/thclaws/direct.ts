// thClaws as a direct engine (server/lite/engines.ts): a turn with no purrbot server, `thclaws -p` in the folder.
// plugin.json names this module ("engine": {"direct": "direct.ts"}); purrbot imports it and uses `engine`.
//
// What thclaws 0.158 does (thclaws.ts has the rest, probed 2026-12-12 and again 2026-12-15):
// - the prompt on stdin (--prompt-file -), the answer streamed on stdout as plain text;
// - stderr: `[run] model=<m> · permissions=...` first, `[tool] <Name> <json>` per tool call, `[session] resumed <id>`,
//   `[tokens: ...]`, and at the end `[session] saved <id>`; an error is `error: ...` (no key: "error: config error: no
//   API key found for provider 'anthropic' — set ANTHROPIC_API_KEY", exit 1);
// - sessions in <folder>/.thclaws/state/sessions/<id>.jsonl, the first line a header {type, id, model, cwd};
// - exit 0 done, 3 --max-iterations reached, 124 --timeout.
// The session id of a NEW session is known only at its end ([session] saved), so its init event carries "" and the
// result carries the id.
// Permissions: thclaws cannot ask under -p, so purrbot's mode picks its tools (thclaws.ts toolFlags): --ask and none =
// read files only, --edits = + Write and Edit, --skip = every tool (--accept-all).
// Who writes a session: thClaws keeps no registry of live processes and herdr does not know it as an agent, so nobody
// is seen here (purrbot-lite still refuses a second lite turn on one session).
import { existsSync, readdirSync, realpathSync, statSync } from "node:fs";
import { join } from "node:path";
import type { DirectArgvPlan, DirectEngine, DirectParser, DirectSession, TurnEvent } from "../sdk";
import { defaultModel, plain, promptArgs, readStderr, thclawsBin } from "./thclaws";

const real = (dir: string) => {
  try {
    return realpathSync(dir);
  } catch {
    return dir;
  }
};
const sessionsDir = (folder: string) => join(real(folder), ".thclaws", "state", "sessions");

/** a folder's thClaws sessions, newest first */
export function thclawsSessions(folder: string): DirectSession[] {
  const dir = sessionsDir(folder);
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return [];
  }
  const out: DirectSession[] = [];
  for (const n of names) {
    if (!n.endsWith(".jsonl")) continue;
    const file = join(dir, n);
    try {
      out.push({ sessionId: n.slice(0, -6), file, mtime: statSync(file).mtimeMs, cwd: real(folder) });
    } catch {}
  }
  return out.sort((a, b) => b.mtime - a.mtime);
}

const ID = /^[\w.-]{1,80}$/;
const fileOf = (cwd: string, session: string) => (ID.test(session) ? join(sessionsDir(cwd), `${session}.jsonl`) : null);

const API_ERROR = /no API key|API key (is )?(missing|invalid)|invalid api key|unauthori[sz]ed|\b401\b|\b429\b|rate limit|quota|insufficient balance/i;

function parser(plan: DirectArgvPlan): DirectParser {
  const started = Date.now();
  let session = plan.session ?? "";
  let text = "";
  let writing = false;
  let tools = 0;
  const said: string[] = [];
  return {
    stdout(chunk) {
      const t = plain(chunk);
      if (!t) return [];
      text += t;
      const out: TurnEvent[] = writing ? [] : [{ type: "phase", phase: "writing" }];
      writing = true;
      out.push({ type: "delta", text: t });
      return out;
    },
    stderr(line) {
      const l = plain(line).trim();
      const run = /^\[run\] model=(\S+)/.exec(l);
      if (run) return [{ type: "init", sessionId: session, model: run[1], cwd: plan.cwd, claudeCode: "" }];
      const resumed = /^\[session\] resumed (\S+)/.exec(l);
      if (resumed) return ((session = resumed[1]), []);
      const r = readStderr(line);
      if (!r) return [];
      if ("tool" in r) {
        writing = false;
        return [
          { type: "phase", phase: "tool", tool: r.tool.name },
          { type: "assistant", blocks: [{ type: "tool_use", id: `tc-${++tools}`, name: r.tool.name, input: r.tool.input }] },
        ];
      }
      if ("session" in r) session = r.session;
      else if ("other" in r) said.push(r.other), said.length > 20 && said.shift();
      return [];
    },
    end(code) {
      const ms = Date.now() - started;
      const whole: TurnEvent[] = text.trim() ? [{ type: "assistant", blocks: [{ type: "text", text: text.trim() }] }] : [];
      if (code === 0) return [...whole, { type: "result", subtype: "success", isError: false, sessionId: session, ms, turns: 1, costUsd: 0 }];
      const api = said.find((l) => API_ERROR.test(l));
      if (api) return [{ type: "assistant", blocks: [{ type: "text", text: api.replace(/^error:\s*/, "") }] }, { type: "result", subtype: "error_api", isError: true, sessionId: session, ms, turns: 1, costUsd: 0 }];
      if (code === 3) return [...whole, { type: "result", subtype: "error_max_turns", isError: true, sessionId: session, ms, turns: 1, costUsd: 0 }];
      const why = said.filter((l) => /error/i.test(l)).at(-1) ?? said.at(-1) ?? "";
      return [{ type: "error", message: `thclaws -p exited with code ${code}${why ? `: ${why}` : ""}` }];
    },
  };
}

export const engine: DirectEngine = {
  id: "thclaws",
  label: "thClaws (thclaws -p)",
  bin: () => thclawsBin(),
  available() {
    const bin = thclawsBin();
    if (!bin) return { ok: false, bin: null, version: null, error: "no thclaws on PATH (or THCLAWS_BIN)" };
    const v = Bun.spawnSync([bin, "--version"], { stdout: "pipe", stderr: "pipe", timeout: 5000 });
    const version = v.exitCode === 0 ? v.stdout.toString().split("\n")[0].trim() : "";
    return version ? { ok: true, bin, version } : { ok: false, bin, version: null, error: `${bin} --version did not answer` };
  },
  sessions: thclawsSessions,
  sessionHome(folder, session) {
    const f = fileOf(folder, session);
    return f && existsSync(f) ? real(folder) : null;
  },
  sessionFile: (cwd, session) => fileOf(cwd, session),
  heldBy: async () => null,
  argv(plan) {
    const model = plan.model ?? defaultModel(process.env);
    return { argv: [plan.bin, ...promptArgs({ model, resume: plan.session, mode: plan.permissionMode ?? "default" })], stdin: plan.prompt, output: "chunks" };
  },
  parse: parser,
  apiError: (line) => API_ERROR.test(line),
};

