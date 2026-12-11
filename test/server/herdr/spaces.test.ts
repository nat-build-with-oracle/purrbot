import { expect, test } from "bun:test";
import { parsePs, parseWorktrees, topProcess, treeRss } from "../../../server/herdr/spaces";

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

test("describe: what a process is, in a person's words", async () => {
  const { describe } = await import("../../../server/herdr/spaces");
  expect(describe("/Applications/Paper.app/Contents/Frameworks/Paper Helper (Renderer).app/Contents/MacOS/Paper Helper (Renderer) --type=renderer")).toBe("Paper (app)");
  expect(describe("claude --dangerously-skip-permissions --channels=plugin:discord@claude-plugins-official --resume 5f2")).toBe("claude (agent, discord channel)");
  expect(describe("claude --resume 114a")).toBe("claude (agent)");
  expect(describe("/Users/x/.local/bin/bun /opt/Code/github.com/Soul-Brews-Studio/arra-oracle-v3/bin/mcp.ts")).toBe("MCP arra-oracle-v3/mcp.ts");
  expect(describe("/opt/Code/github.com/Soul-Brews-Studio/relic5/.venv/bin/python3 /opt/Code/github.com/Soul-Brews-Studio/relic5/.venv/bin/relic5 serve")).toBe("relic5/relic5");
  expect(describe("node /x/node_modules/.bin/n8n-mcp")).toBe("MCP node n8n-mcp");
  expect(describe("/Users/x/.local/bin/bun server.ts")).toBe("bun server.ts");
  expect(describe("/bin/zsh -l")).toBe("zsh");
});

test("groupParts: summed by kind, small ones dropped, biggest first", async () => {
  const { groupParts, parsePs } = await import("../../../server/herdr/spaces");
  const procs = parsePs("1 0 512000 claude --resume a\n2 1 40960 /b/bun /opt/Code/github.com/o/r/mcp.ts\n3 1 40960 /b/bun /opt/Code/github.com/o/r/mcp.ts\n4 1 2048 /bin/zsh");
  expect(groupParts(procs)).toEqual([
    { what: "claude (agent)", rssMb: 500, n: 1 },
    { what: "MCP r/mcp.ts", rssMb: 80, n: 2 },
  ]);
});

test("agentProc: the agent's own process in its pane, not an MCP server beside it", async () => {
  const { agentProc, parsePs, treeRss } = await import("../../../server/herdr/spaces");
  const procs = parsePs("10 1 2048 -zsh\n20 10 460800 /Users/x/.local/bin/claude --resume a\n21 20 512000 node /x/n8n-mcp\n30 1 9999 claude other");
  const t = treeRss(procs, 10);
  expect(agentProc(procs, t.pids, "claude")).toEqual({ pid: 20, agentMb: 450 });
  expect(agentProc(procs, t.pids, null)).toEqual({ pid: 0, agentMb: 0 });
  expect(agentProc(procs, t.pids, "omp")).toEqual({ pid: 0, agentMb: 0 });
});
