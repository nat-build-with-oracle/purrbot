// Tailnet sign-in (Nat 2026-12-12: "make tailnet user like a plugin that have interface tailnet is one of the kind"):
// a sign-in plugin of kind "proxy" (plugin.json "signin": { "kind": "proxy", "provider": "tailnet" }). tailscale serve
// names the person on every request (Tailscale-User-Login), so purrbot checks each request itself
// (server/http/signin-proxy.ts) and never asks this process who someone is. Switching the plugin on and off opens and
// closes tailnet logins; this process says what it sees and answers the Check button.
import { definePlugin, type Context, type Status } from "../sdk";
import { ownerLogin, servedUrls, type ServeStatus, type TailscaleStatus } from "./tailnet";

const ON = "People on this tailnet come in by their tailnet login";
const RULES: NonNullable<Status["facts"]> = [
  { label: "The tailnet owner", value: "an admin in every sign-in mode, with this plugin on or off" },
  { label: "Anyone else", value: "waits until an admin approves them (Settings → People)" },
];

// a tailscale command's JSON, or null: no tailscale here, not logged in, or no answer in 4 s
async function tailscaleJson<T>(args: string[]): Promise<T | null> {
  try {
    const p = Bun.spawn(["tailscale", ...args], { stdout: "pipe", stderr: "ignore", stdin: "ignore" });
    const timer = setTimeout(() => p.kill(), 4000);
    const [out] = await Promise.all([new Response(p.stdout).text(), p.exited]);
    clearTimeout(timer);
    return out.trim() ? (JSON.parse(out) as T) : null;
  } catch {
    return null;
  }
}

async function check(ctx: Context): Promise<string> {
  const [serve, status] = await Promise.all([tailscaleJson<ServeStatus>(["serve", "status", "--json"]), tailscaleJson<TailscaleStatus>(["status", "--json"])]);
  const urls = serve ? servedUrls(serve, ctx.port) : [];
  const owner = status ? ownerLogin(status) : null;
  const serveCmd = `tailscale serve --bg ${ctx.port}`;
  ctx.status({
    state: "on",
    summary: urls.length ? ON : "On, but tailscale serve does not send anything to purrbot yet",
    facts: [{ label: "Served at", value: urls.join(" · ") || "nothing yet" }, { label: "Owner", value: owner ?? "unknown: is tailscale logged in?" }, ...RULES],
    ...(urls.length ? {} : { copy: serveCmd }),
  });
  if (!urls.length) return `tailscale serve does not send anything to purrbot yet: ${serveCmd}`;
  return `served at ${urls.join(", ")}${owner ? `; the owner is ${owner}` : ""}`;
}

definePlugin({
  start(ctx) {
    ctx.status({ state: "on", summary: ON, facts: RULES });
  },
  actions: { check },
});
