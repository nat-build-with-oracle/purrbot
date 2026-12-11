import { describe, expect, test } from "bun:test";
import { ghqBin, ghqRepos, parseList } from "../../../server/workspaces/repos";

describe("ghq repos for New chat", () => {
  test("parseList keeps absolute paths, sorted, once each", () => {
    expect(parseList("/b/two\n\n/a/one\n  /b/two  \nnot-a-path\n")).toEqual(["/a/one", "/b/two"]);
  });

  test("parseList keeps repos in a host folder and drops the piles beside them", () => {
    const out = [
      "/opt/Code/github.com/laris-co/neo-oracle",
      "/opt/Code/gitlab.com/group/sub/proj",
      "/opt/Code/_husks-20260713/old-thing",
      "/opt/Code/.rescue-husks-20260713/x",
      "/opt/Code/_archive/y",
      "/opt/Code/mqtt-on-chain",
      "/opt/Code/github.com/MaeOn-Lab/.retired/maeon-craft-oracle",
      "/elsewhere/github.com/a/b",
    ].join("\n");
    expect(parseList(out, "/opt/Code/")).toEqual(["/elsewhere/github.com/a/b", "/opt/Code/github.com/laris-co/neo-oracle", "/opt/Code/gitlab.com/group/sub/proj"]);
  });

  test("ghqRepos answers with a root and a list (empty when ghq is missing)", async () => {
    const r = await ghqRepos();
    expect(Array.isArray(r.repos)).toBe(true);
    if (ghqBin()) {
      expect(typeof r.root).toBe("string");
      expect(r.repos.every((p) => p.startsWith("/"))).toBe(true);
    } else {
      expect(r).toEqual({ root: null, repos: [] });
    }
    // the second ask is answered from the kept list, at once
    const t0 = performance.now();
    expect(await ghqRepos()).toBe(r);
    expect(performance.now() - t0).toBeLessThan(50);
  }, 40_000);
});
