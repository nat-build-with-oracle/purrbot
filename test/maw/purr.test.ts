// maw purr is the purrbot CLI under another name: the same commands and answers, its own name in help and hints.
// Each run is a child process with a throwaway HOME and CLI config, against an address nothing listens on.
import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = join(import.meta.dir, "..", "..");
const VERSION = (JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { version: string }).version;
const tmp = mkdtempSync(join(tmpdir(), "maw-purr-test-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
// a port nothing listens on: bound for a moment, then let go
const closed = (() => {
  const s = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("") });
  const u = `http://127.0.0.1:${s.port}`;
  s.stop(true);
  return u;
})();

async function run(entry: "maw/purr.ts" | "bin/purrbot.ts", ...args: string[]) {
  const env: Record<string, string | undefined> = {
    ...process.env,
    HOME: join(tmp, "home"),
    PURRBOT_CLI_CONFIG: join(tmp, "cli.json"),
    PURRBOT_URL: closed,
    NO_COLOR: "1",
    TERM: "dumb",
  };
  delete env.PURRBOT_CLI_NAME;
  const p = Bun.spawn([process.execPath, join(root, entry), ...args], { cwd: tmp, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  return { out, err, code };
}

describe("maw purr", () => {
  test("says its own name; purrbot keeps its name", async () => {
    expect((await run("maw/purr.ts", "--version")).out).toStartWith(`maw purr ${VERSION}`);
    expect((await run("bin/purrbot.ts", "--version")).out).toStartWith(`purrbot ${VERSION}`);
    expect((await run("maw/purr.ts", "help")).out).toStartWith(`maw purr ${VERSION}`);
  });

  test("a usage error names the command the way it was typed (exit 2)", async () => {
    const r = await run("maw/purr.ts", "ask");
    expect(r.code).toBe(2);
    expect(r.err).toStartWith("maw purr: ");
    expect(r.err).toContain("usage: maw purr ask ");
    expect(r.err).toContain("more: maw purr help ask");
  });

  test("no server: the same message and exit code as purrbot, its hint in maw purr's words", async () => {
    const m = await run("maw/purr.ts", "status");
    const p = await run("bin/purrbot.ts", "status");
    expect([m.code, p.code]).toEqual([1, 1]);
    expect(m.err).toBe(p.err.replaceAll("purrbot: no purrbot", "maw purr: no purrbot").replaceAll("purrbot doctor", "maw purr doctor"));
    expect(m.err).toContain(`no purrbot server answers at ${closed}`);
  });

  test("help --json: every usage line starts with maw purr", async () => {
    const j = JSON.parse((await run("maw/purr.ts", "help", "--json")).out) as { commands: { usage: string[] }[] };
    const usage = j.commands.flatMap((c) => c.usage);
    expect(usage.length).toBeGreaterThan(20);
    expect(usage.every((u) => u.startsWith("maw purr "))).toBe(true);
  });
});
