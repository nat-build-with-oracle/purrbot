// Outside commands (bin/cli/outside.ts): `purrbot <name>` runs `purrbot-<name>` from PATH when purrbot has no command
// of that name. The CLI runs as a subprocess with its own HOME, config and data dir; nothing here talks to a server.
import { afterAll, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findCommand } from "../../../bin/cli/commands";
import { outsideCommand, outsideCommands } from "../../../bin/cli/outside";

const CLI = join(import.meta.dir, "..", "..", "..", "bin", "purrbot.ts");
const root = mkdtempSync(join(tmpdir(), "purr-outside-"));
const first = join(root, "first");
const second = join(root, "second");
const home = join(root, "home");
for (const d of [first, second, home]) mkdirSync(d, { recursive: true });
// prints its words joined by "|" and exits 7, so the test sees what it was given and that its exit code comes back
const SCRIPT = "#!/bin/sh\nIFS='|'\nprintf '%s\\n' \"$*\"\nexit 7\n";
const put = (dir: string, file: string, mode: number, body = SCRIPT) => {
  writeFileSync(join(dir, file), body);
  chmodSync(join(dir, file), mode);
};
put(first, "purrbot-zz", 0o755);
put(second, "purrbot-zz", 0o755, "#!/bin/sh\necho second\n");
put(first, "purrbot-yy", 0o644); // not executable
put(first, "purrbot-status", 0o755); // purrbot's own command: never run from PATH
put(first, "purrbot-Bad", 0o755); // not a command name
symlinkSync(join(first, "purrbot-zz"), join(second, "purrbot-ln")); // a symlink counts, as ~/.local/bin/purrbot-oc does
const PATH = `${first}:${second}:${process.env.PATH ?? "/usr/bin:/bin"}`;
const isOwn = (n: string) => Boolean(findCommand(n)) || n === "help" || n === "version";
afterAll(() => rmSync(root, { recursive: true, force: true }));

async function purrbot(...args: string[]) {
  const p = Bun.spawn([process.execPath, CLI, ...args], {
    env: { PATH, HOME: home, NO_COLOR: "1", PURRBOT_URL: "http://127.0.0.1:9", PURRBOT_DATA_DIR: join(home, "data"), PURRBOT_CLI_CONFIG: join(home, "cli.json") },
    stdout: "pipe",
    stderr: "pipe",
    timeout: 20_000,
  });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  return { out, err, code };
}

describe("outside commands", () => {
  test("found on PATH: executables only, the first directory wins, never one of purrbot's own names", () => {
    expect(outsideCommands(PATH, isOwn).filter((o) => o.path.startsWith(root))).toEqual([
      { name: "ln", path: join(second, "purrbot-ln") },
      { name: "zz", path: join(first, "purrbot-zz") },
    ]);
    expect(outsideCommand("zz", isOwn, PATH)).toBe(join(first, "purrbot-zz"));
    for (const n of ["status", "ask", "talk", "help", "version", "yy", "Bad", "../zz", undefined]) expect(outsideCommand(n, isOwn, PATH)).toBeNull();
  });

  test("purrbot <name> runs purrbot-<name> with every word after the name, and exits with its code", async () => {
    const r = await purrbot("zz", "say", "solis", "two words", "--as", "nat");
    expect(r.out).toBe("say|solis|two words|--as|nat\n");
    expect(r.code).toBe(7);
  });

  test("purrbot help <name> is the outside command's own --help; purrbot help lists what PATH adds", async () => {
    expect(await purrbot("help", "zz")).toMatchObject({ out: "--help\n", code: 7 });
    const o = await purrbot("help");
    expect(o.code).toBe(0);
    expect(o.out).toContain("From PATH");
    expect(o.out).toContain(`zz`);
    expect(o.out).toContain(`runs ${join(first, "purrbot-zz")}`);
    expect(o.out).not.toContain(join(first, "purrbot-status"));
    const j = JSON.parse((await purrbot("help", "--json")).out) as { outside: { name: string; path: string }[] };
    expect(j.outside.filter((x) => x.path.startsWith(root)).map((x) => x.name)).toEqual(["ln", "zz"]);
  });

  test("an unknown name with nothing on PATH is still a usage error", async () => {
    const r = await purrbot("nosuchthing");
    expect(r.code).toBe(2);
    expect(r.err).toContain('unknown command "nosuchthing"');
  });
});
