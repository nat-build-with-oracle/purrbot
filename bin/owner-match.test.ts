// A target written owner/repo is that oracle or nothing (issue #76). `purrbot ask nat-build-with-oracle/people-oracle`
// ran in laris-co/people-oracle: the fallback that searches the ghq tree compared only the repo name. These run the
// real CLI with --dry (nothing is sent) against a stand-in server, with a PATH that has a fake `ghq` listing repos made
// here and no `maw`, so neither this machine's ghq tree nor its maw registry is read. HOME is a temp folder.
import { afterAll, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const root = join(import.meta.dir, "..");
const tmp = realpathSync(mkdtempSync(join(tmpdir(), "purr-owner-")));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
const home = join(tmp, "home");
mkdirSync(home);

// a ghq checkout: <ghq>/github.com/<owner>/<repo>, with an origin remote (remote: another owner/repo than its path)
const ghq = join(tmp, "ghq");
const repos: string[] = [];
function repo(path: string, remote?: string | null) {
  const dir = join(ghq, "github.com", path);
  mkdirSync(dir, { recursive: true });
  const git = (...a: string[]) => Bun.spawnSync(["git", "-C", dir, ...a], { stdout: "ignore", stderr: "ignore" });
  git("init", "-q");
  if (remote !== null) git("remote", "add", "origin", `git@github.com:${remote ?? path}.git`);
  repos.push(dir);
  return dir;
}
const people = repo("laris-co/people-oracle");
const moved = repo("old-org/moved-oracle", "new-org/moved-oracle"); // path says old-org, remote says new-org
const local = repo("solo/local-oracle", null); // no remote: judged by its path

// PATH: a fake ghq, plus git and bun; no maw
const bin = join(tmp, "bin");
mkdirSync(bin);
writeFileSync(join(bin, "ghq"), `#!/bin/sh\nprintf '%s\\n' ${repos.map((r) => `'${r}'`).join(" ")}\n`);
chmodSync(join(bin, "ghq"), 0o755);
const PATH = [bin, dirname(Bun.which("git")!), dirname(process.execPath), "/usr/bin", "/bin"].join(":");

async function dry(ref: string): Promise<{ code: number; out: string; err: string }> {
  const server = Bun.serve({
    hostname: "localhost",
    port: 0,
    fetch(req) {
      const p = new URL(req.url).pathname;
      if (p === "/api/herdr" || p === "/api/sessions") return Response.json([]);
      if (p === "/api/peer") return Response.json({ local: true });
      return Response.json({ error: `the stand-in has no ${p}` }, { status: 404 });
    },
  });
  const env: Record<string, string | undefined> = {
    HOME: home,
    PATH,
    PURRBOT_URL: server.url.origin,
    PURRBOT_DATA_DIR: join(home, "data"),
    PURRBOT_HOME: join(home, "purrbot"),
    PURRBOT_CLI_CONFIG: join(home, "cli.json"),
    NO_COLOR: "1",
  };
  const p = Bun.spawn([process.execPath, join(root, "bin", "purrbot.ts"), "ask", ref, "hi", "--dry"], { cwd: tmp, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const kill = setTimeout(() => p.kill(), 30_000);
  const [code, out, err] = await Promise.all([p.exited, new Response(p.stdout).text(), new Response(p.stderr).text()]);
  clearTimeout(kill);
  server.stop(true);
  return { code, out, err };
}

test("owner/repo of another org with the same repo name: not found, and the near miss is named", async () => {
  const r = await dry("nat-build-with-oracle/people-oracle");
  expect(r.code).not.toBe(0);
  expect(r.err).toContain(`"nat-build-with-oracle/people-oracle" is not on this machine (laris-co/people-oracle has that name, another owner)`);
  expect(r.err).toContain("ghq get nat-build-with-oracle/people-oracle");
  expect(r.err).not.toContain("plan:");
}, 60_000);

test("the right owner/repo, and a bare name, still find it", async () => {
  for (const ref of ["laris-co/people-oracle", "Laris-Co/People", "people"]) {
    const r = await dry(ref);
    expect(r.code, r.err).toBe(0);
    expect(r.err).toContain(`-> ${people}`);
  }
}, 60_000);

test("path and remote disagree: only a ref matching both is that oracle", async () => {
  // the path says old-org, the remote says new-org: neither name alone is enough
  for (const ref of ["old-org/moved-oracle", "new-org/moved-oracle"]) {
    const r = await dry(ref);
    expect(r.code).not.toBe(0);
    expect(r.err).toContain("is not on this machine");
  }
  expect((await dry("moved")).err).toContain(`-> ${moved}`); // a bare name has no owner to check
}, 60_000);

test("a folder with no remote is judged by its path", async () => {
  expect((await dry("solo/local-oracle")).err).toContain(`-> ${local}`);
  expect((await dry("other/local-oracle")).code).not.toBe(0);
}, 60_000);
