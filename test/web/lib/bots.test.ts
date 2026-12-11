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
