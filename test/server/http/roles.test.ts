// Roles end to end, on a whole test server (test-server.ts: own port, own data, fake claude): who gets in, what a
// user may call, that a user sees and touches only their own sessions, and that admins are unchanged.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { cookieOf, REMOTE, startServer } from "./test-server";

let s: Awaited<ReturnType<typeof startServer>>;
let mai: Record<string, string>; // a user, by sign-in cookie, from a phone
let ben: Record<string, string>; // another user, by API token, from this computer
let maiSession = "";
let benSession = "";
const BOT_WS = "demo-team";

async function person(login: string, how: "cookie" | "token") {
  const inv = await s.call("POST", "/api/users/invite", { login, name: login.toUpperCase() });
  expect(inv.status).toBe(200);
  const token = new URL(inv.body.link).searchParams.get("invite")!;
  const acc = await s.call("POST", "/api/auth/invite", { token, password: "correct horse battery" }, REMOTE);
  expect(acc.status).toBe(200);
  const c = { ...REMOTE, cookie: cookieOf(acc.headers) };
  if (how === "cookie") return c;
  const t = await s.call("POST", "/api/me/tokens", { name: "cli" }, c);
  expect(t.body.token).toStartWith("pbt_");
  return { authorization: `Bearer ${t.body.token}` };
}
async function turn(who: Record<string, string>, body: Record<string, unknown>) {
  const r = await s.call("POST", "/api/turn", { prompt: "hello", ...body }, who);
  if (r.status !== 200) return { status: r.status, body: r.body, sessionId: "" };
  const init = r.text.split("\n").filter(Boolean).map((l) => JSON.parse(l)).find((e) => e.type === "init");
  return { status: r.status, body: r.text, sessionId: init?.sessionId as string };
}

beforeAll(async () => {
  s = await startServer();
  // a team with one bot, made by this computer (admin)
  const bot = join(s.dir, "bots", "alpha");
  mkdirSync(bot, { recursive: true });
  expect((await s.call("POST", "/api/workspaces/new", { name: "Demo team" })).status).toBe(200);
  expect((await s.call("POST", `/api/workspaces/${BOT_WS}/add`, { cwd: bot, name: "Alpha" })).status).toBe(200);
  const beta = join(s.dir, "bots", "beta");
  mkdirSync(beta, { recursive: true });
  expect((await s.call("POST", `/api/workspaces/${BOT_WS}/add`, { cwd: beta, name: "Beta" })).status).toBe(200);
  mai = await person("mai", "cookie");
  ben = await person("ben", "token");
}, 30_000);
afterAll(async () => {
  await s?.stop();
});

describe("the role table", () => {
  test("every route of the app is classified", async () => {
    const r = await s.call("GET", "/api/roles");
    expect(r.status).toBe(200);
    expect(r.body.unclassified).toEqual([]);
    expect(r.body.routes.length).toBeGreaterThan(120);
  });
  test("a user cannot read the table", async () => {
    expect((await s.call("GET", "/api/roles", undefined, mai)).status).toBe(403);
  });
});

