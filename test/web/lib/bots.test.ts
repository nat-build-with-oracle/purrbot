import { describe, expect, test } from "bun:test";
import { botKeyOf, oracleSegment } from "../../../web/src/lib/bots";

describe("which bot a folder belongs to", () => {
  test("an oracle repo, its worktrees, herdr's worktrees and purrbot's own bots", () => {
    expect(oracleSegment("/opt/Code/github.com/laris-co/neo-oracle")).toBe("neo-oracle");
    expect(oracleSegment("/opt/Code/github.com/laris-co/neo-oracle/wt/fix-neo-7dec")).toBe("neo-oracle");
    expect(oracleSegment("/Users/nat/.herdr/worktrees/dustboy-oracle/rapid-river")).toBe("dustboy-oracle");
    expect(oracleSegment("/Users/nat/.purrbot-bots/fah-fun-oracle")).toBe("fah-fun-oracle");
  });

  test("an org whose name ends in -oracle is an owner, not an oracle", () => {
    expect(oracleSegment("/opt/Code/github.com/nat-build-with-oracle/purrbot")).toBeUndefined();
    expect(botKeyOf("/opt/Code/github.com/nat-build-with-oracle/purrbot/wt/ux-polish-purrbot-7dec-mon2026")).toEqual({
      key: "/opt/Code/github.com/nat-build-with-oracle/purrbot",
      name: "purrbot",
      kind: "folder",
    });
    // an oracle repo inside such an org is still that oracle
    expect(botKeyOf("/opt/Code/github.com/nat-build-with-oracle/10sep-thu2026-oracle")).toEqual({ key: "oracle:10sep-thu2026-oracle", name: "10sep Thu2026 Oracle", kind: "oracle" });
    expect(oracleSegment("/opt/Code/gitlab.com/sila-build-with-oracle/oracle-voice-bot")).toBeUndefined();
  });
});

describe("byWorktree: removed worktrees (folder gone)", () => {
  const row = (id: string, cwd: string, lastModified: number, gone?: true) => ({ sessionId: id, summary: id, lastModified, cwd, ...(gone ? { gone } : {}) });
  test("a worktree whose sessions all lost their folder is marked gone and sorted after the live ones", async () => {
    const { byWorktree } = await import("../../../web/src/lib/bots");
    const groups = byWorktree([
      row("a", "/r/purrbot", 5),
      row("b", "/r/purrbot/wt/old-x", 9, true),
      row("c", "/r/purrbot/wt/live-y", 3),
    ]);
    expect(groups.map((g) => [g.worktree, g.gone])).toEqual([
      [null, false],
      ["live-y", false],
      ["old-x", true],
    ]);
  });
});
