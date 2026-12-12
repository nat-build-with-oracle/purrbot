// The thClaws engine's ACP agent, spoken to over stdin/stdout the way purrbot's client (server/engines/acp.ts) does,
// with a stand-in thclaws (test/fixtures/fake-thclaws.ts) that logs what it was given.
import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { childEnv, defaultModel, promptArgs, readStderr, toolFlags } from "./thclaws";

const FAKE = join(import.meta.dir, "..", "..", "test", "fixtures", "fake-thclaws.ts");
const root = mkdtempSync(join(tmpdir(), "purr-thclaws-"));
const real = realpathSync(root); // thclaws runs in the folder as the system names it (/private/var on macOS)
const LOG = join(root, "thclaws.log");
const env = {
  PATH: process.env.PATH ?? "",
  HOME: root,
  THCLAWS_BIN: FAKE,
  FAKE_THCLAWS_LOG: LOG,
  PURRBOT_PLUGIN_DATA: join(root, "data"),
  PURRBOT_PLUGIN_SETTINGS: "{}",
  PURRBOT_SECRET_NOTHING: "stays-with-purrbot",
  // purrbot's Z.ai provider, as a turn's env carries it (Claude Code's names)
  ANTHROPIC_BASE_URL: "https://api.z.ai/api/anthropic",
  ANTHROPIC_AUTH_TOKEN: "zai-test-key",
  ANTHROPIC_MODEL: "glm-5.4",
};

