// A target written owner/repo is that oracle or nothing (issue #76). `purrbot ask nat-build-with-oracle/people-oracle`
// ran in laris-co/people-oracle: the fallback that searches the ghq tree compared only the repo name. These run the
// real CLI with --dry (nothing is sent) against a stand-in server, with a PATH that has a fake `ghq` listing repos made
// here and no `maw`, so neither this machine's ghq tree nor its maw registry is read. HOME is a temp folder.
import { afterAll, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const root = join(import.meta.dir, "..", "..");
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
const sbsVolt = repo("Soul-Brews-Studio/volt-oracle"); // the --prefer tests: the one "volt" outside laris-co

// PATH: a fake ghq, plus git and bun; no maw (a second PATH adds a fake maw-cli, below)
const bin = join(tmp, "bin");
mkdirSync(bin);
writeFileSync(join(bin, "ghq"), `#!/bin/sh\nprintf '%s\\n' ${repos.map((r) => `'${r}'`).join(" ")}\n`);
chmodSync(join(bin, "ghq"), 0o755);
const PATH = [bin, dirname(Bun.which("git")!), dirname(process.execPath), "/usr/bin", "/bin"].join(":");

// a stand-in maw-cli: maw is a link to <mawcli>/cli.ts, beside it the two modules purrbot loads in process. Its registry
// knows "people" (laris-co) and two "pulse" oracles; cli.ts itself fails, so a result proves the modules were used.
const mawcli = join(tmp, "maw-cli");
const mawBin = join(tmp, "maw-bin");
mkdirSync(mawcli);
mkdirSync(mawBin);
writeFileSync(join(mawcli, "cli.ts"), "#!/usr/bin/env bun\nprocess.exit(9);\n");
chmodSync(join(mawcli, "cli.ts"), 0o755);
const registry = [
  { name: "people", org: "laris-co", repo: "people-oracle", localPath: people },
  { name: "pulse", org: "laris-co", repo: "pulse-oracle", localPath: people },
  { name: "pulse", org: "other", repo: "pulse-oracle", localPath: people },
  // three "volt": two in laris-co, one elsewhere (the --prefer tests)
  { name: "volt", org: "laris-co", repo: "volt-oracle", localPath: people },
  { name: "volt", org: "laris-co", repo: "volt", localPath: people },
  { name: "volt", org: "Soul-Brews-Studio", repo: "volt-oracle", localPath: sbsVolt },
];
writeFileSync(join(mawcli, "mod.readOracleRegistry.ts"), `export function readOracleRegistry() { return ${JSON.stringify(registry)}; }\n`);
writeFileSync(
  join(mawcli, "mod.resolveOracle.ts"),
  `export function resolveOracle(o, t) {
  const w = t.toLowerCase();
  const by = (f, how) => { const m = o.filter(f); return m.length === 1 ? { kind: "found", oracle: m[0], how } : m.length > 1 ? { kind: "ambiguous", candidates: m } : null; };
  return by((x) => x.name === w, "name") ?? by((x) => (x.org + "/" + x.repo).toLowerCase() === w, "slug") ?? { kind: "none" };
}\n`,
);
Bun.spawnSync(["ln", "-s", join(mawcli, "cli.ts"), join(mawBin, "maw")]);

// a stand-in maw-cli with the oracle-lookup SDK (maw-cli #75): sdk.ts beside cli.ts. Its locate() holds the rules, so
// purrbot must pass its answer through untouched. With no prefer passed it uses maw's own saved orgs, here "other"; the
// prefer purrbot passed is echoed in the answer's org so a test can see it. "acme" stays two rows (a case duplicate the
// real SDK folds) to prove purrbot no longer folds them itself. The mod files sit beside it for the version test.
function sdkStandIn(version: number): string {
  const dir = join(tmp, `maw-cli-sdk${version}`);
  const binDir = join(tmp, `maw-bin-sdk${version}`);
  mkdirSync(dir);
  mkdirSync(binDir);
  writeFileSync(join(dir, "cli.ts"), "#!/usr/bin/env bun\nprocess.exit(9);\n");
  chmodSync(join(dir, "cli.ts"), 0o755);
  const rows = [...registry, { name: "acme", org: "Acme", repo: "acme-oracle", localPath: "" }, { name: "acme", org: "acme", repo: "acme-oracle", localPath: people }];
  writeFileSync(
    join(dir, "sdk.ts"),
    `export const SDK_VERSION = ${version};
const rows = ${JSON.stringify(rows)};
export function locate(name, opts = {}) {
  const prefer = opts.prefer ?? ["other"];
  const w = name.toLowerCase();
  const tiers = [["name", (x) => x.name === w], ["slug", (x) => (x.org + "/" + x.repo).toLowerCase() === w]];
  for (const [how, f] of tiers) {
    const m = rows.filter(f);
    if (!m.length) continue;
    if (m.length === 1) return { kind: "found", oracle: m[0], how };
    for (const want of prefer) {
      const kept = m.filter((x) => x.org.toLowerCase() === want.toLowerCase());
      if (kept.length === 1) return { kind: "found", oracle: kept[0], how, org: kept[0].org, passedOver: m.filter((x) => x !== kept[0]) };
      if (kept.length) return { kind: "ambiguous", candidates: kept, how, org: kept[0].org };
    }
    return { kind: "ambiguous", candidates: m, how };
  }
  return { kind: "none" };
}
`,
  );
  writeFileSync(join(dir, "mod.readOracleRegistry.ts"), readFileSync(join(mawcli, "mod.readOracleRegistry.ts")));
  writeFileSync(join(dir, "mod.resolveOracle.ts"), readFileSync(join(mawcli, "mod.resolveOracle.ts")));
  Bun.spawnSync(["ln", "-s", join(dir, "cli.ts"), join(binDir, "maw")]);
  return binDir;
}
const sdkBin = sdkStandIn(1);
const futureSdkBin = sdkStandIn(99);

async function dry(ref: string, cmd: "ask" | "locate" = "ask", withMaw: boolean | string = false, extra: string[] = []): Promise<{ code: number; out: string; err: string }> {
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
    PATH: withMaw ? `${typeof withMaw === "string" ? withMaw : mawBin}:${PATH}` : PATH,
    PURRBOT_URL: server.url.origin,
    PURRBOT_DATA_DIR: join(home, "data"),
    PURRBOT_HOME: join(home, "purrbot"),
    PURRBOT_CLI_CONFIG: join(home, "cli.json"),
    NO_COLOR: "1",
  };
  const p = Bun.spawn([process.execPath, join(root, "bin", "purrbot.ts"), ...(cmd === "ask" ? ["ask", ref, "hi", "--dry"] : ["locate", ref].filter(Boolean)), ...extra], { cwd: tmp, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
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

test("maw-cli's resolver runs in process: found by name and by slug, ambiguous names listed, owner still checked", async () => {
  const name = await dry("people", "locate", true);
  expect(name.code, name.err).toBe(0);
  expect(name.out).toBe(`people\tlaris-co/people-oracle\t${people}\tmaw-cli locate, by name\n`);
  expect((await dry("laris-co/people-oracle", "locate", true)).out).toContain("maw-cli locate, by slug");
  const amb = await dry("pulse", "locate", true);
  expect(amb.code).not.toBe(0);
  expect(amb.err).toContain("'pulse' matches 2 oracles");
  expect(amb.err).toContain("purrbot locate other/pulse-oracle");
  // the registry knows laris-co/people-oracle, not this owner: not found, the near miss named
  const other = await dry("nat-build-with-oracle/people-oracle", "locate", true);
  expect(other.code).not.toBe(0);
  expect(other.err).toContain("is not on this machine (laris-co/people-oracle has that name, another owner)");
}, 60_000);

test("ask and locate agree on where a name goes", async () => {
  const a = await dry("people", "ask", true);
  expect(a.err).toContain(`-> ${people}`);
  expect((await dry("people", "locate", true)).out).toContain(`\t${people}\t`);
}, 60_000);

// Nat 2026-12-10: "eliminate ... Soul-Brews-Studio/odin-oracle ... use only from laris-co". The orgs saved with
// `locate --prefer` win when a name is in several orgs; the other orgs' matches are not offered.
test("locate --prefer: the saved org wins a name in several orgs, other orgs are not offered, none clears it", async () => {
  const cli = join(home, "cli.json");
  rmSync(cli, { force: true });
  const set = await dry("", "locate", true, ["--prefer", "laris-co"]);
  expect(set.code, set.err).toBe(0);
  expect(JSON.parse(readFileSync(cli, "utf8")).prefer).toEqual(["laris-co"]);
  expect(set.err).toContain("prefer: laris-co first");

  const one = await dry("pulse", "locate", true); // laris-co has one pulse: the answer, and what was passed over
  expect(one.code, one.err).toBe(0);
  expect(one.out).toBe(`pulse\tlaris-co/pulse-oracle\t${people}\tmaw-cli locate, by name: laris-co first, not other/pulse-oracle\n`);
  expect((await dry("pulse", "ask", true)).err).toContain(`-> ${people}`); // ask goes the same way

  const two = await dry("volt", "locate", true); // laris-co has two: listed, and only those two
  expect(two.code).not.toBe(0);
  expect(two.err).toContain("'volt' matches 2 oracles in laris-co");
  expect(two.err).toContain("purrbot locate laris-co/volt-oracle");
  expect(two.err).toContain("purrbot locate laris-co/volt\n");
  expect(two.err).not.toContain("Soul-Brews-Studio");
  expect((await dry("Soul-Brews-Studio/volt-oracle", "locate", true)).out).toContain("maw-cli locate, by slug"); // still reachable by its full name

  const order = await dry("pulse", "locate", true, ["--prefer", "nobody,other"]); // in order: the first org that has a match
  expect(order.out).toContain("other/pulse-oracle");
  expect(order.out).toContain("other first, not laris-co/pulse-oracle");

  const off = await dry("", "locate", true, ["--prefer", "none"]);
  expect(off.code, off.err).toBe(0);
  expect(JSON.parse(readFileSync(cli, "utf8")).prefer).toBeUndefined();
  expect((await dry("pulse", "locate", true)).err).toContain("'pulse' matches 2 oracles:");

  const bad = await dry("", "locate", true, ["--prefer", "laris co"]);
  expect(bad.code).not.toBe(0);
  expect(bad.err).toContain("--prefer takes GitHub orgs");
}, 120_000);

// maw-cli #75: the SDK beside cli.ts is used when its SDK_VERSION is one purrbot speaks; its answer is purrbot's answer.
test("maw-cli's SDK: found, passed over, and ambiguous come from its locate(); cli.json prefer is passed to it", async () => {
  const cli = join(home, "cli.json");
  rmSync(cli, { force: true });
  const name = await dry("people", "locate", sdkBin);
  expect(name.code, name.err).toBe(0);
  expect(name.out).toBe(`people\tlaris-co/people-oracle\t${people}\tmaw-cli locate, by name\n`);

  // nothing saved in purrbot: maw's own saved orgs decide (the stand-in's "other")
  const mawDefault = await dry("pulse", "locate", sdkBin);
  expect(mawDefault.code, mawDefault.err).toBe(0);
  expect(mawDefault.out).toContain("maw-cli locate, by name: other first, not laris-co/pulse-oracle");

  // purrbot's saved orgs are passed as locate(name, { prefer })
  expect((await dry("", "locate", sdkBin, ["--prefer", "laris-co"])).code).toBe(0);
  const one = await dry("pulse", "locate", sdkBin);
  expect(one.out).toBe(`pulse\tlaris-co/pulse-oracle\t${people}\tmaw-cli locate, by name: laris-co first, not other/pulse-oracle\n`);
  expect((await dry("pulse", "ask", sdkBin)).err).toContain(`-> ${people}`);
  const two = await dry("volt", "locate", sdkBin);
  expect(two.code).not.toBe(0);
  expect(two.err).toContain("'volt' matches 2 oracles in laris-co");
  expect(two.err).not.toContain("Soul-Brews-Studio");

  // purrbot's own copy of the one-row-per-repo rule is not applied on top of the SDK
  const acme = await dry("acme", "locate", sdkBin);
  expect(acme.code).not.toBe(0);
  expect(acme.err).toContain("'acme' matches 2 oracles");

  // the explicit owner check still applies to the SDK's answer
  const other = await dry("nat-build-with-oracle/people-oracle", "locate", sdkBin);
  expect(other.code).not.toBe(0);
  expect(other.err).toContain("is not on this machine (laris-co/people-oracle has that name, another owner)");
  rmSync(cli, { force: true });
}, 120_000);

test("an SDK_VERSION purrbot does not speak: the mod files beside it are used, with purrbot's rules", async () => {
  rmSync(join(home, "cli.json"), { force: true });
  const amb = await dry("pulse", "locate", futureSdkBin);
  expect(amb.code).not.toBe(0);
  expect(amb.err).toContain("'pulse' matches 2 oracles:"); // the stand-in SDK would have picked "other"
  expect((await dry("people", "locate", futureSdkBin)).out).toContain("maw-cli locate, by name");
}, 60_000);
