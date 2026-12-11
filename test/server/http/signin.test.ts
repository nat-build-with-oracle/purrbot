// Sign-in modes and the identities sign-in plugins bring, in-process with a data folder of its own.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "purr-signin-"));
process.env.PURRBOT_DATA_DIR = dir;
const { open, setSignin, signinAdmins, signinMode, wayOf } = await import("../../../server/http/signin");
const { identityUser, readUsers, updateUsers, MAX_PENDING } = await import("../../../server/http/users");
type Who = import("../../../server/http/users").Who;
const { writeConfig } = await import("../../../server/workspaces/config");

const local: Who = { id: "local", login: "local", name: "This computer", role: "admin", how: "local" };
const asSession = (session: Who["session"]): Who => ({ id: "u_1", login: "nat@example.com", name: "Nat", role: "admin", how: "session", session, user: {} as never });

beforeEach(() => {
  process.env.PURRBOT_DATA_DIR = dir;
  delete process.env.PURRBOT_SIGNIN;
  updateUsers((u) => void u.splice(0));
  setSignin({ mode: "everything", admins: [] }, local);
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("sign-in modes", () => {
  test("everything by default; config, then PURRBOT_SIGNIN, win; a wrong env value is ignored", () => {
    expect(signinMode()).toBe("everything");
    setSignin({ mode: "nopassword" }, local);
    expect(signinMode()).toBe("nopassword");
    process.env.PURRBOT_SIGNIN = "owner";
    expect(signinMode()).toBe("owner");
    process.env.PURRBOT_SIGNIN = "nopass";
    expect(signinMode()).toBe("nopassword");
  });

  test("which ways each mode leaves open", () => {
    expect(["password", "invite", "passkey", "signin", "tailnet", "token"].filter((w) => open(w as never, "everything"))).toHaveLength(6);
    expect(["password", "invite", "passkey", "signin", "tailnet", "token"].filter((w) => open(w as never, "nopassword"))).toEqual(["passkey", "signin", "tailnet", "token"]);
    expect(["password", "invite", "passkey", "signin", "tailnet", "token"].filter((w) => open(w as never, "owner"))).toEqual([]);
  });

  test("the way a request came in: the owner's doors are no way, they never close", () => {
    expect(wayOf(local)).toBeNull();
    expect(wayOf({ ...local, id: "pair", how: "pair" })).toBeNull();
    expect(wayOf({ ...local, id: "owner@example.com", how: "tailnet" })).toBeNull();
    expect(wayOf({ ...local, how: "tailnet", user: {} as never })).toBe("tailnet");
    expect(wayOf({ ...local, how: "token", user: {} as never })).toBe("token");
    expect(wayOf(asSession("signin"))).toBe("signin");
  });

  test("a switch that would lock the caller out is refused; this computer can always switch", () => {
    expect(() => setSignin({ mode: "nopassword" }, asSession("password"))).toThrow(/locked out/);
    expect(() => setSignin({ mode: "owner" }, asSession("signin"))).toThrow(/locked out/);
    expect(setSignin({ mode: "nopassword" }, asSession("signin")).mode).toBe("nopassword");
    expect(setSignin({ mode: "owner" }, local).mode).toBe("owner");
    expect(setSignin({ mode: "everything" }, local).mode).toBe("everything");
  });

  test("PURRBOT_SIGNIN fixes the mode: Settings cannot change it, the admin list still can", () => {
    process.env.PURRBOT_SIGNIN = "nopassword";
    expect(() => setSignin({ mode: "everything" }, local)).toThrow(/PURRBOT_SIGNIN=nopassword/);
    expect(setSignin({ admins: ["Nat@Example.com"] }, local).admins).toEqual(["nat@example.com"]);
  });

  test("the admin list holds e-mails only; Settings' own Save keeps the sign-in setting", () => {
    expect(() => setSignin({ admins: ["not an email"] }, local)).toThrow(/not an e-mail/);
    setSignin({ mode: "nopassword", admins: ["a@example.com", "A@example.com"] }, local);
    expect(signinAdmins()).toEqual(["a@example.com"]);
    writeConfig({ defaultArgs: "--effort high" });
    expect(signinMode()).toBe("nopassword");
    expect(signinAdmins()).toEqual(["a@example.com"]);
  });
});

describe("identities from a sign-in plugin", () => {
  const google = (email: string, subject = `sub-${email}`) => ({ provider: "google", subject, email, name: email.split("@")[0] });

  test("an e-mail on the admin list: a new admin, approved, linked", () => {
    const r = identityUser(google("Nat@Example.com"), ["nat@example.com"]);
    expect("user" in r && r.user).toMatchObject({ login: "nat@example.com", role: "admin", status: "approved", via: "signin", links: [{ provider: "google", subject: "sub-Nat@Example.com" }] });
  });

  test("anyone else waits for approval; the same account comes back as the same user", () => {
    const a = identityUser(google("mai@example.com"), []);
    expect("user" in a && a.user).toMatchObject({ role: "user", status: "pending" });
    const b = identityUser(google("mai@example.com"), []);
    expect("user" in b && b.user.id).toBe("user" in a ? a.user.id : "");
    expect(readUsers()).toHaveLength(1);
  });

  test("the admin list approves someone still waiting; a blocked person stays blocked", () => {
    identityUser(google("mai@example.com"), []);
    const r = identityUser(google("mai@example.com"), ["mai@example.com"]);
    expect("user" in r && r.user).toMatchObject({ role: "admin", status: "approved" });
    updateUsers((u) => void (u[0].status = "blocked"));
    const again = identityUser(google("mai@example.com"), ["mai@example.com"]);
    expect("user" in again && again.user.status).toBe("blocked");
  });

  test("an existing user whose login is that e-mail is linked, once; another account with the same e-mail is refused", () => {
    updateUsers((u) => void u.push({ id: "u_ben", login: "ben@example.com", name: "Ben", role: "user", status: "approved", via: "invite", createdAt: 1, tokens: [], passkeys: [] }));
    const r = identityUser(google("ben@example.com", "sub-ben"), []);
    expect("user" in r && r.user).toMatchObject({ id: "u_ben", status: "approved", links: [{ provider: "google", subject: "sub-ben" }] });
    const other = identityUser(google("ben@example.com", "sub-someone-else"), ["ben@example.com"]);
    expect(other).toEqual({ status: 403, error: "ben@example.com is linked to another google account on this purrbot: ask the admin" });
  });

  test("at most MAX_PENDING wait at once; the admin list still gets in", () => {
    for (let i = 0; i < MAX_PENDING; i++) identityUser(google(`p${i}@example.com`), []);
    expect(identityUser(google("late@example.com"), [])).toEqual({ status: 429, error: "too many people wait for approval: ask the admin" });
    expect("user" in identityUser(google("boss@example.com"), ["boss@example.com"])).toBe(true);
  });
});
