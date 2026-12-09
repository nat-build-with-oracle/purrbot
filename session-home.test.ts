import { afterAll, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gitRoot, projectDirName, subNote, turnHome } from "./session-home";

const tmp = mkdtempSync(join(tmpdir(), "purr-home-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
const projects = join(tmp, "projects");
const repo = "/opt/Code/github.com/o/repo";
const sub = `${repo}/ψ/writing/books/b1`;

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
  const put = (dir: string, id: string) => {
    mkdirSync(join(projects, projectDirName(dir)), { recursive: true });
    writeFileSync(join(projects, projectDirName(dir), `${id}.jsonl`), "{}\n");
  };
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

test("~/.purrbot/projects: an omp transcript is linked under the repo's folder name, every turn indexed", async () => {
  const { recordSession, purrbotHome, claudeFile } = await import("./session-home");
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