type Msg = { id?: number; method?: string; params?: any; result?: any; error?: { code: number; message: string } };
function agent() {
  const p = Bun.spawn([process.execPath, join(import.meta.dir, "acp.ts")], { cwd: root, env, stdin: "pipe", stdout: "pipe", stderr: "pipe" });
  const seen: Msg[] = [];
  const waiting = new Map<number, (m: Msg) => void>();
  let next = 0;
  void (async () => {
    const dec = new TextDecoder();
    let rest = "";
    for await (const c of p.stdout) {
      const lines = (rest + dec.decode(c, { stream: true })).split("\n");
      rest = lines.pop() ?? "";
      for (const l of lines.filter(Boolean)) {
        const m = JSON.parse(l) as Msg;
        if (m.id !== undefined && !m.method) waiting.get(m.id)?.(m);
        else seen.push(m);
      }
    }
  })();
  const rpc = (method: string, params: unknown) =>
    new Promise<Msg>((res) => {
      const id = ++next;
      waiting.set(id, res);
      p.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    });
  return { p, seen, rpc, stop: () => (p.stdin.end(), p.exited) };
}
const runs = () =>
  readFileSync(LOG, "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l) as { args: string[]; prompt: string; cwd: string; zai: string | null });

let a = agent();
let session = "";
afterAll(async () => {
  await a.stop();
});

describe("the thClaws ACP agent", () => {
  test("initialize, then a new session offers the permission modes and names its model", async () => {
    expect((await a.rpc("initialize", { protocolVersion: 1, clientCapabilities: {} })).result).toMatchObject({ protocolVersion: 1, agentInfo: { name: "thclaws" } });
    const r = await a.rpc("session/new", { cwd: root, mcpServers: [] });
    session = r.result.sessionId;
    expect(session).toMatch(/^[0-9a-f-]{36}$/);
    expect(r.result.modes.currentModeId).toBe("default");
    expect(r.result.modes.availableModes.map((m: { id: string }) => m.id)).toEqual(["default", "acceptEdits", "bypassPermissions", "plan"]);
    expect(r.result.models.currentModelId).toBe("zai/glm-5.4");
  });

  test("a prompt streams the answer and the tool call, counts tokens, and keeps thclaws's session", async () => {
    const r = await a.rpc("session/prompt", { sessionId: session, prompt: [{ type: "text", text: "hello there" }] });
    expect(r.result).toEqual({ stopReason: "end_turn", usage: { input_tokens: 1200, output_tokens: 40, cache_read_input_tokens: 1000 } });
    const u = a.seen.filter((m) => m.method === "session/update").map((m) => m.params.update);
    expect(u.find((x) => x.sessionUpdate === "tool_call")).toMatchObject({ toolCallId: "tc-1", title: "Ls", kind: "read", status: "in_progress", rawInput: { path: real } });
    expect(u.find((x) => x.sessionUpdate === "tool_call_update")).toMatchObject({ toolCallId: "tc-1", status: "completed" });
    expect(u.filter((x) => x.sessionUpdate === "agent_message_chunk").map((x) => x.content.text).join("")).toBe("สวัสดี first: hello there\n");
    const [run] = runs();
    expect(run.prompt).toBe("hello there");
    expect(run.cwd).toBe(real);
    // the Z.ai provider's key, as thclaws reads it; read-only tools in the default (ask) mode
    expect(run.zai).toBe("zai-test-key");
    expect(run.args).toEqual(["-p", "--prompt-file", "-", "-m", "zai/glm-5.4", "--permission-mode", "auto", "--allowed-tools", "Read,Ls,Glob,Grep,TodoWrite"]);
    const kept = JSON.parse(readFileSync(join(root, "data", "sessions", `${session}.json`), "utf8"));
    expect(kept).toMatchObject({ id: session, thclaws: "sess-fake0001", mode: "default" });
  });

  test("the mode picks the tools, the turn's model wins, and the next prompt resumes thclaws's session", async () => {
    expect((await a.rpc("session/set_mode", { sessionId: session, modeId: "bypassPermissions" })).result).toEqual({});
    expect((await a.rpc("session/set_config_option", { sessionId: session, configId: "model", value: "zai/glm-5.3-flash" })).result).toEqual({});
    const r = await a.rpc("session/prompt", { sessionId: session, prompt: [{ type: "text", text: "and again" }] });
    expect(r.result.stopReason).toBe("end_turn");
    expect(runs().at(-1)!.args).toEqual(["-p", "--prompt-file", "-", "-m", "zai/glm-5.3-flash", "--resume", "sess-fake0001", "--accept-all"]);
    expect((await a.rpc("session/set_mode", { sessionId: session, modeId: "yolo" })).error?.code).toBe(-32602);
  });

  test("a new agent process resumes the session from its file", async () => {
    await a.stop();
    a = agent();
    await a.rpc("initialize", { protocolVersion: 1, clientCapabilities: {} });
    const r = await a.rpc("session/resume", { sessionId: session, cwd: root, mcpServers: [] });
    expect(r.result.modes.currentModeId).toBe("bypassPermissions");
    expect(r.result.models.currentModelId).toBe("zai/glm-5.3-flash");
    await a.rpc("session/prompt", { sessionId: session, prompt: [{ type: "text", text: "third" }] });
    expect(runs().at(-1)!.args).toContain("sess-fake0001");
    expect((await a.rpc("session/resume", { sessionId: "11111111-2222-3333-4444-555555555555", cwd: root })).error?.code).toBe(-32002);
  });

  test("thclaws's own error comes back as the prompt's error, colour codes out", async () => {
    const r = await a.rpc("session/prompt", { sessionId: session, prompt: [{ type: "text", text: "please FAIL" }] });
    expect(r.error?.message).toBe("error: config error: no API key found for provider 'zai' — set ZAI_API_KEY");
    expect((await a.rpc("session/prompt", { sessionId: session, prompt: [] })).error?.message).toBe("an empty prompt");
    expect((await a.rpc("nope", {})).error?.code).toBe(-32601);
  });

  test("purrbot's own variables never reach thclaws", () => {
    const seen = readFileSync(LOG, "utf8");
    expect(seen).not.toContain("stays-with-purrbot");
  });
});

describe("thclaws.ts", () => {
  test("stderr lines", () => {
    expect(readStderr('[tool] Bash {"command":"ls -la"}')).toEqual({ tool: { name: "Bash", input: { command: "ls -la" } } });
    expect(readStderr("[tool] TodoWrite")).toEqual({ tool: { name: "TodoWrite", input: {} } });
    expect(readStderr("[session] saved sess-18f058014ccd6668")).toEqual({ session: "sess-18f058014ccd6668" });
    expect(readStderr("[tokens: 176741in (176640 cached)/44out (25 thinking) · 2.5s]")).toEqual({ tokens: { input: 176741, cached: 176640, output: 44 } });
    expect(readStderr("[tokens: 88334in/23out (21 thinking) · 4.9s]")).toEqual({ tokens: { input: 88334, cached: 0, output: 23 } });
    expect(readStderr("[run] model=zai/glm-5.3-flash · permissions=auto · 62 tools: ...")).toBeNull();
    expect(readStderr("\x1b[31merror: boom\x1b[0m")).toEqual({ other: "error: boom" });
  });
  test("modes, models and keys", () => {
    expect(toolFlags("plan")).toEqual(toolFlags("default"));
    expect(toolFlags("acceptEdits").at(-1)).toBe("Read,Ls,Glob,Grep,TodoWrite,Write,Edit");
    expect(promptArgs({ mode: "bypassPermissions" })).toEqual(["-p", "--prompt-file", "-", "--accept-all"]);
    expect(defaultModel({ ANTHROPIC_BASE_URL: "https://api.z.ai/api/anthropic" })).toBe("zai/glm-5.4");
    expect(defaultModel({ ANTHROPIC_BASE_URL: "https://api.z.ai/api/anthropic", ANTHROPIC_MODEL: "glm-5.3" }, "")).toBe("zai/glm-5.3");
    expect(defaultModel({ ANTHROPIC_BASE_URL: "https://api.z.ai/api/anthropic" }, "deepseek/deepseek-v4")).toBe("deepseek/deepseek-v4");
    expect(defaultModel({ CLAUDE_CODE_OAUTH_TOKEN: "x" })).toBeUndefined();
    // only a Z.ai address hands its key over; another gateway's token stays where it is
    expect(childEnv({ ANTHROPIC_BASE_URL: "https://gateway.example/anthropic", ANTHROPIC_AUTH_TOKEN: "k" }).ZAI_API_KEY).toBeUndefined();
    expect(childEnv({ ANTHROPIC_BASE_URL: "https://evil-z.ai.example/x", ANTHROPIC_AUTH_TOKEN: "k" }).ZAI_API_KEY).toBeUndefined();
    expect(childEnv({ ANTHROPIC_BASE_URL: "https://api.z.ai/api/anthropic", ANTHROPIC_AUTH_TOKEN: "k" }).ZAI_API_KEY).toBe("k");
  });
});