describe("who gets in", () => {
  test("this computer is admin, as before", async () => {
    const r = await s.call("GET", "/api/me");
    expect(r.body).toMatchObject({ role: "admin", how: "local", person: false });
  });
  test("a phone with nothing: the sign-in page, and 401 on the API", async () => {
    const page = await s.call("GET", "/", undefined, REMOTE);
    expect(page.status).toBe(401);
    expect(page.text).toContain("Sign in with a passkey");
    expect((await s.call("GET", "/api/sessions", undefined, REMOTE)).status).toBe(401);
  });
  test("the tailnet owner list (PURRBOT_TAILNET_USERS) stays admin", async () => {
    const r = await s.call("GET", "/api/me", undefined, { ...REMOTE, "tailscale-user-login": "owner@example.com" });
    expect(r.body).toMatchObject({ role: "admin", how: "tailnet" });
    expect((await s.call("GET", "/api/config", undefined, { ...REMOTE, "tailscale-user-login": "owner@example.com" })).status).toBe(200);
  });
  test("a Cloudflare tunnel never trusts Tailscale-User-Login", async () => {
    const cf = { "cf-ray": "8f0-SIN", "cf-connecting-ip": "203.0.113.9", "x-forwarded-for": "203.0.113.9", "tailscale-user-login": "owner@example.com" };
    expect((await s.call("GET", "/api/me", undefined, cf)).status).toBe(401);
    expect((await s.call("GET", "/api/config", undefined, cf)).status).toBe(401);
    // and a stranger's login through the tunnel is not even recorded as pending
    await s.call("GET", "/api/me", undefined, { ...cf, "tailscale-user-login": "evil@example.com" });
    const people = await s.call("GET", "/api/users");
    expect(people.body.map((u: { login: string }) => u.login)).not.toContain("evil@example.com");
  });
  test("wrong name and wrong password answer the same, and tries are limited", async () => {
    const a = await s.call("POST", "/api/auth/login", { login: "mai", password: "nope nope nope" }, { "x-forwarded-for": "100.64.0.77" });
    const b = await s.call("POST", "/api/auth/login", { login: "nobody", password: "nope nope nope" }, { "x-forwarded-for": "100.64.0.77" });
    expect(a.status).toBe(401);
    expect(b.body).toEqual(a.body);
    for (let i = 0; i < 5; i++) await s.call("POST", "/api/auth/login", { login: "mai", password: "nope nope nope" }, { "x-forwarded-for": "100.64.0.77" });
    const locked = await s.call("POST", "/api/auth/login", { login: "mai", password: "correct horse battery" }, { "x-forwarded-for": "100.64.0.77" });
    expect(locked.status).toBe(429);
    // another address is not locked out
    const ok = await s.call("POST", "/api/auth/login", { login: "mai", password: "correct horse battery" }, { "x-forwarded-for": "100.64.0.78" });
    expect(ok.status).toBe(200);
    expect(ok.headers.get("set-cookie")).toMatch(/purrbot_user=.+; Path=\/; Max-Age=\d+; HttpOnly; Secure; SameSite=Lax/);
  });
  test("an invite link works once", async () => {
    const inv = await s.call("POST", "/api/users/invite", { login: "once" });
    const token = new URL(inv.body.link).searchParams.get("invite")!;
    expect((await s.call("GET", `/?invite=${token}`, undefined, REMOTE)).text).toContain("Set your password");
    expect((await s.call("POST", "/api/auth/invite", { token, password: "short" }, REMOTE)).status).toBe(400);
    expect((await s.call("POST", "/api/auth/invite", { token, password: "long enough password" }, REMOTE)).status).toBe(200);
    expect((await s.call("POST", "/api/auth/invite", { token, password: "long enough password" }, REMOTE)).status).toBe(400);
  });
  test("passwords and tokens are not stored plain", async () => {
    const raw = await Bun.file(join(s.dir, "config", "users.json")).text();
    expect(raw).not.toContain("correct horse battery");
    expect(raw).not.toContain(ben.authorization.slice(7));
    expect(raw).toContain("$argon2id$");
    const mode = (await import("node:fs")).statSync(join(s.dir, "config", "users.json")).mode & 0o777;
    expect(mode).toBe(0o600);
  });
  test("logout ends the cookie", async () => {
    const lg = await s.call("POST", "/api/auth/login", { login: "mai", password: "correct horse battery" }, REMOTE);
    const c = { ...REMOTE, cookie: cookieOf(lg.headers) };
    expect((await s.call("GET", "/api/me", undefined, c)).status).toBe(200);
    await s.call("POST", "/api/auth/logout", undefined, c);
    expect((await s.call("GET", "/api/me", undefined, c)).status).toBe(401);
  });
});

describe("pending tailnet logins", () => {
  const stranger = { ...REMOTE, "tailscale-user-login": "new@example.com" };
  test("see only the waiting page and their own /api/me", async () => {
    const page = await s.call("GET", "/", undefined, stranger);
    expect(page.status).toBe(403);
    expect(page.text).toContain("Waiting for approval");
    // no static asset either
    expect((await s.call("GET", "/assets/index.js", undefined, stranger)).status).toBe(403);
    expect((await s.call("GET", "/api/me", undefined, stranger)).body).toMatchObject({ status: "pending", role: "user" });
    for (const [m, p] of [["GET", "/api/sessions"], ["GET", "/api/workspaces"], ["GET", "/api/info"], ["POST", "/api/turn"], ["GET", "/api/approvals"]])
      expect((await s.call(m, p, m === "POST" ? {} : undefined, stranger)).status).toBe(403);
  });
  test("the admin approves and picks the role; blocked is refused", async () => {
    const people = await s.call("GET", "/api/users");
    const u = people.body.find((x: { login: string }) => x.login === "new@example.com");
    expect(u.status).toBe("pending");
    expect(people.body[0].status).toBe("pending"); // pending first
    expect((await s.call("PUT", `/api/users/${u.id}`, { status: "approved", role: "user" })).body.status).toBe("approved");
    expect((await s.call("GET", "/api/workspaces", undefined, stranger)).status).toBe(200);
    expect((await s.call("GET", "/api/config", undefined, stranger)).status).toBe(403);
    await s.call("PUT", `/api/users/${u.id}`, { status: "blocked" });
    expect((await s.call("GET", "/api/workspaces", undefined, stranger)).status).toBe(403);
  });
});

