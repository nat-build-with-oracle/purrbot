// The Cloudflare tunnel plugin (Nat 2026-12-07: "cloudflared too i need to toggle cf tunnel"): a public https address for
// this purrbot, on and off from Settings. purrbot runs this file as its own process when the plugin is on
// (plugins/README.md); cloudflared itself is handled in tunnel.ts.
//
// The address is public. A visitor through it counts as remote to purrbot's pairing gate (pair.ts viaCloudflare): they
// see the pairing page until they pair, and a tailnet login they claim counts for nothing.
import { definePlugin, type Status } from "../sdk";
import { Tunnel, type TunnelState } from "./tunnel";

let tunnel: Tunnel | null = null;

const clock = (at: number | null) => (at ? new Date(at).toLocaleTimeString("en-GB", { hour12: false }) : "-");

function statusOf(s: TunnelState, port: number, hostname?: string): Status {
  const facts = [
    { label: "Kind", value: s.mode === "quick" ? "Quick tunnel (a new trycloudflare.com address each start)" : `Your own tunnel (${hostname})` },
    { label: "Points at", value: `http://127.0.0.1:${port}` },
  ];
  const actions = s.mode === "quick" && s.state === "on" ? ["renew"] : [];
  if (s.state === "on") return { state: "on", url: s.url ?? undefined, summary: s.mode === "quick" ? "Public now, at a random address" : `Public now at ${hostname}`, facts: [...facts, { label: "Since", value: clock(s.since) }], actions };
  if (s.state === "error") return { state: "error", error: s.error ?? "the tunnel failed", facts, actions };
  if (s.state === "off") return { state: "off", facts, actions };
  return { state: "starting", summary: s.mode === "quick" ? "Asking Cloudflare for an address…" : "Connecting your tunnel…", facts, actions };
}

definePlugin({
  start(ctx) {
    const token = ctx.settings.tokenRef ? ctx.secret("tokenRef") : undefined;
    if (ctx.settings.tokenRef && !token) throw new Error(`no token came from pass entry "${ctx.settings.tokenRef}"`);
    const hostname = ctx.settings.hostname;
    tunnel = new Tunnel({ port: ctx.port, token, hostname, onChange: (s) => ctx.status(statusOf(s, ctx.port, hostname)), log: ctx.log });
    tunnel.start();
  },
  stop: () => tunnel?.stop(),
  actions: {
    renew: () => {
      if (!tunnel) throw new Error("not started");
      return tunnel.renew();
    },
  },
});
