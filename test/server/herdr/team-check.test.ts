import { expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkTeamFile } from "../../../server/herdr/team-check";

const dir = mkdtempSync(join(tmpdir(), "team-check-"));
const file = (name: string, text: string) => (writeFileSync(join(dir, name), text), join(dir, name));

test("a clean team file passes", () => {
  const r = checkTeamFile(file("ok.yaml", "defaults: { sleep: adhoc }\nbots:\n  - { name: A, soul: hi, sleep: longrun, quiet: 4h }\n"));
  expect(r).toMatchObject({ type: "fleet", ok: true, bots: 1 });
  expect(r.lines).toEqual([]);
});

test("errors stop it, warnings do not", () => {
  const r = checkTeamFile(file("bad.yaml", "bots:\n  - { name: A, soul: x }\n  - { name: A, soul: x, sleep: forever }\n  - { name: B, soul: x, cwd: rel, extra: 1 }\n"));
  expect(r.ok).toBe(false);
  const errs = r.lines.filter((l) => l.level === "error").map((l) => l.text);
  expect(errs.some((t) => t.includes("same name"))).toBe(true);
  expect(errs.some((t) => t.includes('"forever"'))).toBe(true);
  expect(errs.some((t) => t.includes("absolute path"))).toBe(true);
  expect(r.lines.some((l) => l.level === "warning" && l.text.includes('"extra"'))).toBe(true);
});

test("YAML that does not parse is one error", () => {
  const r = checkTeamFile(file("broken.yaml", "bots: [ { name: A\n"));
  expect(r.ok).toBe(false);
  expect(r.lines[0].text).toContain("does not parse");
});

test("a zip with one team file is unpacked and checked", () => {
  file("team.yaml", "bots:\n  - { name: A, soul: hi }\n");
  Bun.spawnSync(["zip", "-qj", join(dir, "t.zip"), join(dir, "team.yaml")]);
  const r = checkTeamFile(join(dir, "t.zip"));
  expect(r).toMatchObject({ type: "fleet", ok: true, from: join(dir, "t.zip") });
  expect(r.path.endsWith("t-unzipped/team.yaml")).toBe(true);
});

test("an OpenBot import is recognised", () => {
  const r = checkTeamFile(file("ob.json", JSON.stringify({ format: "openbot-agent-import", version: 1, agents: [{ key: "a", name: "A" }], channels: [{ name: "c", members: ["a", "zz"] }] })));
  expect(r).toMatchObject({ type: "openbot", ok: true, bots: 1 });
  expect(r.lines.some((l) => l.text.includes('"zz"'))).toBe(true);
});
