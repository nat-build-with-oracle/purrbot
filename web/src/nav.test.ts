import { afterAll, describe, expect, test } from "bun:test";
import { NAV, PALETTE, PHONE_TABS, SIDEBAR_FOOTER, SIDEBAR_MAIN, SIDEBAR_REST, type NavId, isOn, segmentOfHash, segmentOfRoute } from "./nav";
import { readRoute } from "./app/routing";

// The router reads location.hash; give it one per check.
const original = Object.getOwnPropertyDescriptor(globalThis, "location");
const open = (hash: string) => {
  Object.defineProperty(globalThis, "location", { configurable: true, value: { hash } });
  return readRoute();
};
afterAll(() => {
  if (original) Object.defineProperty(globalThis, "location", original);
  else delete (globalThis as { location?: unknown }).location;
});
const ids = Object.keys(NAV) as NavId[];

describe("one menu for every surface", () => {
  test("every row's route opens the page that row marks as current", () => {
    for (const id of ids) expect({ id, current: isOn(id, segmentOfRoute(open("#" + NAV[id].route))) }).toEqual({ id, current: true });
  });

  test("one name per page: no two rows share a label or a route", () => {
    const labels = ids.map((id) => NAV[id].label);
    expect(new Set(labels).size).toBe(labels.length);
    const routes = ids.filter((id) => id !== "today").map((id) => NAV[id].route); // Today is the phone's #/
    expect(new Set(routes).size).toBe(routes.length);
  });

  test("every page a person opens by name is in the palette", () => {
    const pages = ["new", "chats", "herdr", "office", "bots", "newbot", "team", "rooms", "tasks", "workspaces", "data", "proof", "pair", "settings"];
    for (const page of pages) expect({ page, inPalette: PALETTE.some((id) => isOn(id, page)) }).toEqual({ page, inPalette: true });
  });

  test("the sidebars list the same rows in every look, Pair and Settings in the footer", () => {
    expect([...SIDEBAR_MAIN, ...SIDEBAR_REST].map((id) => NAV[id].label)).toEqual([
      "New chat", "Live board", "Office", "Bots", "New bot", "Team", "Rooms", "Tasks", "Workspaces", "Your data",
    ]);
    expect(SIDEBAR_FOOTER).toEqual(["pair", "settings"]);
  });

  test("the phone's tab bar: Today, Chats, Live, Office (More opens the sidebar)", () => {
    expect(PHONE_TABS.map((id) => NAV[id].short ?? NAV[id].label)).toEqual(["Today", "Chats", "Live", "Office"]);
  });

  test("a session counts as Chats on the phone; #/ is Bots on a desktop and Today on a phone", () => {
    expect(isOn("chats", segmentOfRoute(open("#/s/0b380ec3-fcc5-4b30-a784-db27ed8daa10")))).toBe(true);
    expect(isOn("bots", segmentOfHash("#/"))).toBe(true);
    expect(isOn("today", segmentOfHash("#/"))).toBe(true);
  });

  test("segments", () => {
    expect(segmentOfHash("#/rooms/abc?x=1")).toBe("rooms");
    expect(segmentOfHash("#/")).toBe("");
    expect(segmentOfHash("")).toBe("");
    expect(segmentOfHash("#/s/123")).toBe("s");
  });
});
