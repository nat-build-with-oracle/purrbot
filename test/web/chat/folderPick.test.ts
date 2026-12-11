import { describe, expect, test } from "bun:test";
import { type SessionInfo } from "../../../web/src/lib/api";
import { looksLikePath, score, searchRows, startRows } from "../../../web/src/chat/folderPick";

const s = (cwd: string, lastModified: number, id = `${cwd}-${lastModified}`): SessionInfo => ({ sessionId: id, summary: "", lastModified, cwd });

const sessions = [
  s("/opt/Code/github.com/nat-build-with-oracle/purrbot", 900),
  s("/opt/Code/github.com/nat-build-with-oracle/purrbot/wt/ux-polish-purrbot-7dec-mon2026", 950),
  s("/opt/Code/github.com/laris-co/neo-oracle", 800),
  s("/opt/Code/github.com/laris-co/viral-oracle", 100),
  s("/tmp/purr-test-home/demo", 990),
  s("/Users/nat/.purrbot-bots/demo/quiet", 980),
];

const repos = [
  "/opt/Code/github.com/laris-co/neo-oracle",
  "/opt/Code/github.com/nat-build-with-oracle/purrbot",
  "/opt/Code/github.com/sawyerhood/dev-browser",
  "/opt/Code/github.com/soul-brews-studio/arra-oracle-skills-cli",
];

describe("New chat folder picker", () => {
  test("start rows: recent bots newest first, worktrees joined to their repo, demo and temp folders left out", () => {
    const { recent, oracles } = startRows(sessions, 2, 8);
    expect(recent.map((r) => r.folder)).toEqual(["/opt/Code/github.com/nat-build-with-oracle/purrbot", "/opt/Code/github.com/laris-co/neo-oracle"]);
    expect(recent[0].sessions).toBe(2);
    // the oracle already in Recent is not listed again
    expect(oracles.map((r) => r.name)).toEqual(["Viral Oracle"]);
  });

  test("search finds a ghq repo never opened here, and shows a bot once", () => {
    const rows = searchRows("browser", sessions, repos);
    expect(rows.map((r) => [r.kind, r.folder])).toEqual([["repo", "/opt/Code/github.com/sawyerhood/dev-browser"]]);
    const neo = searchRows("neo", sessions, repos);
    expect(neo.filter((r) => r.folder.endsWith("/neo-oracle")).length).toBe(1);
    expect(neo[0].kind).toBe("oracle");
  });

  test("every word must match; name matches rank above path matches", () => {
    expect(searchRows("arra skills", sessions, repos).map((r) => r.folder)).toEqual(["/opt/Code/github.com/soul-brews-studio/arra-oracle-skills-cli"]);
    expect(searchRows("arra nothing", sessions, repos)).toEqual([]);
    const byName = score({ folder: "/x/laris-co/neo-oracle", name: "Neo Oracle", kind: "repo" }, "neo");
    const byPath = score({ folder: "/x/neo-things/other", name: "other", kind: "repo" }, "neo");
    expect(byName).toBeGreaterThan(byPath);
  });

  test("a typed path is offered as it is, first", () => {
    expect(looksLikePath("~/Code/x")).toBe(true);
    expect(looksLikePath("~")).toBe(true);
    expect(looksLikePath("purrbot")).toBe(false);
    const rows = searchRows("/opt/Code/github.com/sawyerhood", sessions, repos);
    expect(rows[0]).toEqual({ folder: "/opt/Code/github.com/sawyerhood", name: "Use this folder", kind: "path" });
    expect(rows[1].folder).toBe("/opt/Code/github.com/sawyerhood/dev-browser");
  });
});
