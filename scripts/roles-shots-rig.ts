#!/usr/bin/env bun
// A throwaway purrbot for screenshots of the roles work (never the live server, never ~/.config/purrbot): a team with
// two bots, an admin chat, a user "mai" with a password and two chats, a token, a pending tailnet login, and two small
// proxies on localhost that make the browser look like it comes through tailscale serve:
//   http://127.0.0.1:<port>        this computer = admin (Settings > People)
//   http://localhost:<port+1>      a visitor on the tailnet: sign in as mai / "mai password 1"
//   http://localhost:<port+2>      a tailnet login nobody approved yet (pending page)
// Runs until killed (Ctrl-C), then stops its server by its own PID.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { cookieOf, REMOTE, startServer } from "../test/server/http/test-server";

const s = await startServer();
const bots = ["alpha", "beta"].map((b) => join(s.dir, "bots", b));
for (const b of bots) mkdirSync(b, { recursive: true });
await s.call("POST", "/api/workspaces/new", { name: "Cafe team" });
await s.call("POST", "/api/workspaces/cafe-team/add", { cwd: bots[0], name: "Alpha", title: "Orders and stock" });
await s.call("POST", "/api/workspaces/cafe-team/add", { cwd: bots[1], name: "Beta", title: "Menu and prices" });
const inv = await s.call("POST", "/api/users/invite", { login: "mai", name: "Mai" });
const acc = await s.call("POST", "/api/auth/invite", { token: new URL(inv.body.link).searchParams.get("invite")!, password: "mai password 1" }, REMOTE);
const mai = { ...REMOTE, cookie: cookieOf(acc.headers) };
await s.call("POST", "/api/me/tokens", { name: "laptop" }, mai);
const turn = (who: Record<string, string>, body: Record<string, unknown>) => s.call("POST", "/api/turn", { prompt: "hi", ...body }, who);
await turn(mai, { workspace: "cafe-team", bot: "alpha", prompt: "How many matcha tins are left?" });
await turn(mai, { workspace: "cafe-team", bot: "beta", prompt: "Draft a winter menu" });
await turn({}, { workspace: "cafe-team", bot: "alpha", cwd: bots[0], prompt: "Weekly stock check" });
await s.call("POST", "/api/users/invite", { login: "ben", name: "Ben" });
for (const l of ["newbie@example.com", "guest@example.com"]) await s.call("GET", "/api/me", undefined, { ...REMOTE, "tailscale-user-login": l });

const proxy = (port: number, add: Record<string, string>) =>
  Bun.serve({
    port,
    hostname: "127.0.0.1",
    async fetch(req, srv) {
      const u = new URL(req.url);
      const h = new Headers(req.headers);
      for (const [k, v] of Object.entries(add)) h.set(k, v);
      h.set("host", `localhost:${port}`);
      const r = await fetch(`${s.base}${u.pathname}${u.search}`, { method: req.method, headers: h, body: req.body, redirect: "manual", timeout: false } as RequestInit);
      return new Response(r.body, { status: r.status, headers: r.headers });
    },
  });
const userP = proxy(s.port + 1, { "x-forwarded-for": "100.64.0.9" });
const pendP = proxy(s.port + 2, { "x-forwarded-for": "100.64.0.10", "tailscale-user-login": "newbie@example.com" });
console.log(`ADMIN http://127.0.0.1:${s.port}\nUSER http://localhost:${userP.port}\nPENDING http://localhost:${pendP.port}\nDIR ${s.dir}`);
const stop = async () => {
  userP.stop(true);
  pendP.stop(true);
  await s.stop();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
await new Promise(() => {});
