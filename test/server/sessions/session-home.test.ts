import { afterAll, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { claudeDir, claudeFile, gitRoot, projectDirName, realCwd, subNote, turnFile, turnHome } from "../../../server/sessions/session-home";

// resolved, so that the only link in these folders is the one a test makes itself
const tmp = realpathSync(mkdtempSync(join(tmpdir(), "purr-home-")));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
const projects = join(tmp, "projects");
const repo = "/opt/Code/github.com/o/repo";
const sub = `${repo}/ψ/writing/books/b1`;
// a session's transcript, where Claude Code puts it: projects/<the folder's name>/<id>.jsonl
const put = (dir: string, id: string) => {
  mkdirSync(join(projects, projectDirName(dir)), { recursive: true });
  writeFileSync(join(projects, projectDirName(dir), `${id}.jsonl`), "{}\n");
};

test("Claude Code's folder name: every char outside A-Za-z0-9 is a dash", () => {
  expect(projectDirName("/opt/Code/github.com/o/glm-oracle/ψ/writing")).toBe("-opt-Code-github-com-o-glm-oracle---writing");
});

test("a new session asked for a subfolder starts at the repo root and is told the folder", () => {
  const h = turnHome(sub, undefined, repo, projects);
  expect(h).toEqual({ cwd: repo, sub: "ψ/writing/books/b1" });
  expect(subNote(h, sub)).toContain("ψ/writing/books/b1 inside this repo");
});

test("the repo root itself, or a folder outside git, runs where asked", () => {
  expect(turnHome(repo, undefined, repo, projects)).toEqual({ cwd: repo, sub: "" });
  expect(turnHome("/tmp/x", undefined, null, projects)).toEqual({ cwd: "/tmp/x", sub: "" });
  expect(subNote({ cwd: repo, sub: "" }, repo)).toBe("");
});

test("a resumed session runs where its transcript is, so --resume finds it", () => {
  put(sub, "old-in-sub"); // made before this change, in the subfolder
  put(repo, "new-at-root"); // made after, at the root
  expect(turnHome(sub, "old-in-sub", repo, projects)).toEqual({ cwd: sub, sub: "" });
  expect(turnHome(sub, "new-at-root", repo, projects)).toEqual({ cwd: repo, sub: "ψ/writing/books/b1" });
  expect(turnHome(sub, "nowhere", repo, projects)).toEqual({ cwd: sub, sub: "" }); // unknown: leave it as asked
});

test("gitRoot finds a repo's top and gives null outside git", () => {
  const r = join(tmp, "r");
  mkdirSync(join(r, "a/b"), { recursive: true });
  Bun.spawnSync(["git", "init", "-q", r]);
  expect(gitRoot(join(r, "a/b"))?.endsWith("/r")).toBe(true);
  expect(gitRoot(tmp)).toBeNull();
});

test("a folder reached through a link (/tmp on macOS) is not mistaken for a subfolder", () => {
  const r = join(tmp, "linked");
  mkdirSync(join(r, "x"), { recursive: true });
  Bun.spawnSync(["git", "init", "-q", r]);
  const root = gitRoot(r)!; // the real path, maybe /private/var/...
  expect(turnHome(r, undefined, root, projects)).toEqual({ cwd: r, sub: "" });
  expect(turnHome(join(r, "x"), undefined, root, projects).sub).toBe("x");
});

// Claude Code files a session under the real path of the folder it ran in, so a folder reached through a link (as /tmp
// is /private/tmp on macOS) is looked up by where the link points, never by the link's own name (issue #51)
const real = join(tmp, "real");
const link = join(tmp, "link");
mkdirSync(join(real, "sub", "deeper"), { recursive: true });
symlinkSync(real, link);
// env for one test, put back after it (bun test runs every file in one process). CLAUDE_CONFIG_DIR moves Claude Code's
// projects under the temp folder, so the real HOME is never named
const claudeConfig = { CLAUDE_CONFIG_DIR: join(tmp, "claude") };
const withEnv = async (vars: Record<string, string>, f: () => unknown) => {
  const had = Object.keys(vars).map((k) => [k, process.env[k]] as const);
  Object.assign(process.env, vars);
  try {
    return await f();
  } finally {
    for (const [k, v] of had) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
};

test("a folder reached through a link: the transcript folder is named after where the link points", () =>
  withEnv(claudeConfig, () => {
    expect(realCwd(link)).toBe(real);
    expect(realCwd(join(tmp, "no-such-folder"))).toBe(join(tmp, "no-such-folder")); // cannot be read: as given
    expect(claudeDir(real)).toBe(join(tmp, "claude", "projects", projectDirName(real)));
    expect(claudeDir(link)).toBe(claudeDir(real));
    expect(claudeFile(link, "s-1")).toBe(join(tmp, "claude", "projects", projectDirName(real), "s-1.jsonl"));
    // a link anywhere in the path, not only as the folder itself
    expect(claudeFile(join(link, "sub", "deeper"), "s-2")).toBe(join(tmp, "claude", "projects", projectDirName(join(real, "sub", "deeper")), "s-2.jsonl"));
  }));

test("a turn's transcript: the cwd the init message reports, else the server's folder, resolved only where the turn ran", () =>
  withEnv(claudeConfig, () => {
    expect(turnFile({ initCwd: real, cwd: link, here: true }, "s-1")).toBe(claudeFile(real, "s-1"));
    expect(turnFile({ initCwd: undefined, cwd: link, here: true }, "s-1")).toBe(claudeFile(real, "s-1")); // no init cwd: the link is resolved here
    // a peer's turn: that machine's path as it reports it, though the same path is a link on this machine
    const asReported = join(tmp, "claude", "projects", projectDirName(link), "s-1.jsonl");
    expect(turnFile({ initCwd: link, cwd: link, here: false }, "s-1")).toBe(asReported);
    expect(turnFile({ initCwd: null, cwd: link, here: false }, "s-1")).toBe(asReported);
  }));

test("a resumed session asked for through a link runs where its transcript is", () => {
  const r = join(tmp, "git-repo");
  mkdirSync(join(r, "sub"), { recursive: true });
  Bun.spawnSync(["git", "init", "-q", r]);
  const toRepo = join(tmp, "to-repo");
  symlinkSync(r, toRepo);
  const asked = join(toRepo, "sub");
  put(join(r, "sub"), "in-both"); // the subfolder's session, filed in the root's folder too (resumed from there once)
  put(r, "in-both");
  put(r, "at-root");
  expect(turnHome(asked, "in-both", r, projects)).toEqual({ cwd: asked, sub: "" }); // the subfolder's own: found under its real path, not sent to the root
  expect(turnHome(asked, "at-root", r, projects)).toEqual({ cwd: r, sub: "sub" });
  expect(turnHome(asked, "nowhere", r, projects)).toEqual({ cwd: asked, sub: "" });
  expect(turnHome(asked, undefined, r, projects)).toEqual({ cwd: r, sub: "sub" }); // a new session: the root, as before
});

test("~/.purrbot/projects: an omp transcript is linked under the repo's folder name, every turn indexed", async () => {
  const { recordSession, purrbotHome, claudeFile } = await import("../../../server/sessions/session-home");
  process.env.PURRBOT_HOME = join(tmp, "ph");
  expect(purrbotHome()).toBe(join(tmp, "ph"));
  const omp = join(tmp, "omp-a.jsonl");
  writeFileSync(omp, "{}\n");
  const dir = recordSession({ engine: "omp", session: "s-omp", cwd: repo, file: omp, model: "glm-5.4" });
  expect(dir).toBe(join(tmp, "ph", "projects", projectDirName(repo)));
  expect(readlinkSync(join(dir, "s-omp.jsonl"))).toBe(omp);
  recordSession({ engine: "omp", session: "s-omp", cwd: repo, file: omp }); // second turn: link kept, no error
  recordSession({ engine: "cli", session: "s-cc", cwd: repo, file: claudeFile(repo, "s-cc") }); // Claude Code: index only
  expect(existsSync(join(dir, "s-cc.jsonl"))).toBe(false);
  const idx = readFileSync(join(dir, "index.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  expect(idx.map((x) => x.engine)).toEqual(["omp", "omp", "cli"]);
});

test("~/.purrbot/projects files a folder reached through a link under the name ~/.claude/projects uses", () =>
  withEnv({ ...claudeConfig, PURRBOT_HOME: join(tmp, "ph-link") }, async () => {
    const { recordSession, purrbotHome } = await import("../../../server/sessions/session-home");
    expect(purrbotHome()).toBe(join(tmp, "ph-link"));
    const file = claudeFile(link, "s-link");
    const dir = recordSession({ engine: "cli", session: "s-link", cwd: link, file });
    expect(dir).toBe(join(tmp, "ph-link", "projects", projectDirName(real)));
    expect(basename(dir)).toBe(basename(dirname(claudeFile(link, "s-link")))); // the name ~/.claude/projects gives this folder
    const last = JSON.parse(readFileSync(join(dir, "index.jsonl"), "utf8").trim().split("\n").at(-1)!);
    expect(last).toMatchObject({ session: "s-link", cwd: link, file }); // the folder as asked, and the transcript's real path
    expect(existsSync(file)).toBe(false); // Claude Code writes it; this only points at it
  }));
