// Charter build (Nat 2026-11-29: "ตอนสร้าง bot ใหม่มันก็ต้องไปอัปเดตใน Charter File ด้วย ... จะได้ migrate ไปมาหรือ commit ได้").
// Adding a member writes it into the charter as a git commit, never into the charter's own checkout (other agents use
// it): a separate worktree on a new branch, the team file edited as text (comments and order kept), then
// oracles/<name>/config.yaml, one commit. The branch is left for the human to push / PR; nothing is pushed here.
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "fs";
import { dirname, join, relative } from "path";
import { homedir } from "os";

export type NewMember = { name: string; role?: string; body?: string; machine?: string; token?: string };

const git = (cwd: string, args: string[]) => {
  const r = Bun.spawnSync(["git", "-C", cwd, ...args], { stdout: "pipe", stderr: "pipe", timeout: 30000 });
  if (r.exitCode !== 0) throw new Error(`git ${args[0]}: ${r.stderr.toString().trim().split("\n").pop()}`);
  return r.stdout.toString().trim();
};

// insert "  - name: x\n    role: y" after the last line of the members: block (a line starting with "  -" or 4+ spaces)
export function addMemberText(yaml: string, m: NewMember): string {
  const lines = yaml.split("\n");
  const at = lines.findIndex((l) => /^members:\s*(#.*)?$/.test(l));
  if (at < 0) throw new Error("the team file has no members: block");
  if (lines.some((l) => new RegExp(`^\\s*-\\s*name:\\s*${m.name}\\s*(#.*)?$`).test(l))) throw new Error(`${m.name} is already a member`);
  let end = at;
  for (let i = at + 1; i < lines.length; i++) {
    if (/^\s{2,}\S/.test(lines[i]) || /^\s*-\s/.test(lines[i])) end = i;
    else if (lines[i].trim() === "" || /^\s*#/.test(lines[i])) continue;
    else break;
  }
  const add = [`  - name: ${m.name}`, ...(m.role ? [`    role: ${JSON.stringify(m.role)}`] : [])];
  lines.splice(end + 1, 0, ...add);
  return lines.join("\n");
}

export function charterAddMember(charter: string, teamFile: string, m: NewMember, by = "purrbot") {
  if (!/^[a-z0-9][a-z0-9-]{1,60}$/.test(m.name)) throw new Error("name: lowercase letters, digits and - only");
  // the team file may be a link into the team's own repo (nsm-team): commit where the file really lives
  const linkPath = join(charter, "teams", teamFile);
  const real = realpathSync(linkPath);
  const repo = git(dirname(real), ["rev-parse", "--show-toplevel"]);
  const rel = relative(repo, real);
  const date = new Date().toISOString().slice(0, 10);
  const branch = `purrbot/add-${m.name}-${date}`;
  const wt = join(homedir(), ".cache", "purrbot", `charter-${m.name}-${Date.now()}`);
  git(repo, ["worktree", "add", "-q", "-b", branch, wt, "HEAD"]);
  try {
    const teamPath = join(wt, rel);
    writeFileSync(teamPath, addMemberText(readFileSync(teamPath, "utf8"), m));
    const files = [rel];
    // the member's own config: in the charter repo's oracles/ (laris-team convention), only when we are in that repo
    if (realpathSync(repo) === realpathSync(git(charter, ["rev-parse", "--show-toplevel"]))) {
      const cfgDir = join(wt, "oracles", m.name);
      if (!existsSync(join(cfgDir, "config.yaml"))) {
        mkdirSync(cfgDir, { recursive: true });
        const cfg = [`# ${m.name}: added by ${by} on ${date}`, ...(m.body ? [`body: ${m.body}`] : []), ...(m.machine ? [`machine: ${m.machine}`] : []), ...(m.token ? [`claude_token: ${m.token}`] : []), "enabled: true", ""].join("\n");
        writeFileSync(join(cfgDir, "config.yaml"), cfg);
        files.push(join("oracles", m.name, "config.yaml"));
      }
    }
    git(wt, ["add", ...files]);
    git(wt, ["commit", "-q", "-m", `charter: add ${m.name}${m.role ? ` (${m.role})` : ""}\n\nAdded from purrbot (${by}). Push this branch and open a PR to make it part of the charter.`]);
    const sha = git(wt, ["rev-parse", "--short", "HEAD"]);
    const diff = git(wt, ["show", "--stat", "--format=", "HEAD"]);
    return { repo, branch, commit: sha, files, diff };
  } finally {
    Bun.spawnSync(["git", "-C", repo, "worktree", "remove", "--force", wt]);
  }
}