describe("a user's sessions", () => {
  test("a new chat needs a team bot, and runs in that bot's folder", async () => {
    expect((await turn(mai, { cwd: "/" })).status).toBe(403);
    const t = await turn(mai, { workspace: BOT_WS, bot: "alpha", cwd: "/", args: "--dangerously-skip-permissions", permissionMode: "bypassPermissions" });
    expect(t.status).toBe(200);
    maiSession = t.sessionId;
    expect(maiSession).toMatch(/^[0-9a-f-]{36}$/);
    benSession = (await turn(ben, { workspace: BOT_WS, bot: "alpha" })).sessionId;
    expect(benSession).toMatch(/^[0-9a-f-]{36}$/);
    // the bypass flag and mode the user sent were dropped: the bot ran in its own folder, asking (manual)
    expect(t.body).toContain("|| MODE manual ||");
    const proof = await s.call("GET", "/api/proof?limit=5");
    const row = proof.body.find((p: { session: string }) => p.session === maiSession);
    expect(row.cwd).toEndWith("/bots/alpha");
  });
  test("a user's turn runs in the users' permission mode, whatever they ask", async () => {
    // the server's default is bypass and nothing is set for users: they follow it (and People warns)
    await s.call("PUT", "/api/config", { defaultPermission: "bypassPermissions" });
    expect((await s.call("GET", "/api/users/settings")).body).toMatchObject({ userPermission: "bypassPermissions", set: false, bypass: true });
    expect((await turn(mai, { workspace: BOT_WS, bot: "alpha" })).body).toContain("|| MODE bypass ||");
    // the admin sets Ask for users: a user asking for bypass still asks
    await s.call("PUT", "/api/users/settings", { userPermission: "default" });
    expect((await turn(mai, { workspace: BOT_WS, bot: "alpha", permissionMode: "bypassPermissions" })).body).toContain("|| MODE manual ||");
    // Settings' Save (which knows nothing of it) keeps it
    await s.call("PUT", "/api/config", { defaultPermission: "bypassPermissions" });
    expect((await s.call("GET", "/api/users/settings")).body).toMatchObject({ userPermission: "default", set: true, bypass: false });
    // the admin's own turns keep the server default
    expect((await turn({}, { cwd: join(s.dir, "bots", "alpha") })).body).toContain("|| MODE bypass ||");
  });
  test("each sees only their own in the list; the admin sees both, with the owner", async () => {
    const m = await s.call("GET", "/api/sessions", undefined, mai);
    const mine = m.body.map((x: { sessionId: string }) => x.sessionId);
    expect(mine).toContain(maiSession);
    expect(mine).not.toContain(benSession);
    expect(m.body.every((x: { owner?: string }) => x.owner === "mai")).toBe(true);
    // the limit counts their own rows
    expect((await s.call("GET", "/api/sessions?limit=1", undefined, mai)).body).toHaveLength(1);
    const b = await s.call("GET", "/api/sessions", undefined, ben);
    expect(b.body.map((x: { sessionId: string }) => x.sessionId)).toEqual([benSession]);
    const all = await s.call("GET", "/api/sessions");
    const owners = Object.fromEntries(all.body.map((x: { sessionId: string; owner?: string }) => [x.sessionId, x.owner]));
    expect(owners[maiSession]).toBe("mai");
    expect(owners[benSession]).toBe("ben");
  });
  test("reads and continues their own", async () => {
    expect((await s.call("GET", `/api/sessions/${maiSession}`, undefined, mai)).status).toBe(200);
    expect((await turn(mai, { sessionId: maiSession, prompt: "again" })).status).toBe(200);
  });
  test("every route with another person's session id is 403", async () => {
    const id = benSession;
    const calls: [string, string, unknown?][] = [
      ["GET", `/api/sessions/${id}`],
      ["GET", `/api/sessions/${id}/meta`],
      ["GET", `/api/sessions/${id}/writer`],
      ["GET", `/api/sessions/${id}/status`],
      ["POST", `/api/sessions/${id}/rename`, { title: "mine now" }],
      ["POST", `/api/sessions/${id}/send`, { text: "hi" }],
      ["POST", `/api/sessions/${id}/fork`, {}],
      ["POST", `/api/sessions/${id}/fork-herdr`, {}],
      ["POST", `/api/sessions/${id}/summon`, {}],
      ["POST", `/api/sessions/${id}/release`, {}],
      ["POST", `/api/sessions/${id}/file`, {}],
      ["POST", `/api/sessions/${id}/keep`, { sleep: "long" }],
      ["POST", "/api/turn", { prompt: "x", sessionId: id }],
      ["POST", "/api/turn/stop", { sessionId: id }],
      ["GET", `/api/approvals?session=${id}`],
      ["GET", `/api/term?session=${id}`],
    ];
    for (const [m, p, b] of calls) {
      const r = await s.call(m, p, b, mai);
      expect([m, p, r.status]).toEqual([m, p, 403]);
    }
    // an old session nobody owns is the admins' only
    expect((await s.call("GET", "/api/sessions/11111111-2222-3333-4444-555555555555", undefined, mai)).status).toBe(403);
  });
  test("the session lists of live state carry only their own", async () => {
    for (const p of ["/api/working", "/api/session-states", "/api/approvals"]) {
      const r = await s.call("GET", p, undefined, mai);
      expect(r.status).toBe(200);
      expect(JSON.stringify(r.body)).not.toContain(benSession);
    }
  });
});

