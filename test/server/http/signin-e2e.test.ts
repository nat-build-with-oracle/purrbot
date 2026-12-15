// A sign-in plugin and the sign-in modes end to end, on a whole test server (test-server.ts: own port and data) with a
// stand-in provider: the browser goes out with a state, comes back with it, and purrbot alone decides who that is.
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cookieOf, REMOTE, startServer } from "./test-server";
// 20 s a test, set here at the top: see test-server.ts for why a file that starts a test server needs it
setDefaultTimeout(20_000);

const SDK = join(import.meta.dir, "..", "..", "..", "plugins", "sdk.ts");
const lib = mkdtempSync(join(tmpdir(), "purr-signin-lib-"));
// the real tailnet sign-in, as purrbot ships it (on until turned off), beside the stand-in provider below
cpSync(join(SDK, "..", "signin-tailnet"), join(lib, "signin-tailnet"), { recursive: true });
cpSync(SDK, join(lib, "sdk.ts"));
mkdirSync(join(lib, "fake-signin"));
writeFileSync(join(lib, "fake-signin", "plugin.json"), JSON.stringify({ id: "fake-signin", name: "Fake ID", entry: "index.ts", provides: ["signin"], signin: { label: "Sign in with Fake ID", provider: "fakeid" } }));
// the stand-in provider: the code IS the person ("mai" -> mai@example.com); "unverified" has no verified e-mail
writeFileSync(
  join(lib, "fake-signin", "index.ts"),
  `import { definePlugin } from ${JSON.stringify(SDK)};
definePlugin({
  start(ctx) { ctx.status({ state: "on" }); },
  calls: {
    "signin/start": (p) => ({ redirect: "https://id.example/auth?" + new URLSearchParams({ state: String(p.state), back: String(p.redirectUri) }) }),
    "signin/finish": (p) => ({ subject: "sub-" + p.code, email: p.code + "@example.com", emailVerified: p.code !== "unverified", name: String(p.code) }),
  },
});
`,
);

let s: Awaited<ReturnType<typeof startServer>>;
// the way out: the state in the provider's address and in this browser's cookie
async function goOut() {
  const r = await s.call("GET", "/api/auth/signin/fake-signin", undefined, REMOTE);
  expect(r.status).toBe(302);
  const to = new URL(r.headers.get("location")!);
  return { state: to.searchParams.get("state")!, back: to.searchParams.get("back")!, cookie: cookieOf(r.headers) };
}
const comeBack = (code: string, state: string, cookie?: string) =>
  s.call("GET", `/api/auth/signin/fake-signin/callback?code=${code}&state=${state}`, undefined, { ...REMOTE, ...(cookie ? { cookie } : {}) });
const sessionOf = (h: Headers) => (h.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).find((c) => c.startsWith("purrbot_user=") && c.length > 20) ?? "";

beforeAll(async () => {
  s = await startServer({ PURRBOT_PLUGIN_DIRS: lib });
  expect((await s.call("PUT", "/api/plugin-library/fake-signin", { on: true })).status).toBe(200);
  for (let i = 0; i < 50 && !(await s.call("GET", "/api/users/signin")).body.plugins[0]?.ready; i++) await Bun.sleep(100);
}, 30_000);
afterAll(async () => {
  await s?.stop();
});

