import { expect, test } from "bun:test";
import type { Space } from "../../../sdk";
import { nest, sidebarLines } from "../../../bin/cli/sidebar";

const id = (s: string) => s;
const P = { bold: id, dim: id, green: id, yellow: id, red: id, magenta: id };
const sp = (o: Partial<Space>): Space => ({ hsession: "laris-co", id: "w", label: "x", repo: "x", checkout: "/r/x", linked: false, root: "/r/x", number: 1, status: "idle", branch: "main", dirty: 0, panes: [], rssMb: 100, ...o });

test("nest: a worktree space sits under the space of its repo's main checkout, like herdr's sidebar", () => {
  const purr = sp({ id: "wQR", label: "purrbot", checkout: "/r/purrbot", root: "/r/purrbot", number: 3 });
  const wt = sp({ id: "wRY", label: "locate-sdk", checkout: "/r/purrbot/wt/locate", root: "/r/purrbot", linked: true, number: 7 });
  const lone = sp({ id: "wZ", label: "orphan-wt", checkout: "/r/other/wt/a", root: "/r/other", linked: true, number: 9 });
  const got = nest([purr, wt, lone]);
  expect(got.map((g) => [g.head.id, g.kids.map((k) => k.id)])).toEqual([["wQR", ["wRY"]], ["wZ", []]]);
});

test("sidebarLines: icon + label, branch under it, worktree with └─, RAM on the right", () => {
  const purr = sp({ label: "purrbot", checkout: "/r/purrbot", root: "/r/purrbot", status: "working", dirty: 4, rssMb: 2458, panes: [{ pane: "wQR:p1", agent: "claude", status: "working", sessionId: "s", rssMb: 900, top: "claude", parts: [], pid: 1, agentMb: 400, cwd: "/r/purrbot" }] });
  const wt = sp({ label: "locate-sdk-maw-cli-issue75", checkout: "/r/purrbot/wt/l", root: "/r/purrbot", linked: true, branch: "locate-sdk-purrbot-10dec", status: "done", rssMb: 866 });
  const lines = sidebarLines([purr, wt], P, { width: 80 });
  expect(lines[0]).toMatch(/^◐ purrbot +2\.4 GB · 1 agent$/);
  expect(lines[1]).toBe("  main +4");
  expect(lines[2]).toMatch(/^  └─ ✓ locate-sdk-maw-cli-issue75 +866 MB$/);
  expect(lines[3]).toBe("       locate-sdk-purrbot-10dec");
  expect(lines.every((l) => l.length <= 80)).toBe(true);
  expect(lines[0].length).toBe(80); // the right column ends at the width on every label line
  expect(lines[2].length).toBe(80);
});

test("sidebarLines: several worktrees: ├─ for all but the last, │ keeps the line going", () => {
  const head = sp({ label: "nexus", checkout: "/r/n", root: "/r/n" });
  const a = sp({ label: "a", checkout: "/r/n/wt/a", root: "/r/n", linked: true, branch: "a-br", number: 2 });
  const b = sp({ label: "b", checkout: "/r/n/wt/b", root: "/r/n", linked: true, branch: "b-br", number: 3 });
  const lines = sidebarLines([head, a, b], P, { width: 60 });
  expect(lines[2]).toMatch(/^  ├─ ○ a /);
  expect(lines[3]).toBe("  │    a-br");
  expect(lines[4]).toMatch(/^  └─ ○ b /);
  expect(lines[5]).toBe("       b-br");
});
