// Where the hash points: the route and the view (Chat / Terminal).
import { type Route, type View } from "../lib/lib";

// the view (Chat / Terminal / herdr) lives in the hash too (?view=), so back and refresh keep it
export function viewOf(): View {
  const v = new URLSearchParams(location.hash.split("?")[1] ?? "").get("view");
  return v === "terminal" ? v : "chat";
}
export function readRoute(): Route {
  const h = location.hash.slice(1);
  const m = h.match(/^\/s\/([0-9a-f-]{36})/);
  if (m) return { page: "session", id: m[1] };
  if (h === "/bots" || h.startsWith("/bots?")) return { page: "bots" };
  if (h.startsWith("/bot/")) return { page: "bot", key: decodeURIComponent(h.slice(5)) };
  if (h.startsWith("/wbot/")) return { page: "wbot", bot: decodeURIComponent(h.slice(6).split("?")[0]) };
  if (h.startsWith("/workspaces")) return { page: "workspaces" };
  if (h.startsWith("/team")) return { page: "team" };
  if (h.startsWith("/herdr")) return { page: "herdr" };
  if (h.startsWith("/rooms")) return { page: "rooms", room: h.split("?")[0].split("/")[2] || undefined };
  if (h.startsWith("/tasks")) return { page: "tasks" };
  if (h.startsWith("/chats")) return { page: "chats" };
  if (h === "/sessions" || h.startsWith("/sessions?")) return { page: "sessions" };
  if (h.startsWith("/pair")) return { page: "pair" };
  if (h.startsWith("/data")) return { page: "data" };
  if (h.startsWith("/settings")) return { page: "settings" };
  if (h.startsWith("/proof")) return { page: "proof" };
  if (h.startsWith("/plugins")) return { page: "plugins" };
  if (h.startsWith("/newbot")) return { page: "newbot" };
  // Office 3D; ?demo=N fills it with N made-up cats (the office module caps N)
  if (h.startsWith("/office")) {
    const d = new URLSearchParams(h.split("?")[1] ?? "").get("demo");
    return { page: "office", demo: d === null ? undefined : Math.max(1, Math.round(Number(d) || 48)) };
  }
  if (h.startsWith("/awaken")) {
    const q = new URLSearchParams(h.split("?")[1] ?? "");
    return { page: "awaken", name: q.get("name") ?? "Purrbot", folder: q.get("f") ?? undefined, all: q.get("all") === "1", at: q.get("t") ? Number(q.get("t")) : undefined };
  }
  if (h.startsWith("/new")) {
    const q = new URLSearchParams(h.split("?")[1] ?? "");
    return { page: "new", cwd: q.get("cwd") ?? "", auth: q.get("auth") ?? undefined, bot: q.get("bot") ?? undefined };
  }
  return { page: "home" };
}
