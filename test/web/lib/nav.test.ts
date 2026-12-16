import { afterAll, describe, expect, test } from "bun:test";
import { GROUPS, NAV, PALETTE, PHONE_TABS, SIDEBAR_FOOTER, SIDEBAR_MAIN, SIDEBAR_REST, type NavId, groupOf, isOn, segmentOfHash, segmentOfRoute, tabSegment } from "../../../web/src/lib/nav";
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
    // home is the desktop's Chats row (#/: needs you + yours); chats is the full list behind it (the phone's Chats tab)
    const labels = ids.filter((id) => id !== "home").map((id) => NAV[id].label);
    expect(new Set(labels).size).toBe(labels.length);
    expect(NAV.home.label).toBe(NAV.chats.label);
    const routes = ids.filter((id) => id !== "today").map((id) => NAV[id].route); // Today is the phone's #/
    expect(new Set(routes).size).toBe(routes.length);
  });

  test("every page a person opens by name is in the palette", () => {
    const pages = ["new", "chats", "sessions", "herdr", "office", "bots", "newbot", "team", "rooms", "tasks", "workspaces", "data", "proof", "plugins", "pair", "settings"];
    for (const page of pages) expect({ page, inPalette: PALETTE.some((id) => isOn(id, page)) }).toEqual({ page, inPalette: true });
  });

  test("the sidebar has 5 places (Nat 2026-12-11: 11 rows were too many): Chats, Live, Bots, Workspaces, Settings", () => {
    expect([...SIDEBAR_MAIN, ...SIDEBAR_REST].map((id) => NAV[id].label)).toEqual(["New chat", "Chats", "Live", "Bots", "Workspaces"]);
    expect(SIDEBAR_FOOTER).toEqual(["settings"]);
  });

  test("every page is reachable from the sidebar: a row, or a tab of a row's page (old addresses still open it)", () => {
    const rows = new Set<NavId>([...SIDEBAR_MAIN, ...SIDEBAR_REST, ...SIDEBAR_FOOTER]);
    const tabs = new Set(GROUPS.flatMap((g) => g.tabs.map((x) => x.id)));
    // newbot: the Bots page's own button; chats: Home's "every chat" link and the phone's tab; today: the phone's #/
    for (const id of ids.filter((x) => !["newbot", "chats", "today"].includes(x))) expect({ id, reachable: rows.has(id) || tabs.has(id) }).toEqual({ id, reachable: true });
    expect(PALETTE).toContain("newbot");
  });

  test("grouped pages: each tab opens its own address, and the group's row is current on every tab", () => {
    for (const g of GROUPS)
      for (const x of g.tabs) {
        const seg = segmentOfRoute(open("#" + NAV[x.id].route));
        expect({ tab: x.id, seg: tabSegment(x.id), group: groupOf(seg)?.of }).toEqual({ tab: x.id, seg, group: g.of });
        expect({ tab: x.id, rowOn: g.of === "settings" || isOn(g.of, seg) }).toEqual({ tab: x.id, rowOn: true });
      }
    expect(groupOf("rooms")?.of).toBe("workspaces");
    expect(groupOf("office")?.of).toBe("live");
    expect(groupOf("bots")).toBeUndefined();
  });

  test("the phone's tab bar: Today, Chats, Live, Bots (More opens the sidebar)", () => {
    expect(PHONE_TABS.map((id) => NAV[id].short ?? NAV[id].label)).toEqual(["Today", "Chats", "Live", "Bots"]);
  });

  test("a session counts as Chats on the phone; #/ is Home (Chats) on a desktop and Today on a phone; Bots is #/bots", () => {
    expect(isOn("chats", segmentOfRoute(open("#/s/0b380ec3-fcc5-4b30-a784-db27ed8daa10")))).toBe(true);
    expect(isOn("home", segmentOfHash("#/"))).toBe(true);
    expect(isOn("bots", segmentOfHash("#/"))).toBe(false);
    expect(isOn("bots", segmentOfHash("#/bots"))).toBe(true);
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
      // the footer: Settings, current on its own page and its tabs (Pair a phone is one of them)
      expect(s).not.toContain('href="#/pair"');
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
