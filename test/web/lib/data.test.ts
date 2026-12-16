// web/src/lib/data.ts load(): one request per key at a time, a change asked for during a fetch gets one more fetch after
// it, and fetches closer than MIN_GAP_MS become one at the end of the gap. No DOM, no server: the fetcher is a counter.
import { expect, test } from "bun:test";
import { load, MIN_GAP_MS } from "../../../web/src/lib/data";

test("one fetch per key at a time; asked again during it: one more after it", async () => {
  let n = 0;
  let open!: () => void;
  const slow = () => ((n++, new Promise<number>((r) => (open = () => r(n))))) as Promise<number>;
  const first = load("k1", slow, { force: true });
  void load("k1", slow); // during the fetch: marks one more
  void load("k1", slow);
  expect(n).toBe(1);
  open();
  await first;
  // the follow-up waits for the gap, then runs once
  await Bun.sleep(MIN_GAP_MS + 100);
  expect(n).toBe(2);
  open();
});

test("calls within the gap become one call at its end", async () => {
  let n = 0;
  const f = async () => ++n;
  await load("k2", f, { force: true });
  await load("k2", f);
  await load("k2", f);
  expect(n).toBe(1);
  await Bun.sleep(MIN_GAP_MS + 100);
  expect(n).toBe(2);
});
