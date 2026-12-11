import { expect, test } from "bun:test";
import type { Space, SpacePane } from "../../sdk";
import { planFocus } from "./focus";

const pane = (o: Partial<SpacePane>): SpacePane => ({ pane: "w:p1", agent: "claude", status: "idle", sessionId: "s1", rssMb: 900, top: "claude", parts: [], pid: 1, agentMb: 400, cwd: "/r", ...o });
const sp = (o: Partial<Space>): Space => ({ hsession: "laris-co", id: "w", label: "x", repo: "x", checkout: "/r", linked: false, root: "/r", number: 1, status: "idle", branch: "main", dirty: 0, panes: [], rssMb: 0, ...o });

test("planFocus: idle claude agents sleep; me, working, omp and kept ones stay", () => {
  const plan = planFocus(
    [
      sp({ id: "wQR", label: "purrbot", panes: [pane({ pane: "wQR:p1", status: "working" }), pane({ pane: "wQR:p4C", agent: null, parts: [{ what: "purrbot/server.ts", rssMb: 400, n: 1 }] })] }),
      sp({ id: "wRX", label: "jelly", panes: [pane({ pane: "wRX:p1", parts: [{ what: "claude (agent, discord channel)", rssMb: 600, n: 1 }] }), pane({ pane: "wRX:pQ", status: "done" })] }),
      sp({ id: "wS2", label: "catnips-oracle", panes: [pane({ pane: "wS2:p1" })] }),
      sp({ id: "wS9", label: "omp-space", panes: [pane({ pane: "wS9:p1", agent: "omp" })] }),
      sp({ id: "wS3", label: "solis-oracle", panes: [pane({ pane: "wS3:p1" })] }),
    ],
    { hsession: "laris-co", pane: "wQR:p1" },
    ["solis-oracle"],
  );
  expect(plan.sleep.map((x) => [x.pane, x.label, x.closeSpace, x.discord])).toEqual([
    ["wRX:p1", "jelly-p1", false, true],
    ["wRX:pQ", "jelly-pQ", true, false],
    ["wS2:p1", "catnips-oracle", true, false],
  ]);
  expect(plan.skip.map((x) => [x.pane, x.why.split(":")[0]])).toEqual([
    ["wQR:p1", "this pane (me)"],
    ["wS9:p1", "omp"],
    ["wS3:p1", "kept awake (--keep)"],
  ]);
});

test("planFocus: a space with a running dev server or loop stays open; labels unique across sessions", () => {
  const plan = planFocus(
    [
      sp({ hsession: "viral", id: "wG", label: "travel", panes: [pane({ pane: "wG:p1" }), pane({ pane: "wG:p1P", agent: null, parts: [{ what: "python photo_comments.py", rssMb: 40, n: 1 }] })] }),
      sp({ hsession: "nexus", id: "w1", label: "travel", panes: [pane({ pane: "w1:p0", sessionId: "s2" })] }),
      sp({ hsession: "nsm", id: "w8", label: "nonsense-matters-oracle", checkout: "/c/github.com/o/nonsense-matters-oracle", panes: [pane({ pane: "w8:p1", cwd: "/c/github.com/o/nonsense-matters-oracle" }), pane({ pane: "w8:p8N", cwd: "/c/github.com/p/phonebooth-oracle" })] }),
    ],
    {},
  );
  expect(plan.sleep.map((x) => [x.label, x.closeSpace])).toEqual([
    ["travel", false],
    ["travel-nexus", true],
    ["nonsense-matters-oracle-p1", false], // not the last of its space: closing would end phonebooth too
    ["phonebooth-oracle", true],
  ]);
});
