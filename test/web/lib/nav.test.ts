import { afterAll, describe, expect, test } from "bun:test";
import { NAV, PALETTE, PHONE_TABS, SIDEBAR_FOOTER, SIDEBAR_MAIN, SIDEBAR_REST, type NavId, isOn, segmentOfHash, segmentOfRoute } from "../../../web/src/lib/nav";
import { readRoute } from "../../../web/src/app/routing";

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
    const pages = ["new", "chats", "herdr", "office", "bots", "newbot", "team", "rooms", "tasks", "workspaces", "data", "proof", "plugins", "pair", "settings"];
    for (const page of pages) expect({ page, inPalette: PALETTE.some((id) => isOn(id, page)) }).toEqual({ page, inPalette: true });
  });

  test("the sidebars list the same rows in every look, Pair and Settings in the footer", () => {
    expect([...SIDEBAR_MAIN, ...SIDEBAR_REST].map((id) => NAV[id].label)).toEqual([
      "New chat", "Live board", "Office", "Bots", "Team", "Rooms", "Tasks", "Workspaces", "Your data",
    ]);
    expect(SIDEBAR_FOOTER).toEqual(["pair", "settings"]);
  });

  test("New bot is the Bots row's +, still a page of its own (palette, Bots page)", () => {
    expect(NAV.bots.add).toBe("newbot");
    expect(SIDEBAR_REST).not.toContain("newbot");
    expect(PALETTE).toContain("newbot");
    // every page is reachable from the sidebar: a row or a row's +
    const reach = new Set([...SIDEBAR_MAIN, ...SIDEBAR_REST, ...SIDEBAR_FOOTER].flatMap((id) => [id, ...(NAV[id].add ? [NAV[id].add!] : [])]));
    // Proof and Plugins are reached from Settings (and the palette), like the rest of Settings
    for (const id of ids.filter((x) => x !== "today" && x !== "chats" && x !== "proof" && x !== "plugins")) expect({ id, reachable: reach.has(id) }).toEqual({ id, reachable: true });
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

// Nat 2026-12-08: "make ux menu consistency of each theme". The looks differ in sizes and colours only; these read the
// two sidebars and the top bar as text, so a look that grows its own row, its own bell or its own Debug fails here.
describe("every look has the same menu and controls", () => {
  const src = (f: string) => require("node:fs").readFileSync(require("node:path").join(import.meta.dir, "..", "..", "..", "web", "src", f), "utf8") as string;
  const site = src("components/SiteSidebar.tsx");
  const app = src("App.tsx");
  const bar = src("app/TopBar.tsx");
  test("one sidebar for every look, its rows, Search and the Settings rule from nav.ts", () => {
    expect(app).toContain("<SiteSidebar");
    expect(app).not.toMatch(/<Sidebar\b/);
    for (const s of [site]) {
      for (const name of ["SIDEBAR_MAIN", "SIDEBAR_REST", "SEARCH", "SETTINGS_ON"]) expect(s).toContain(name);
      // the footer: Pair a phone and Settings, and they mark the current page
      expect(s).toContain('href="#/pair"');
      expect(s).toContain('href="#/settings"');
      expect(s).toContain('aria-current={SETTINGS_ON.includes(page)');
    }
  });
  test("the bell, Debug and the sidebar button live in the top bar only, one each", () => {
    for (const s of [site]) {
      expect(s).not.toContain("NotificationBell");
      expect(s).not.toContain("Debug: what happens");
      expect(s).not.toContain("Hide sidebar");
    }
    expect(bar.match(/<NotificationBell /g)?.length).toBe(1);
    expect(bar.match(/aria-label=\{t\("Debug: what happens behind the page"\)\}/g)?.length).toBe(1);
    expect(bar.match(/onClick=\{\(\) => setSideOpen\(!sideOpen\)\}/g)?.length).toBe(1);
    expect(bar).toContain("<LookButton />");
  });
  test("page titles come from nav.ts, never a look's own word", () => {
    const title = src("app/BarTitle.tsx");
    expect(title).not.toMatch(/LOOK === "purple" \? "Settings"/);
    expect(title).not.toMatch(/<h1 className=\{barTitle\}>[A-Z]/);
  });
});

describe("menu text goes through t()", () => {
  const src = (f: string) => require("node:fs").readFileSync(require("node:path").join(import.meta.dir, "..", "..", "..", "web", "src", f), "utf8") as string;
  test("every nav.ts label and short name is t(\"…\")", () => {
    const nav = src("lib/nav.ts");
    expect(nav).not.toMatch(/(label|short): "/);
    expect(nav.match(/label: t\("/g)?.length).toBeGreaterThanOrEqual(Object.keys(NAV).length);
  });
});