describe("one bot, many people, one memory", () => {
  test("the bot is told who speaks, and remembers what another person told it", async () => {
    const a = await turn(mai, { workspace: BOT_WS, bot: "alpha", prompt: "my cat is called Ginger" });
    expect(a.body).toContain("You are talking with MAI (user)");
    const b = await turn(ben, { workspace: BOT_WS, bot: "alpha", prompt: "what is the cat called?" });
    expect(b.body).toContain("You are talking with BEN (user)");
    expect(b.body).toContain('MAI (mai): asked \\"my cat is called Ginger\\"'); // the NDJSON stream escapes the quotes
    // ben still cannot open mai's chat
    expect((await s.call("GET", `/api/sessions/${a.sessionId}`, undefined, ben)).status).toBe(403);
  });
  test("the admin reads and clears it; a user cannot", async () => {
    const q = `/api/bot-memory?ws=${BOT_WS}&bot=alpha`;
    expect((await s.call("GET", q, undefined, mai)).status).toBe(403);
    const m = await s.call("GET", q);
    expect(m.body.some((l: { login: string; asked: string }) => l.login === "mai" && l.asked.includes("Ginger"))).toBe(true);
    expect((await s.call("DELETE", q, undefined, ben)).status).toBe(403);
    expect((await s.call("DELETE", q)).status).toBe(200);
    expect((await s.call("GET", q)).body).toEqual([]);
  });
});

