// core/bus.ts: listeners hear every event until they stop; one that throws does not stop the others.
import { expect, test } from "bun:test";
import { emit, listening, subscribe, type BusEvent } from "../../../server/core/bus";

test("subscribe hears emits until it stops; a throwing listener does not stop the rest", () => {
  const got: BusEvent[] = [];
  const before = listening();
  const offBad = subscribe(() => {
    throw new Error("boom");
  });
  const off = subscribe((e) => got.push(e));
  expect(listening()).toBe(before + 2);
  emit({ type: "tasks.changed" });
  off();
  offBad();
  emit({ type: "rooms.changed" });
  expect(got).toEqual([{ type: "tasks.changed" }]);
  expect(listening()).toBe(before);
});
