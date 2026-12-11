// Where a folder or file lives on GitHub: the truth a bot's local folder is a copy of (Nat 2026-11-29: "Ground Truth
// ของเราคือ GitHub เราต้องมีลิงก์ไว้ที่ GitHub ด้วย"). Read from the folder's own git: origin's URL (ssh or https,
// normalised to https://github.com/owner/repo), the current branch, and the path inside the repo. Nothing is fetched
// from the network. Non-GitHub remotes and folders outside git give null.
import { existsSync, statSync } from "fs";
import { dirname, relative } from "path";

const cache = new Map<string, { at: number; url: string | null }>();
const TTL = 60_000;

const git = (dir: string, ...args: string[]) => {
  const r = Bun.spawnSync(["git", "-C", dir, ...args], { stdout: "pipe", stderr: "ignore" });
  return r.exitCode === 0 ? r.stdout.toString().trim() : "";
};

export function toGithub(remote: string): string | null {
  const m = remote.match(/github\.com[:/]+([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/);
  return m ? `https://github.com/${m[1]}/${m[2]}` : null;
}

// https URL of a folder (tree) or a file (blob) on GitHub, or null.
export function githubUrl(path: string): string | null {
  const hit = cache.get(path);
  if (hit && Date.now() - hit.at < TTL) return hit.url;
  let url: string | null = null;
  if (path && existsSync(path)) {
    const isFile = statSync(path).isFile();
    const dir = isFile ? dirname(path) : path;
    const top = git(dir, "rev-parse", "--show-toplevel");
    const repo = top ? toGithub(git(dir, "remote", "get-url", "origin")) : null;
    if (repo) {
      const rel = relative(top, path);
      const branch = git(dir, "rev-parse", "--abbrev-ref", "HEAD");
      url = rel ? `${repo}/${isFile ? "blob" : "tree"}/${branch && branch !== "HEAD" ? branch : "HEAD"}/${rel}` : repo;
    }
  }
  cache.set(path, { at: Date.now(), url });
  return url;
}

export const githubUrls = (paths: string[]) => Object.fromEntries(paths.slice(0, 200).map((p) => [p, githubUrl(p)]));
