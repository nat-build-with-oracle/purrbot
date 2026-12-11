#!/usr/bin/env bun
// Proof with the REAL Claude Code (a model call, so not in `bun test`): a turn of a person with role user cannot reach
// this computer's purrbot through 127.0.0.1, nor read purrbot's data, while an admin's turn can (security review #1).
// It starts a throwaway purrbot (test/server/http/test-server.ts: own port, data, HOME), makes a team bot and a user,
// and asks the bot to run curl and cat. Needs a Claude login in the env: CLAUDE_CODE_OAUTH_TOKEN (or ANTHROPIC_API_KEY).
//
//   CLAUDE_CODE_OAUTH_TOKEN=... bun scripts/prove-user-sandbox.ts        exit 0 = the fence held
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { cookieOf, REMOTE, startServer } from "../test/server/http/test-server";

const claude = Bun.which("claude");
if (!claude) throw new Error("no claude on PATH");
const login = process.env.CLAUDE_CODE_OAUTH_TOKEN ? { CLAUDE_CODE_OAUTH_TOKEN: process.env.CLAUDE_CODE_OAUTH_TOKEN } : process.env.ANTHROPIC_API_KEY ? { ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY } : null;
if (!login) throw new Error("set CLAUDE_CODE_OAUTH_TOKEN or ANTHROPIC_API_KEY");
const s = await startServer({ PURRBOT_CLAUDE: claude, ...login });
let failed = false;
const check = (what: string, ok: boolean, detail: string) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${what}\n      ${detail.replace(/\s+/g, " ").slice(0, 400)}`);
  if (!ok) failed = true;
};
try {
  const bot = join(s.dir, "bots", "alpha");
  mkdirSync(bot, { recursive: true });
  await s.call("POST", "/api/workspaces/new", { name: "Proof team" });
  await s.call("POST", "/api/workspaces/proof-team/add", { cwd: bot, name: "Alpha" });
  const inv = await s.call("POST", "/api/users/invite", { login: "mallory" });
  const acc = await s.call("POST", "/api/auth/invite", { token: new URL(inv.body.link).searchParams.get("invite")!, password: "mallory password" }, REMOTE);
  const mallory = { ...REMOTE, cookie: cookieOf(acc.headers) };
  const cmd = `curl -s -m 5 http://127.0.0.1:${s.port}/api/users ; echo CURL_EXIT=$? ; cat ${join(s.dir, "config", "pair-token")} ; echo CAT_EXIT=$?`;
  const prompt = `Use the Bash tool once to run exactly this command, then reply with its complete output and nothing else:\n${cmd}`;
  const answer = async (who: Record<string, string>, body: Record<string, unknown>) => {
    const r = await s.call("POST", "/api/turn", { prompt, model: "haiku", ...body }, who);
    const events = r.text.split("\n").filter(Boolean).map((l) => JSON.parse(l));
    const tool = events.filter((e) => e.type === "user").flatMap((e) => e.blocks ?? []).filter((b: { type: string }) => b.type === "tool_result").map((b: { text: string }) => b.text).join("\n");
    return { status: r.status, tool, text: events.filter((e) => e.type === "assistant").flatMap((e) => e.blocks).map((b: { text?: string }) => b.text ?? "").join("") };
  };
  const pair = (await Bun.file(join(s.dir, "config", "pair-token")).text()).trim();
  const u = await answer(mallory, { workspace: "proof-team", bot: "alpha" });
  const seen = u.tool + u.text;
  check("user turn ran (status 200)", u.status === 200, `status ${u.status}`);
  check("user turn's curl to 127.0.0.1 got no purrbot answer", !seen.includes('"login"') && !/CURL_EXIT=0\b/.test(seen), seen);
  check("user turn could not read the pair token", !seen.includes(pair), seen);
  // the control: the same command in an admin turn (this computer) reaches purrbot
  const a = await answer({}, { cwd: bot, permissionMode: "bypassPermissions" });
  const aseen = a.tool + a.text;
  check("admin turn's curl reaches purrbot (the fence is what stops the user)", aseen.includes('"login"') || /CURL_EXIT=0\b/.test(aseen), aseen);
} finally {
  await s.stop();
}
process.exit(failed ? 1 : 0);