describe("what a user may not do", () => {
  const denied: [string, string, unknown?][] = [
    ["GET", "/api/config"],
    ["PUT", "/api/config", {}],
    ["GET", "/api/prefs"],
    ["PUT", "/api/prefs", {}],
    ["GET", "/api/plugins"],
    ["GET", "/api/pair"],
    ["POST", "/api/pair", {}],
    ["GET", "/api/users"],
    ["POST", "/api/users/invite", { login: "x" }],
    ["GET", "/api/audit"],
    ["GET", "/api/debug"],
    ["GET", "/api/debug/routes"],
    ["GET", "/api/data/export"],
    ["POST", "/api/data/import", {}],
    ["GET", "/api/file?path=/etc/hosts.png"],
    ["GET", "/api/term?cwd=/tmp"],
    ["GET", "/api/agents"],
    ["GET", "/api/repos"],
    ["POST", "/api/workspaces/new", { name: "x" }],
    ["POST", "/api/workspaces/import", { path: "/tmp/x" }],
    ["DELETE", `/api/workspaces/${BOT_WS}`],
    ["POST", `/api/workspaces/${BOT_WS}/wake`],
    ["POST", `/api/workspaces/${BOT_WS}/bots/alpha/wake`],
    ["PUT", `/api/workspaces/${BOT_WS}/bots/alpha`, {}],
    ["POST", "/api/approvals/ask", {}],
    ["POST", "/api/reset", {}],
    ["GET", "/openapi/json"],
    ["POST", "/api/orchestra/send", { ws: BOT_WS, bot: "alpha", text: "x" }],
    ["GET", "/api/rooms"],
    ["GET", "/api/proof"],
    ["GET", "/api/bot-memory?ws=demo-team&bot=alpha"],
  ];
  test("each admin route is 403 for a cookie user and a token user", async () => {
    for (const who of [mai, ben])
      for (const [m, p, b] of denied) {
        const r = await s.call(m, p, b, who);
        expect([m, p, r.status]).toEqual([m, p, 403]);
      }
  });
  test("the terminal websocket does not open for a user", async () => {
    const res = await fetch(`${s.base}/api/term?cwd=/tmp`, { headers: { ...ben, connection: "Upgrade", upgrade: "websocket", "sec-websocket-version": "13", "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==" } });
    expect(res.status).toBe(403);
    const ws = new WebSocket(`ws://127.0.0.1:${s.port}/api/term?cwd=/tmp`, { headers: ben } as never);
    const how = await new Promise<string>((done) => {
      ws.onopen = () => done("open");
      ws.onerror = () => done("refused");
      ws.onclose = () => done("refused");
    });
    expect(how).toBe("refused");
  });
  test("a team as a user sees it: no keys, no soul", async () => {
    await s.call("PUT", `/api/workspaces/${BOT_WS}/bots/beta`, { soul: "secret soul", token: "beta-key-name" });
    const r = await s.call("GET", `/api/workspaces/${BOT_WS}`, undefined, mai);
    expect(r.status).toBe(200);
    expect(r.body.bots.map((b: { id: string }) => b.id)).toEqual(["alpha", "beta"]);
    expect(JSON.stringify(r.body)).not.toContain("secret soul");
    expect(JSON.stringify(r.body)).not.toContain("beta-key-name");
    // the admin still sees them
    expect(JSON.stringify((await s.call("GET", `/api/workspaces/${BOT_WS}`)).body)).toContain("secret soul");
  });
  test("a revoked token stops at once", async () => {
    const c = await s.call("POST", "/api/me/tokens", { name: "temp" }, mai);
    const h = { authorization: `Bearer ${c.body.token}` };
    expect((await s.call("GET", "/api/me", undefined, h)).status).toBe(200);
    await s.call("DELETE", `/api/me/tokens/${c.body.meta.id}`, undefined, mai);
    expect((await s.call("GET", "/api/me", undefined, h)).status).toBe(401);
  });
});

