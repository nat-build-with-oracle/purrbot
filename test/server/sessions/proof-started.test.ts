// #68: the sessions started for a subfolder, which ran at its repo's root (session-home.ts). A session belongs to the
// folder its FIRST turn was asked for (the asked field of its first proof row), so a root session resumed once from a
// subfolder stays the root's. The proof log is in a temp data folder: this machine's log is never read.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { appendFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dataDir } from "../../../server/core/datadir";
import { sessionsStartedFor } from "../../../server/sessions/proof";

const tmp = realpathSync(mkdtempSync(join(tmpdir(), "purr-started-")));
const repo = join(tmp, "repo");
const docs = join(repo, "docs");
const other = join(repo, "other");
const link = join(tmp, "docs-link"); // macOS /tmp is such a link to /private/tmp
let was: string | undefined;

beforeAll(() => {
  was = process.env.PURRBOT_DATA_DIR;
  process.env.PURRBOT_DATA_DIR = join(tmp, "data");
  mkdirSync(dataDir(), { recursive: true });
  mkdirSync(docs, { recursive: true });
  mkdirSync(other);
  symlinkSync(docs, link);
  const row = (session: string, asked?: string) =>
    appendFileSync(dataDir("proof-log.jsonl"), JSON.stringify({ at: 1, engine: "pool", session, cwd: repo, ...(asked ? { asked } : {}) }) + "\n");
  row("A", docs); // started for docs/
  row("R"); // the root's own
  row("A", docs);
  row("R", docs); // the root's session, resumed once from docs/
  row("B", other); // a sibling's
  row("L", link); // started for docs/, asked through a link
  appendFileSync(dataDir("proof-log.jsonl"), "not json\n");
});
afterAll(() => {
  if (was === undefined) delete process.env.PURRBOT_DATA_DIR;
  else process.env.PURRBOT_DATA_DIR = was;
  rmSync(tmp, { recursive: true, force: true });
});

test("a session belongs to the folder its first turn was asked for, never to one it was resumed from later", () => {
  expect(sessionsStartedFor(docs).sort()).toEqual(["A", "L"]);
  expect(sessionsStartedFor(other)).toEqual(["B"]);
  expect(sessionsStartedFor(repo)).toEqual([]);
});

test("a folder asked for through a link, or asked about through one, is the same folder", () => {
  expect(sessionsStartedFor(link).sort()).toEqual(["A", "L"]);
});

test("no folder: none", () => {
  expect(sessionsStartedFor("")).toEqual([]);
});
