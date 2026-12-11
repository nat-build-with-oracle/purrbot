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
  Users,
  Bot,
} from "lucide-react";
import type { Route } from "./lib";
import { t } from "./i18n";

export type NavId = "new" | "live" | "office" | "bots" | "newbot" | "team" | "rooms" | "tasks" | "workspaces" | "data" | "pair" | "settings" | "proof" | "plugins" | "today" | "chats";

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
  new: { label: t("New chat"), route: "/new", Icon: SquarePen, hint: "⇧⌘O", on: ["new"] },
  live: { label: t("Live board"), short: t("Live"), route: "/herdr", Icon: Activity, on: ["herdr"] },
  office: { label: t("Office"), route: "/office", Icon: Building2, on: ["office"] },
  // its own route: on a phone #/ is Today, so the Bots page needs an address of its own (#/ still shows it on a desktop)
  bots: { label: t("Bots"), route: "/bots", Icon: Bot, on: ["", "bots", "bot", "wbot"], add: "newbot" },
  newbot: { label: t("New bot"), route: "/newbot", Icon: BotMessageSquare, on: ["newbot"] },
  team: { label: t("Team"), route: "/team", Icon: Users, on: ["team"] },
  rooms: { label: t("Rooms"), route: "/rooms", Icon: MessagesSquare, on: ["rooms"] },
  tasks: { label: t("Tasks"), route: "/tasks", Icon: ListChecks, on: ["tasks"] },
  workspaces: { label: t("Workspaces"), route: "/workspaces", Icon: Layers, on: ["workspaces"] },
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

// Sidebars: the first group (big rows in Purple), then the rest. Pair a phone and Settings sit in their footers. New bot
// is the "+" on the Bots row, not a row of its own: "Bots" over "New bot" read as two places (Nat's screenshot,
// 2026-12-07), and the row pushed the session list further down.
// Every look draws the same groups in the same order (Nat 2026-12-08: "make ux menu consistency of each theme"): the main
// group with Search after New chat, a rule, then the rest. Only sizes and colours differ per look.
export const SIDEBAR_MAIN: NavId[] = ["new", "live", "office"];
// Search opens the command palette, so it has no page of its own; every sidebar shows it right after New chat
export const SEARCH = { label: t("Search"), hint: "⌘K" } as const;
export const SIDEBAR_REST: NavId[] = ["bots", "team", "rooms", "tasks", "workspaces", "data"];
export const SIDEBAR_FOOTER: NavId[] = ["pair", "settings"];
// The phone's floating tab bar; More opens the sidebar with everything else.
export const PHONE_TABS: NavId[] = ["today", "chats", "live", "office"];
// The command palette's "Go to" group: every page a person may want by name.
export const PALETTE: NavId[] = ["new", "chats", "live", "office", "bots", "newbot", "team", "rooms", "tasks", "workspaces", "data", "proof", "plugins", "pair", "settings"];

// "#/rooms/abc?x=1" -> "rooms"; "#/" -> ""; "#/s/<id>" -> "s"
export const segmentOfHash = (hash: string): string => hash.replace(/^#\/?/, "").split(/[/?]/)[0];
// the same segment from a parsed route
export const segmentOfRoute = (route: Route): string => (route.page === "home" ? "" : route.page === "session" ? "s" : route.page);
export const isOn = (id: NavId, segment: string): boolean => NAV[id].on.includes(segment);
// The footer's Settings button is current on Settings and on the pages Settings links to that have no row of their own
// (Proof, Plugins). Your data has its own row, so it lights that row only.
export const SETTINGS_ON = ["settings", "proof", "plugins"];