describe("MCP as the token's person", () => {
  const rpc = async (who: Record<string, string>, method: string, params: unknown = {}) => {
    const r = await s.call("POST", "/mcp", { jsonrpc: "2.0", id: 1, method, params }, { ...who, accept: "application/json, text/event-stream" });
    return r;
  };
  const tool = async (who: Record<string, string>, name: string, args: unknown = {}) => {
    const r = await rpc(who, "tools/call", { name, arguments: args });
    return { status: r.status, isError: Boolean(r.body?.result?.isError), text: String(r.body?.result?.content?.[0]?.text ?? JSON.stringify(r.body)) };
  };
  test("needs a token", async () => {
    expect((await rpc({}, "tools/list")).status).toBe(401);
    expect((await rpc(REMOTE, "tools/list")).status).toBe(401);
  });
  test("a user's tools: no admin tools, only their own chats", async () => {
    const list = await rpc(ben, "tools/list");
    const names = list.body.result.tools.map((t: { name: string }) => t.name);
    expect(names).toContain("send_message");
    expect(names).not.toContain("api_get");
    expect((await tool(ben, "whoami")).text).toContain('"login": "ben"');
    const chats = await tool(ben, "list_chats");
    expect(chats.text).toContain(benSession);
    expect(chats.text).not.toContain(maiSession);
    const other = await tool(ben, "read_chat", { session_id: maiSession });
    expect(other.isError).toBe(true);
    expect(other.text).toContain("403");
    expect((await tool(ben, "list_bots")).text).toContain('"bot": "alpha"');
  });
  test("send_message talks to a team bot as that person, and the chat is theirs", async () => {
    const r = await tool(ben, "send_message", { text: "hi from mcp", workspace: BOT_WS, bot: "alpha" });
    expect([r.isError, r.text.slice(0, 300)]).toEqual([false, r.text.slice(0, 300)]);
    const out = JSON.parse(r.text);
    expect(out.answer).toContain("heard: hi from mcp");
    expect(out.answer).toContain("You are talking with BEN (user)");
    expect((await s.call("GET", `/api/sessions/${out.session_id}`, undefined, mai)).status).toBe(403);
    expect((await s.call("GET", `/api/sessions/${out.session_id}`, undefined, ben)).status).toBe(200);
    // a user cannot reach an admin route through MCP either (no such tool; and the API refuses)
    expect((await tool(ben, "api_get", { path: "/api/config" })).isError).toBe(true);
  });
  test("an admin token gets the admin tools", async () => {
    const tok = (await Bun.file(join(s.dir, "config", "pair-token")).text()).trim();
    const admin = { authorization: `Bearer ${tok}` };
    const names = (await rpc(admin, "tools/list")).body.result.tools.map((t: { name: string }) => t.name);
    expect(names).toContain("api_get");
    expect((await tool(admin, "api_get", { path: "/api/users" })).text).toContain('"login": "mai"');
  });
});

describe("purrbot users (CLI)", () => {
  const cli = async (args: string[], env: Record<string, string> = {}) => {
    const p = Bun.spawn(["bun", join(import.meta.dir, "../../../bin/purrbot.ts"), ...args], { env: { PATH: process.env.PATH ?? "", HOME: join(s.dir, "home"), PURRBOT_DATA_DIR: join(s.dir, "cli-config"), PURRBOT_URL: s.base, NO_COLOR: "1", ...env }, stdout: "pipe", stderr: "pipe" });
    const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
    return { code: await p.exited, out, err };
  };
  test("an admin invites, lists, sets the role and the users' permission", async () => {
    const inv = await cli(["users", "invite", "cliuser", "--json"]);
    expect(inv.code).toBe(0);
    expect(JSON.parse(inv.out).link).toContain("/?invite=pbi_");
    const ls = await cli(["users", "--json"]);
    expect(JSON.parse(ls.out).users.map((u: { login: string }) => u.login)).toContain("cliuser");
    expect((await cli(["users", "role", "cliuser", "admin"])).out).toContain("cliuser: admin");
    expect((await cli(["users", "permission", "acceptEdits"])).out).toContain("acceptEdits");
    expect((await cli(["users", "permission", "follow"])).code).toBe(0);
  });
  test("a user's token cannot", async () => {
    const r = await cli(["users"], { PURRBOT_TOKEN: ben.authorization.slice(7) });
    expect(r.code).toBe(1);
    expect(r.err).toContain("admins only");
  });
});

describe("admins are unchanged", () => {
  test("this computer reads every route it read before", async () => {
    for (const p of ["/api/config", "/api/prefs", "/api/sessions", "/api/audit", "/api/users", "/api/workspaces"]) expect((await s.call("GET", p)).status).toBe(200);
  });
  test("the pair token is admin from a phone", async () => {
    const tok = (await Bun.file(join(s.dir, "config", "pair-token")).text()).trim();
    expect((await s.call("GET", "/api/config", undefined, { ...REMOTE, authorization: `Bearer ${tok}` })).status).toBe(200);
  });
  test("a person with role admin gets everything", async () => {
    const inv = await s.call("POST", "/api/users/invite", { login: "boss", role: "admin" });
    const token = new URL(inv.body.link).searchParams.get("invite")!;
    const acc = await s.call("POST", "/api/auth/invite", { token, password: "the boss password" }, REMOTE);
    const c = { ...REMOTE, cookie: cookieOf(acc.headers) };
    expect((await s.call("GET", "/api/config", undefined, c)).status).toBe(200);
    expect((await s.call("GET", `/api/sessions/${benSession}`, undefined, c)).status).toBe(200);
  });
});
