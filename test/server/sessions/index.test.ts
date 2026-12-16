// sessions/index.ts: the session list kept between calls. Its own snapshot file and clock; the lookup is a fake, so no
// transcript is read and nothing outside the temp folder is touched.
import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SessionIndex } from "../../../server/sessions/index";
import type { Session } from "../../../server/models/sessions";

const A = "11111111-2222-3333-4444-555555555555";
const B = "22222222-2222-3333-4444-555555555555";
const row = (id: string, summary: string, cwd = "/x/demo"): Session => ({ sessionId: id, summary, lastModified: 1, cwd });

function rig() {
  const file = join(mkdtempSync(join(tmpdir(), "purr-index-")), "sessions-index.json");
  let clock = 1_000_000;
  let builds = 0;
  let rows = [row(A, "one")];
  let gate: Promise<void> | null = null;
  const lookups: [string, string | undefined][] = [];
  const known = new Map<string, Partial<Session>>();
  const ix = new SessionIndex(
    async () => {
      builds++;
      if (gate) await gate;
      return rows;
    },
    { file: () => file, now: () => clock, lookup: async (id, dir) => (lookups.push([id, dir]), known.get(`${id}@${dir ?? ""}`) ?? null) },
  );
  return {
    ix, file, lookups, known,
    tick: (ms: number) => (clock += ms),
    builds: () => builds,
    setRows: (r: Session[]) => (rows = r),
    hold: () => { let open!: () => void; gate = new Promise((r) => (open = r)); return () => { gate = null; open(); }; },
  };
}

test("the first list builds and waits; the next one is the snapshot, no build", async () => {
  const r = rig();
  const a = await r.ix.list();
  expect(a).toMatchObject({ builtAt: 1_000_000, refreshing: false, rows: [row(A, "one")] });
  r.setRows([row(B, "two"), row(A, "one")]);
  const b = await r.ix.list();
  expect(b.rows).toHaveLength(1);
  expect(r.builds()).toBe(1);
  // on disk, readable only by the owner
  expect(existsSync(r.file)).toBe(true);
  expect(statSync(r.file).mode & 0o077).toBe(0);
});

test("a stale snapshot is answered at once and rebuilt behind it; the next list has the new rows", async () => {
  const r = rig();
  await r.ix.list();
  r.setRows([row(B, "two"), row(A, "one")]);
  r.tick(31_000);
  const open = r.hold();
  const stale = await r.ix.list();
  expect(stale.refreshing).toBe(true);
  expect(stale.rows).toHaveLength(1);
  // a second reader while it runs shares the one rebuild
  await r.ix.list();
  expect(r.builds()).toBe(2);
  open();
  await r.ix.rebuild();
  const fresh = await r.ix.list();
  expect(fresh.rows.map((x) => x.sessionId)).toEqual([B, A]);
  expect(fresh.refreshing).toBe(false);
});

test("refresh waits for a new read", async () => {
  const r = rig();
  await r.ix.list();
  r.setRows([row(B, "two")]);
  const f = await r.ix.list({ refresh: true });
  expect(f.rows.map((x) => x.sessionId)).toEqual([B]);
  expect(r.builds()).toBe(2);
});

test("a new server reads the snapshot from disk instead of building", async () => {
  const r = rig();
  await r.ix.list();
  const again = new SessionIndex(async () => { throw new Error("must not build"); }, { file: () => r.file, now: () => 1_000_000 });
  expect((await again.list()).rows.map((x) => x.sessionId)).toEqual([A]);
  expect(again.builtAt).toBe(1_000_000);
});

test("get: fresh by id in the folder the index knows, else anywhere, else the index's row, else nothing", async () => {
  const r = rig();
  await r.ix.list();
  // renamed since the snapshot: the lookup in its folder wins
  r.known.set(`${A}@/x/demo`, { summary: "renamed", customTitle: "renamed" });
  expect(await r.ix.get(A)).toMatchObject({ sessionId: A, summary: "renamed", customTitle: "renamed", cwd: "/x/demo" });
  expect(r.lookups).toEqual([[A, "/x/demo"]]);
  // not in the index: looked up with no folder
  r.known.set(`${B}@`, { summary: "new one", cwd: "/x/other" });
  expect(await r.ix.get(B)).toMatchObject({ sessionId: B, summary: "new one", cwd: "/x/other" });
  // the SDK does not know it (an omp row): the index's row
  r.known.clear();
  expect((await r.ix.get(A))?.customTitle).toBe("renamed");
  expect(await r.ix.get("99999999-2222-3333-4444-555555555555")).toBeUndefined();
});

test("touch: a written session is read again by id and moved to its place; a new one goes in", async () => {
  const r = rig();
  r.setRows([row(A, "one"), row(B, "two")]);
  await r.ix.list();
  r.known.set(`${B}@/x/demo`, { summary: "two, later", lastModified: 9 });
  const C = "33333333-2222-3333-4444-555555555555";
  r.known.set(`${C}@`, { summary: "brand new", lastModified: 5, cwd: "/x/new" });
  const got = await r.ix.touch([B, C, B]);
  expect(got.map((x) => x.sessionId)).toEqual([B, C]);
  const l = await r.ix.list();
  expect(l.rows.map((x) => [x.sessionId, x.summary])).toEqual([[B, "two, later"], [C, "brand new"], [A, "one"]]);
  expect(r.builds()).toBe(1); // no rescan
});
