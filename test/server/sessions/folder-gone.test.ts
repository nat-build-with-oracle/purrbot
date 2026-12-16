import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { folderGone, withGone } from "../../../server/sessions/folder-gone";

describe("folderGone", () => {
  test("a folder on disk is not gone; a removed one is, after the cache time", () => {
    const dir = mkdtempSync(join(tmpdir(), "purr-gone-"));
    expect(folderGone(dir, 1_000)).toBe(false);
    rmSync(dir, { recursive: true });
    expect(folderGone(dir, 2_000)).toBe(false); // cached for 5 s
    expect(folderGone(dir, 10_000)).toBe(true);
    expect(withGone({ cwd: dir })).toEqual({ cwd: dir, gone: true });
    expect(folderGone(null)).toBe(false);
  });
});
