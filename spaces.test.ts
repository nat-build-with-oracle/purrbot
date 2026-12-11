import { expect, test } from "bun:test";
import { parsePs, parseWorktrees, topProcess, treeRss } from "./spaces";

const ps = `  100     1   2048 -zsh
  200   100 512000 /Users/x/.local/bin/claude --resume abc
  201   200  10240 /Users/x/.local/bin/bun /opt/x/mcp.ts
  300   100   4096 caffeinate -i
  400     1  99999 /Users/x/.local/bin/bun /opt/purrbot/server.ts`;

test("parsePs + treeRss: a pane's RAM is its shell and everything under it, nothing beside it", () => {
  const procs = parsePs(ps);
  expect(procs.length).toBe(5);
  const t = treeRss(procs, 100);
  expect(t.kb).toBe(2048 + 512000 + 10240 + 4096);
  expect([...t.pids].sort()).toEqual([100, 200, 201, 300]);
  expect(treeRss(procs, 999).kb).toBe(0); // a shell that is gone
});

test("topProcess: the biggest process under the pane, named the way a person says it", () => {
  const procs = parsePs(ps);
  expect(topProcess(procs, treeRss(procs, 100).pids, 100)).toBe("claude");
  expect(topProcess(procs, treeRss(procs, 400).pids, 0)).toBe("bun server.ts");
  expect(topProcess(procs, new Set([100]), 100)).toBe(""); // a bare shell
});

test("parseWorktrees: main first, linked ones, detached", () => {
  const out = "worktree /r\nHEAD a\nbranch refs/heads/main\n\nworktree /r/wt/x\nHEAD b\nbranch refs/heads/feat/x\n\nworktree /r/wt/y\nHEAD c\ndetached\n";
  expect(parseWorktrees(out)).toEqual([
    { path: "/r", branch: "main" },
    { path: "/r/wt/x", branch: "feat/x" },
    { path: "/r/wt/y", branch: "(detached)" },
  ]);
});
