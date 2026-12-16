// sessions/table.ts: the Sessions page's rows (who, project, folder, engine) from list rows and origins.json entries.
// Pure: the origins are passed in, nothing is read from or written to disk.
import { expect, test } from "bun:test";
import { projectOf, sessionTable, sessionWho } from "../../../server/sessions/table";
import type { OriginEntry } from "../../../server/sessions/origin";

const A = "11111111-2222-3333-4444-555555555555";

test("project = the folder cut before wt/, .claude/worktrees/ or .purrbot-users/; folder = what follows, one level", () => {
  expect(projectOf("/Code/org/purrbot/wt/sessions-table-x")).toEqual({ project: "/Code/org/purrbot", projectName: "purrbot", folder: "wt/sessions-table-x" });
  expect(projectOf("/Code/org/purrbot/wt/x/server")).toEqual({ project: "/Code/org/purrbot", projectName: "purrbot", folder: "wt/x" });
  expect(projectOf("/Code/org/purrbot/.claude/worktrees/agent-1")).toEqual({ project: "/Code/org/purrbot", projectName: "purrbot", folder: ".claude/worktrees/agent-1" });
  expect(projectOf("/bots/alpha/.purrbot-users/mai")).toEqual({ project: "/bots/alpha", projectName: "alpha", folder: ".purrbot-users/mai" });
  expect(projectOf("/Code/org/purrbot/")).toEqual({ project: "/Code/org/purrbot", projectName: "purrbot", folder: "(root)" });
  expect(projectOf(null)).toEqual({ project: "", projectName: "-", folder: "(root)" });
});

test("who: owner, else the person who ran it, else you / agent · via, else -", () => {
  const e = (x: Partial<OriginEntry>): OriginEntry => ({ origin: "human", at: 1, ...x });
  expect(sessionWho(undefined)).toEqual({ who: "-", whoKind: "unknown" });
  expect(sessionWho(e({ owner: "mai", via: "web" }))).toEqual({ who: "mai", whoKind: "owner", via: "web" });
  expect(sessionWho(e({ via: "web" }))).toEqual({ who: "you", whoKind: "human", via: "web" });
  expect(sessionWho(e({ via: "web", by: "local" }))).toEqual({ who: "you", whoKind: "human", via: "web" });
  expect(sessionWho(e({ via: "web", by: "pair" }))).toEqual({ who: "you", whoKind: "human", via: "web" });
  expect(sessionWho(e({ via: "web", by: "nat" }))).toEqual({ who: "nat", whoKind: "human", via: "web" });
  expect(sessionWho(e({ origin: "agent", via: "direct" }))).toEqual({ who: "agent · direct", whoKind: "agent", via: "direct" });
  expect(sessionWho(e({ origin: "agent" }))).toEqual({ who: "agent", whoKind: "agent" });
});

test("title falls back from custom title to summary to first prompt; engine defaults to claude", () => {
  const [r] = sessionTable([{ sessionId: A, summary: "", firstPrompt: "hello there", lastModified: 5, cwd: "/x/demo" }], {});
  expect(r).toEqual({ sessionId: A, title: "hello there", who: "-", whoKind: "unknown", project: "/x/demo", projectName: "demo", folder: "(root)", cwd: "/x/demo", engine: "claude", lastModified: 5 });
});
