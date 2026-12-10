// The herdr space a session is woken or forked into is named after its folder (issue #82): the repo's name for a
// session anywhere in a repo, the folder's own name outside git. It was the session's title, and a title Claude wrote
// from another oracle's first message ("Lawyer Oracle Discord avatar") hid pigment from `maw hey pigment`.
import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spaceLabel } from "./herdr";

const tmp = realpathSync(mkdtempSync(join(tmpdir(), "purr-label-")));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

test("a folder in a git repo: the repo's name, from its root or from a subfolder", () => {
  const repo = join(tmp, "pigment-oracle");
  mkdirSync(join(repo, "ψ", "lab"), { recursive: true });
  expect(Bun.spawnSync(["git", "init", "-q", repo]).exitCode).toBe(0);
  expect(spaceLabel(repo)).toBe("pigment-oracle");
  expect(spaceLabel(join(repo, "ψ", "lab"))).toBe("pigment-oracle");
});

test("a folder outside git, or one that is gone: its own name", () => {
  const plain = join(tmp, "talkloop-demo-oracle");
  mkdirSync(plain);
  expect(spaceLabel(plain)).toBe("talkloop-demo-oracle");
  expect(spaceLabel(`${plain}/`)).toBe("talkloop-demo-oracle");
  expect(spaceLabel(join(tmp, "not-there"))).toBe("not-there");
});