describe("a sign-in plugin", () => {
  test("its button is on the sign-in page, next to the password form", async () => {
    const r = await s.call("GET", "/", undefined, REMOTE);
    expect(r.status).toBe(401);
    expect(r.text).toContain('href="/api/auth/signin/fake-signin"');
    expect(r.text).toContain("Sign in with Fake ID");
    expect(r.text).toContain("autocomplete=current-password");
  });

  test("Settings shows the way back to register at the provider", async () => {
    const r = await s.call("GET", "/api/users/signin");
    expect(r.body).toMatchObject({
      mode: "everything",
      from: "default",
      admins: [],
      plugins: [
        { id: "fake-signin", kind: "redirect", on: true, ready: true },
        { id: "signin-tailnet", kind: "proxy", on: true, ready: true, waysBack: [] },
      ],
    });
    expect(r.body.plugins[0].waysBack).toEqual([
      `http://127.0.0.1:${s.port}/api/auth/signin/fake-signin/callback`,
      "https://purrbot.test.example/api/auth/signin/fake-signin/callback",
      `http://localhost:${s.port}/api/auth/signin/fake-signin/callback`,
    ]);
  });

  test("the way out carries a state; the way back to the https address", async () => {
    const out = await goOut();
    expect(out.state.length).toBeGreaterThan(20);
    expect(out.cookie).toBe(`purrbot_signin=${out.state}`);
    expect(out.back).toBe("https://purrbot.test.example/api/auth/signin/fake-signin/callback");
  });

  test("the way back is the address the browser came by: its tunnel name, or this computer", async () => {
    const via = async (headers: Record<string, string>) => {
      const r = await s.call("GET", "/api/auth/signin/fake-signin", undefined, headers);
      return r.status === 302 ? new URL(r.headers.get("location")!).searchParams.get("back") : r.status;
    };
    expect(await via({ ...REMOTE, "x-forwarded-host": "purr.example.org" })).toBe("https://purr.example.org/api/auth/signin/fake-signin/callback");
    expect(await via({})).toBe(`http://127.0.0.1:${s.port}/api/auth/signin/fake-signin/callback`);
    // a bare address or this computer's name from outside is no way back: PURRBOT_PAIR_BASE is
    expect(await via({ ...REMOTE, "x-forwarded-host": "100.64.0.1" })).toBe("https://purrbot.test.example/api/auth/signin/fake-signin/callback");
    expect(await via({ ...REMOTE, "x-forwarded-host": "localhost:4747" })).toBe("https://purrbot.test.example/api/auth/signin/fake-signin/callback");
  });

  test("through Cloudflare and a gateway that rewrites Host, the way back is the name the visitor typed (X-Original-Host)", async () => {
    const via = async (headers: Record<string, string>) => {
      const r = await s.call("GET", "/api/auth/signin/fake-signin", undefined, headers);
      return r.status === 302 ? new URL(r.headers.get("location")!).searchParams.get("back") : r.status;
    };
    const behind = { ...REMOTE, "x-forwarded-host": "purr.tailnet.example", "x-original-host": "chat.example.com" };
    expect(await via({ ...behind, "cf-ray": "test-BKK" })).toBe("https://chat.example.com/api/auth/signin/fake-signin/callback");
    // without Cloudflare's headers X-Original-Host is not read
    expect(await via(behind)).toBe("https://purr.tailnet.example/api/auth/signin/fake-signin/callback");
  });

  test("the provider's refusal is shown in purrbot's words, never text from the address", async () => {
    const out = await goOut();
    const r = await s.call("GET", `/api/auth/signin/fake-signin/callback?state=${out.state}&error=${encodeURIComponent("Call 555 to unlock <b>now</b>")}`, undefined, { ...REMOTE, cookie: out.cookie });
    expect(r.status).toBe(401);
    expect(r.text).toContain("The sign-in stopped.");
    expect(r.text).not.toContain("555");
    const out2 = await goOut();
    const r2 = await s.call("GET", `/api/auth/signin/fake-signin/callback?state=${out2.state}&error=access_denied`, undefined, { ...REMOTE, cookie: out2.cookie });
    expect(r2.text).toContain("You stopped the sign-in.");
    // the state went with it
    expect((await comeBack("mai", out2.state, out2.cookie)).status).toBe(400);
  });

  test("coming back without this browser's cookie, or a second time, is refused", async () => {
    const out = await goOut();
    expect((await comeBack("mai", out.state)).status).toBe(400);
    // the state was used up by that try, even though it failed
    expect((await comeBack("mai", out.state, out.cookie)).status).toBe(400);
  });

  test("someone new waits for approval; no verified e-mail, no sign-in", async () => {
    const out = await goOut();
    const r = await comeBack("mai", out.state, out.cookie);
    expect(r.status).toBe(403);
    expect(r.text).toContain("Waiting for approval");
    expect(sessionOf(r.headers)).toBe("");
    const out2 = await goOut();
    expect((await comeBack("unverified", out2.state, out2.cookie)).status).toBe(502);
  });

  test("an e-mail on the admin list signs in as an admin", async () => {
    expect((await s.call("PUT", "/api/users/signin", { admins: ["nat@example.com"] })).status).toBe(200);
    const out = await goOut();
    const r = await comeBack("nat", out.state, out.cookie);
    expect(r.status).toBe(302);
    const cookie = sessionOf(r.headers);
    expect(cookie).toStartWith("purrbot_user=");
    const me = await s.call("GET", "/api/me", undefined, { ...REMOTE, cookie });
    expect(me.body).toMatchObject({ login: "nat@example.com", role: "admin", how: "session" });
    const people = await s.call("GET", "/api/users");
    expect(people.body.find((u: { login: string }) => u.login === "nat@example.com")).toMatchObject({ via: "signin", links: [{ provider: "fakeid", email: "nat@example.com" }] });
    // every way back is in the audit log: who, from where, how it ended
    const lines = readFileSync(join(s.dir, "config", "audit.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((l) => l.action === "sign in with fake-signin");
    expect(lines.at(-1)).toMatchObject({ who: "nat@example.com", from: "100.64.0.9", result: "signed in as admin", status: 302 });
    expect(lines.some((l) => l.result === "waiting for approval" && l.who === "mai@example.com")).toBe(true);
  });

  test("one address may have 20 sign-ins open at once; others are not pushed out", async () => {
    const from = { "x-forwarded-for": "100.64.0.77" };
    for (let i = 0; i < 20; i++) expect((await s.call("GET", "/api/auth/signin/fake-signin", undefined, from)).status).toBe(302);
    expect((await s.call("GET", "/api/auth/signin/fake-signin", undefined, from)).status).toBe(429);
    const out = await goOut();
    expect(out.state.length).toBeGreaterThan(20);
  });
});

describe("sign-in modes", () => {
  let nat = "";
  beforeAll(async () => {
    const out = await goOut();
    nat = sessionOf((await comeBack("nat", out.state, out.cookie)).headers);
    // a person with a password, for the modes that close it
    const inv = await s.call("POST", "/api/users/invite", { login: "ben" });
    const token = new URL(inv.body.link).searchParams.get("invite")!;
    expect((await s.call("POST", "/api/auth/invite", { token, password: "correct horse battery" }, REMOTE)).status).toBe(200);
  });

  test("no password: the form and the password sign-in go; Google and the owner stay", async () => {
    expect((await s.call("PUT", "/api/users/signin", { mode: "nopassword" })).body.mode).toBe("nopassword");
    const page = await s.call("GET", "/", undefined, REMOTE);
    expect(page.text).not.toContain("autocomplete=current-password");
    expect(page.text).toContain("Sign in with Fake ID");
    const pw = await s.call("POST", "/api/auth/login", { login: "ben", password: "correct horse battery" }, REMOTE);
    expect(pw.status).toBe(403);
    expect(pw.body.error).toContain("name and password: off on this purrbot (sign-in: no password)");
    expect((await s.call("POST", "/api/users/invite", { login: "zoe" })).status).toBe(409);
    expect((await s.call("GET", "/api/me", undefined, { ...REMOTE, cookie: nat })).status).toBe(200);
    expect((await s.call("GET", "/api/me")).status).toBe(200);
  });

  test("a switch that would lock its caller out is refused", async () => {
    const r = await s.call("PUT", "/api/users/signin", { mode: "owner" }, { ...REMOTE, cookie: nat });
    expect(r.status).toBe(409);
    expect(r.body.error).toContain("locked out");
  });

  test("owner only: no form, no plugin, no people's cookies; this computer and the pair token still get in", async () => {
    expect((await s.call("PUT", "/api/users/signin", { mode: "owner" })).body.mode).toBe("owner");
    const page = await s.call("GET", "/", undefined, REMOTE);
    expect(page.text).toContain("for its owner only");
    expect(page.text).not.toContain("Sign in with Fake ID");
    expect((await s.call("GET", "/api/auth/signin/fake-signin", undefined, REMOTE)).status).toBe(403);
    expect((await s.call("GET", "/api/me", undefined, { ...REMOTE, cookie: nat })).status).toBe(401);
    expect((await s.call("GET", "/api/me", undefined, { ...REMOTE, "tailscale-user-login": "stranger@example.com" })).status).toBe(403);
    expect((await s.call("GET", "/api/me", undefined, { ...REMOTE, "tailscale-user-login": "owner@example.com" })).body.role).toBe("admin");
    expect((await s.call("GET", "/api/me")).body.how).toBe("local");
    // and back, from this computer
    expect((await s.call("PUT", "/api/users/signin", { mode: "everything" })).body.mode).toBe("everything");
    expect((await s.call("GET", "/api/me", undefined, { ...REMOTE, cookie: nat })).status).toBe(200);
  });
});
