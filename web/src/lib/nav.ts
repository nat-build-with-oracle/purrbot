// One menu for every surface (Nat 2026-12-07: "check all features revise menu check completeness"). The Classic
// sidebar, the newer looks' sidebar, the phone tab bar and the command palette used to keep their own lists, and they
// drifted: "New session" here and "New chat" there, "herdr sessions" / "Live board" / "Live" for one page, Team / Rooms /
// Tasks hidden in Classic unless a team was open, Your data only in Classic, the palette without Live board, Rooms or
// Tasks. Every surface now takes its rows from here, so a page added once shows everywhere with one name.
import {
  Activity,
  BotMessageSquare,
  Building2,
  HardDrive,
  Layers,
  ListChecks,
  type LucideIcon,
  MessageCircle,
  MessagesSquare,
  Puzzle,
  Settings,
  ShieldCheck,
  Smartphone,
  SquarePen,
  Sun,
  Table2,
  Users,
  Bot,
} from "lucide-react";
import type { Route } from "./lib";
import { t } from "./i18n";

export type NavId = "home" | "sessions" | "new" | "live" | "office" | "bots" | "newbot" | "team" | "rooms" | "tasks" | "workspaces" | "data" | "pair" | "settings" | "proof" | "plugins" | "today" | "chats";

export type NavItem = {
  label: string;
  short?: string; // the phone tab's name, when the full label is too long for it
  route: string; // the hash, without "#"
  Icon: LucideIcon;
  hint?: string; // keyboard shortcut shown beside the row
  on: string[]; // first hash segments that make this row the current page ("" = home, "s" = a session)
  add?: NavId; // the sidebars show this page as a "+" at the end of the row (Bots: New bot)
};

export const NAV: Record<NavId, NavItem> = {
  // Home (CalmHome on a desktop): what needs you and your own chats; Chats (#/chats) is the full list behind it
  home: { label: t("Chats"), route: "/", Icon: MessageCircle, on: ["", "chats", "s", "sessions"] },
  // every session, whose it is and which project / folder (Nat 2026-12-16)
  sessions: { label: t("Sessions"), route: "/sessions", Icon: Table2, on: ["sessions"] },
  new: { label: t("New chat"), route: "/new", Icon: SquarePen, hint: "⇧⌘O", on: ["new"] },
  // Live: the Live board, the Office and Team are three views of one page (tabs, GROUPS below)
  live: { label: t("Live"), route: "/herdr", Icon: Activity, on: ["herdr", "office", "team"] },
  office: { label: t("Office"), route: "/office", Icon: Building2, on: ["office"] },
  // its own route: on a phone #/ is Today, so the Bots page needs an address of its own (#/ still shows it on a desktop)
  bots: { label: t("Bots"), route: "/bots", Icon: Bot, on: ["bots", "bot", "wbot", "newbot"] }, // New bot is the Bots page's own button
  newbot: { label: t("New bot"), route: "/newbot", Icon: BotMessageSquare, on: ["newbot"] },
  team: { label: t("Team"), route: "/team", Icon: Users, on: ["team"] },
  rooms: { label: t("Rooms"), route: "/rooms", Icon: MessagesSquare, on: ["rooms"] },
  tasks: { label: t("Tasks"), route: "/tasks", Icon: ListChecks, on: ["tasks"] },
  // Rooms and Tasks belong to a team, so they are tabs of Workspaces
  workspaces: { label: t("Workspaces"), route: "/workspaces", Icon: Layers, on: ["workspaces", "rooms", "tasks"] },
  data: { label: t("Your data"), route: "/data", Icon: HardDrive, on: ["data"] },
  pair: { label: t("Pair a phone"), route: "/pair", Icon: Smartphone, on: ["pair"] },
  settings: { label: t("Settings"), route: "/settings", Icon: Settings, hint: "⌘,", on: ["settings"] },
  proof: { label: t("Proof"), route: "/proof", Icon: ShieldCheck, on: ["proof"] },
  // the plugin library (MQTT, a Cloudflare tunnel...): a section of Settings, and a page of its own for the palette
  plugins: { label: t("Plugins"), route: "/plugins", Icon: Puzzle, on: ["plugins"] },
  // phone only: its home is Today, and Chats lists the sessions the desktop shows in the sidebar's history
  today: { label: t("Today"), route: "/", Icon: Sun, on: [""] },
  chats: { label: t("Chats"), route: "/chats", Icon: MessageCircle, on: ["chats", "s"] },
};

