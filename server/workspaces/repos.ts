// Every repo in the ghq tree, for New chat's picker: pick a repo by name instead of typing its path (Nat 2026-12-07:
// "support ghq"). `ghq list -p` walks the whole tree: 6 s on m5 (1,492 entries, most of it system time), so the answer
// is kept and served at once; a request after five minutes gets the kept list and starts a fresh walk behind it. The
// server warms it once after start (warmRepos). No ghq on the machine, or ghq failing, is an empty list: the picker
// then shows recent folders and oracles only.
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export type Repos = { root: string | null; repos: string[] };

const FRESH = 5 * 60_000;
let cache: { at: number; v: Repos } | null = null;
let walking: Promise<Repos> | null = null;

// ghq on PATH, else where Homebrew or `go install` put it (a server started from a launch agent has a short PATH)
export function ghqBin(): string | null {
  return Bun.which("ghq") ?? ["/opt/homebrew/bin/ghq", "/usr/local/bin/ghq", join(homedir(), "go", "bin", "ghq")].find((p) => existsSync(p)) ?? null;
}

async function run(bin: string, args: string[]): Promise<string> {
  const p = Bun.spawn([bin, ...args], { stdout: "pipe", stderr: "ignore" });
  const timer = setTimeout(() => p.kill(), 30_000);
  try {
    const out = await new Response(p.stdout).text();
    return (await p.exited) === 0 ? out : "";
  } finally {
    clearTimeout(timer);
  }
}

// `ghq list -p` output -> the repos a person would pick, sorted, once each. Under the root only what sits in a host
// folder (github.com/owner/repo); nowhere a hidden folder on the way. m5's tree also holds piles that ghq counts as
// repos: _husks-20260713 (78), .rescue-husks-20260713 (49), _archive (19), .bak-* copies, <repo>/.retired (2026-12-07).
export function parseList(out: string, root: string | null = null): string[] {
  const top = root?.replace(/\/+$/, "") ?? null;
  const keep = (p: string) => {
    if (!p.startsWith("/")) return false;
    const rel = top && p.startsWith(`${top}/`) ? p.slice(top.length + 1) : null;
    const parts = (rel ?? p).split("/").filter(Boolean);
    if (parts.some((x) => x.startsWith("."))) return false;
    return rel === null || /^[^._][^/]*\.[^/]+$/.test(parts[0]);
  };
  return [...new Set(out.split("\n").map((l) => l.trim()).filter(keep))].sort();
}

// one walk at a time, however many pages ask
function walk(): Promise<Repos> {
  walking ??= (async () => {
    const bin = ghqBin();
    let v: Repos = { root: null, repos: [] };
    if (bin) {
      const [root, list] = await Promise.all([run(bin, ["root"]), run(bin, ["list", "-p"])]);
      const r = root.trim() || null;
      v = { root: r, repos: parseList(list, r) };
    }
    cache = { at: Date.now(), v };
    return v;
  })().finally(() => {
    walking = null;
  });
  return walking;
}

export async function ghqRepos(now = Date.now()): Promise<Repos> {
  if (!cache) return walk();
  if (now - cache.at > FRESH) void walk();
  return cache.v;
}

export const warmRepos = () => void walk();