// Sidebars (Nat 2026-12-11, "too much, too messy": 11 rows became 5): New chat and Search, then Chats, Live, Bots,
// Workspaces; Settings sits in the footer. Pages that used to have a row of their own are tabs of the page they belong to
// (GROUPS), and their old addresses still open them. Every look draws the same rows; only sizes and colours differ.
export const SIDEBAR_MAIN: NavId[] = ["new"];
// Search opens the command palette, so it has no page of its own; every sidebar shows it right after New chat
export const SEARCH = { label: t("Search"), hint: "⌘K" } as const;
export const SIDEBAR_REST: NavId[] = ["home", "live", "bots", "workspaces"];
export const SIDEBAR_FOOTER: NavId[] = ["settings"];
// The phone's floating tab bar; More opens the sidebar with everything else.
export const PHONE_TABS: NavId[] = ["today", "chats", "live", "bots"];
// Pages shown as tabs of one page: the row that is current for all of them, and each tab's name
export const GROUPS: { of: NavId; tabs: { id: NavId; label: string }[] }[] = [
  // the full chat list and the Sessions table (whose, which project / folder) are two views of Chats; Home stays tab-less
  { of: "home", tabs: [{ id: "chats", label: NAV.chats.label }, { id: "sessions", label: NAV.sessions.label }] },
  { of: "live", tabs: [{ id: "live", label: t("Board") }, { id: "office", label: NAV.office.label }, { id: "team", label: NAV.team.label }] },
  { of: "workspaces", tabs: [{ id: "workspaces", label: NAV.workspaces.label }, { id: "rooms", label: NAV.rooms.label }, { id: "tasks", label: NAV.tasks.label }] },
  {
    of: "settings",
    tabs: [
      { id: "settings", label: NAV.settings.label },
      { id: "data", label: NAV.data.label },
      { id: "plugins", label: NAV.plugins.label },
      { id: "proof", label: NAV.proof.label },
      { id: "pair", label: NAV.pair.label },
    ],
  },
];
// the group a page (its first hash segment) is a tab of, or undefined
export const tabSegment = (id: NavId) => NAV[id].route.replace(/^\//, "").split(/[/?]/)[0];
export const groupOf = (segment: string) => GROUPS.find((g) => g.tabs.some((x) => tabSegment(x.id) === segment));
// The command palette's "Go to" group: every page a person may want by name.
export const PALETTE: NavId[] = ["new", "chats", "sessions", "live", "office", "bots", "newbot", "team", "rooms", "tasks", "workspaces", "data", "proof", "plugins", "pair", "settings"];

// "#/rooms/abc?x=1" -> "rooms"; "#/" -> ""; "#/s/<id>" -> "s"
export const segmentOfHash = (hash: string): string => hash.replace(/^#\/?/, "").split(/[/?]/)[0];
// the same segment from a parsed route
export const segmentOfRoute = (route: Route): string => (route.page === "home" ? "" : route.page === "session" ? "s" : route.page);
export const isOn = (id: NavId, segment: string): boolean => NAV[id].on.includes(segment);
// The footer's Settings button is current on Settings and on the pages Settings links to that have no row of their own
// (Proof, Plugins, Your data, Pair a phone: its tabs).
export const SETTINGS_ON = ["settings", "proof", "plugins", "data", "pair"];
