// People and roles (Nat 2026-12-11: "make login have roles / admin see all and config / normal user can talk").
//
// Who a request is (identify(), called once per request by the shell, server/http/http.ts):
//   - a personal API token (Authorization: Bearer pbt_...) or a sign-in cookie (purrbot_user): that user, with that
//     user's role, from this computer too (a user's CLI or MCP on this machine stays a user)
//   - the pair token (cookie purrbot_pair or Bearer): admin, as before roles existed
//   - this computer itself (loopback, no proxy headers): admin ("local")
//   - a tailnet login through `tailscale serve` (never through a Cloudflare tunnel): the machine's owner and
//     PURRBOT_TAILNET_USERS are admin, as before; any other login is looked up here: approved = that user, blocked =
//     refused, unknown = recorded as pending, and sees only the waiting page until an admin approves it
//   - nobody: the sign-in page (name + password, a passkey, a sign-in plugin such as Google, or "pair this device")
//   - which of these ways are open at all is the sign-in mode (signin.ts: owner, nopassword, everything)
//
// A sign-in plugin (Google) proves who someone is: a provider and that provider's id for them (identityUser below).
// The person's purrbot user is found by that link, else by their verified e-mail as login; the plugin never picks a role.
//
// Everything lives in the data folder: users.json (0600) holds people, their password hash (argon2id), hashed API
// tokens, invite links and passkeys; user-sessions.json (0600) the sign-in cookies (hashed). No secret is stored plain.
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { dataDir } from "../core/datadir";

export type Role = "admin" | "user";
export type Status = "pending" | "approved" | "blocked";
export type ApiToken = { id: string; name: string; hash: string; createdAt: number; lastUsed?: number };
export type Passkey = { id: string; publicKey: string; counter: number; name: string; createdAt: number; transports?: string[]; lastUsed?: number };
export type User = {
  id: string;
  login: string; // the sign-in name (an invite) or the tailnet login (an e-mail); lower case, unique
  name: string;
  role: Role;
  status: Status;
  via: "invite" | "tailnet" | "signin";
  invitedBy?: string;
  createdAt: number;
  password?: string; // Bun.password argon2id hash
  invite?: { hash: string; expires: number };
  tokens: ApiToken[];
  passkeys: Passkey[];
  links?: Link[]; // the outside accounts that sign in as this user (a sign-in plugin: Google)
};
// a provider's account linked to a user: Google's "sub" is the subject (stable; an e-mail can change hands)
export type Link = { provider: string; subject: string; email?: string; at: number };
export type SessionHow = "password" | "passkey" | "invite" | "signin";
export type Who = {
  id: string; // a user's id, or "local" / "pair" / the tailnet login for the built-in admins
  login: string;
  name: string;
  role: Role;
  how: "local" | "pair" | "tailnet" | "session" | "token";
  session?: SessionHow; // how a sign-in cookie was made (how = session): the sign-in mode may close that way
  user?: User; // a person in users.json
};
// what a user record looks like outside the server (no hashes)
export type PublicUser = Omit<User, "password" | "invite" | "tokens" | "passkeys" | "links"> & {
  hasPassword: boolean;
  inviteOpen: boolean;
  tokens: Omit<ApiToken, "hash">[];
  passkeys: Pick<Passkey, "id" | "name" | "createdAt" | "lastUsed">[];
  links: { provider: string; email?: string; at: number }[];
};

const usersFile = () => dataDir("users.json");
const sessionsFile = () => dataDir("user-sessions.json");
export const SESSION_DAYS = 30;
export const INVITE_DAYS = 7;
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
export const sameHash = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const rid = (n = 9) => randomBytes(n).toString("base64url");

function readJson<T>(path: string, empty: T, cache: { path?: string; mtime?: number; v?: T }): T {
  let mtime = -1;
  try {
    mtime = statSync(path).mtimeMs;
  } catch {
    return empty;
  }
  if (cache.path === path && cache.mtime === mtime && cache.v) return cache.v;
  let v = empty;
  try {
    v = JSON.parse(readFileSync(path, "utf8")) as T;
  } catch {}
  Object.assign(cache, { path, mtime, v });
  return v;
}
function writeJson(path: string, v: unknown, cache: { path?: string; mtime?: number; v?: unknown }) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(v, null, 2), { mode: 0o600 });
  chmodSync(tmp, 0o600);
  renameSync(tmp, path); // never half a file
  cache.path = undefined;
}

const uc: { path?: string; mtime?: number; v?: { users: User[] } } = {};
export const readUsers = (): User[] => readJson(usersFile(), { users: [] as User[] }, uc).users.map((u) => ({ ...u, tokens: u.tokens ?? [], passkeys: u.passkeys ?? [], links: u.links ?? [] }));
const saveUsers = (users: User[]) => writeJson(usersFile(), { users }, uc);
// change one user (or the list) and save; the callback works on a fresh copy
export function updateUsers<T>(fn: (users: User[]) => T): T {
  const users = structuredClone(readUsers());
  const r = fn(users);
  saveUsers(users);
  return r;
}
export const userById = (id: string) => readUsers().find((u) => u.id === id);
export const userByLogin = (login: string) => readUsers().find((u) => u.login === login.trim().toLowerCase());

export function publicUser(u: User): PublicUser {
  const { password, invite, tokens, passkeys, links, ...rest } = u;
  return {
    ...rest,
    links: (links ?? []).map(({ provider, email, at }) => ({ provider, email, at })),
    hasPassword: Boolean(password),
    inviteOpen: Boolean(invite && invite.expires > Date.now()),
    tokens: tokens.map(({ hash: _h, ...t }) => t),
    passkeys: passkeys.map(({ id, name, createdAt, lastUsed }) => ({ id, name, createdAt, lastUsed })),
  };
}

export const LOGIN = /^[a-z0-9][a-z0-9._@+-]{0,79}$/;

// an invite: a new user (or an existing one's password reset) and a one-time link that sets the password
export function invite(o: { login: string; name?: string; role?: Role; by: string }): { user: User; token: string } {
  const login = o.login.trim().toLowerCase();
  if (!LOGIN.test(login)) throw new Error("a name is letters, digits and . _ @ + - (at most 80), starting with a letter or digit");
  const token = `pbi_${rid(24)}`;
  const inv = { hash: sha(token), expires: Date.now() + INVITE_DAYS * 864e5 };
  const user = updateUsers((users) => {
    let u = users.find((x) => x.login === login);
    if (u) {
      // a reset: the old password, API tokens, passkeys and every sign-in end now (review #5)
      u.invite = inv;
      delete u.password;
      u.tokens = [];
      u.passkeys = [];
      if (o.role) u.role = o.role;
      if (u.status === "pending") u.status = "approved";
    } else {
      u = { id: `u_${rid()}`, login, name: (o.name ?? login).trim().slice(0, 80) || login, role: o.role ?? "user", status: "approved", via: "invite", invitedBy: o.by, createdAt: Date.now(), invite: inv, tokens: [], passkeys: [] };
      users.push(u);
    }
    return u;
  });
  endSessions(user.id);
  return { user, token };
}
export function inviteUser(token: string): User | null {
  if (!token.startsWith("pbi_")) return null;
  const h = sha(token);
  return readUsers().find((u) => u.invite && u.invite.expires > Date.now() && sameHash(u.invite.hash, h)) ?? null;
}
export async function acceptInvite(token: string, password: string): Promise<User> {
  const u = inviteUser(token);
  if (!u) throw new Error("this invite link is not valid any more: ask for a new one");
  checkPassword(password);
  const hash = await Bun.password.hash(password, { algorithm: "argon2id" });
  return updateUsers((users) => {
    const x = users.find((y) => y.id === u.id)!;
    x.password = hash;
    delete x.invite;
    return x;
  });
}
export function checkPassword(p: string) {
  if (typeof p !== "string" || p.length < 10) throw new Error("a password needs at least 10 characters");
  if (p.length > 200) throw new Error("a password has at most 200 characters");
}
export async function setPassword(id: string, password: string) {
  checkPassword(password);
  const hash = await Bun.password.hash(password, { algorithm: "argon2id" });
  updateUsers((users) => {
    const u = users.find((x) => x.id === id);
    if (!u) throw new Error("no such user");
    u.password = hash;
  });
}

// failed sign-ins, per name + address: 5 in 15 minutes and that pair waits out the window
const fails = new Map<string, { n: number; first: number }>();
const WINDOW = 15 * 60_000;
const MAX_FAILS = 5;
export function limited(key: string) {
  const f = fails.get(key);
  if (!f) return false;
  if (Date.now() - f.first > WINDOW) return fails.delete(key), false;
  return f.n >= MAX_FAILS;
}
function failed(key: string) {
  const f = fails.get(key);
  if (!f || Date.now() - f.first > WINDOW) fails.set(key, { n: 1, first: Date.now() });
  else f.n++;
  if (fails.size > 10_000) fails.delete(fails.keys().next().value!);
}
// a hash to verify against when the name is unknown, so a wrong name takes as long as a wrong password
let dummy: string | null = null;
export type SignIn = { ok: true; user: User } | { ok: false; status: 401 | 429; error: string };
// and per name alone, whatever the address (an address can be many): 20 misses in 15 minutes
const MAX_NAME_FAILS = 20;
const nameFails = new Map<string, { n: number; first: number }>();
function nameLimited(login: string) {
  const f = nameFails.get(login);
  if (!f) return false;
  if (Date.now() - f.first > WINDOW) return nameFails.delete(login), false;
  return f.n >= MAX_NAME_FAILS;
}
function nameFailed(login: string) {
  const f = nameFails.get(login);
  if (!f || Date.now() - f.first > WINDOW) nameFails.set(login, { n: 1, first: Date.now() });
  else f.n++;
  if (nameFails.size > 10_000) nameFails.delete(nameFails.keys().next().value!);
}
export async function signIn(login: string, password: string, ip: string): Promise<SignIn> {
  const name = String(login).trim().toLowerCase().slice(0, 200);
  const key = `${name}|${ip}`;
  if (limited(key) || nameLimited(name)) return { ok: false, status: 429, error: "too many tries: wait 15 minutes" };
  const u = userByLogin(String(login));
  dummy ??= await Bun.password.hash(rid(), { algorithm: "argon2id" });
  const good = await Bun.password.verify(String(password ?? ""), u?.password ?? dummy).catch(() => false);
  if (!u || !u.password || !good || u.status !== "approved") {
    failed(key);
    nameFailed(name);
    return { ok: false, status: 401, error: "wrong name or password" };
  }
  fails.delete(key);
  nameFails.delete(name);
  return { ok: true, user: u };
}

// ── sign-in cookies ──
type Sess = { user: string; created: number; expires: number; how: SessionHow; plugin?: string };
const sc: { path?: string; mtime?: number; v?: Record<string, Sess> } = {};
const readSessions = () => readJson(sessionsFile(), {} as Record<string, Sess>, sc);
// plugin: the sign-in plugin that made it (how = signin)
export function startSession(userId: string, how: SessionHow, plugin?: string): string {
  const sid = rid(32);
  const all = Object.fromEntries(Object.entries(readSessions()).filter(([, s]) => s.expires > Date.now()));
  all[sha(sid)] = { user: userId, created: Date.now(), expires: Date.now() + SESSION_DAYS * 864e5, how, ...(plugin ? { plugin } : {}) };
  writeJson(sessionsFile(), all, sc);
  return sid;
}
// the user of a sign-in cookie and how the cookie was made, or null (unknown, expired, not approved)
export function sessionUser(sid: string): { user: User; how: SessionHow } | null {
  if (!sid || sid.length > 100) return null;
  const s = readSessions()[sha(sid)];
  if (!s || s.expires < Date.now()) return null;
  const u = userById(s.user);
  return u && u.status === "approved" ? { user: u, how: s.how ?? "password" } : null;
}
export function endSession(sid: string) {
  const all = { ...readSessions() };
  if (!all[sha(sid)]) return;
  delete all[sha(sid)];
  writeJson(sessionsFile(), all, sc);
}
export function endSessions(userId: string) {
  const all = readSessions();
  const kept = Object.fromEntries(Object.entries(all).filter(([, s]) => s.user !== userId));
  if (Object.keys(kept).length !== Object.keys(all).length) writeJson(sessionsFile(), kept, sc);
}
export const sessionCookie = (sid: string, maxAge = SESSION_DAYS * 86400) =>
  `purrbot_user=${encodeURIComponent(sid)}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;

// ── personal API tokens: "Authorization: Bearer pbt_..." = that user ──
export function makeToken(userId: string, name: string): { token: string; meta: Omit<ApiToken, "hash"> } {
  const token = `pbt_${rid(32)}`;
  const t: ApiToken = { id: `t_${rid(6)}`, name: name.trim().slice(0, 60) || "token", hash: sha(token), createdAt: Date.now() };
  updateUsers((users) => {
    const u = users.find((x) => x.id === userId);
    if (!u) throw new Error("no such user");
    if (u.tokens.length >= 20) throw new Error("20 tokens at most: revoke one first");
    u.tokens.push(t);
  });
  const { hash: _h, ...meta } = t;
  return { token, meta };
}
export function revokeToken(userId: string, tokenId: string) {
  return updateUsers((users) => {
    const u = users.find((x) => x.id === userId);
    const n = u?.tokens.length ?? 0;
    if (u) u.tokens = u.tokens.filter((t) => t.id !== tokenId);
    return Boolean(u && u.tokens.length < n);
  });
}
const lastUsedAt = new Map<string, number>();
export function tokenUser(token: string): User | null {
  if (!token.startsWith("pbt_") || token.length > 100) return null;
  const h = sha(token);
  for (const u of readUsers())
    for (const t of u.tokens)
      if (sameHash(t.hash, h)) {
        if (u.status !== "approved") return null;
        // last used: written at most once a minute per token
        if (Date.now() - (lastUsedAt.get(t.id) ?? 0) > 60_000) {
          lastUsedAt.set(t.id, Date.now());
          try {
            updateUsers((users) => {
              const x = users.find((y) => y.id === u.id)?.tokens.find((y) => y.id === t.id);
              if (x) x.lastUsed = Date.now();
            });
          } catch {}
        }
        return u;
      }
  return null;
}

// a tailnet login that is not an admin by tailscale: a known user, or a new pending one
// at most this many logins wait at once: a stranger cannot fill users.json (review #7)
export const MAX_PENDING = 50;
export function tailnetUser(login: string): User | null {
  const l = login.trim().toLowerCase().slice(0, 200);
  const had = userByLogin(l);
  if (had) return had;
  return updateUsers((users) => {
    const again = users.find((x) => x.login === l);
    if (again) return again;
    if (users.filter((x) => x.status === "pending").length >= MAX_PENDING) return null;
    const u: User = { id: `u_${rid()}`, login: l, name: l.split("@")[0], role: "user", status: "pending", via: "tailnet", createdAt: Date.now(), tokens: [], passkeys: [] };
    users.push(u);
    return u;
  });
}

export const asWho = (u: User, how: Who["how"], session?: SessionHow): Who => ({ id: u.id, login: u.login, name: u.name, role: u.role, how, ...(session ? { session } : {}), user: u });

// ── a sign-in plugin's answer -> a purrbot user ──
// The plugin proved: this provider's account (subject), with this verified e-mail. purrbot decides the rest:
//   1. a user already linked to that account: that user
//   2. a user whose login is that e-mail: linked now (unless it is linked to ANOTHER account of the same provider)
//   3. an e-mail on the sign-in admin list (signin.ts): a new admin, approved
//   4. anyone else: a new user waiting for approval (at most MAX_PENDING wait at once)
// An e-mail on the admin list also approves (as admin) a user still waiting; a blocked user stays blocked.
export type Identity = { provider: string; subject: string; email: string; name?: string };
export type IdentityAnswer = { user: User } | { status: 403 | 429; error: string };
export function identityUser(i: Identity, admins: string[]): IdentityAnswer {
  const provider = i.provider.trim().toLowerCase();
  const subject = i.subject.trim();
  const email = i.email.trim().toLowerCase();
  const name = (i.name ?? "").trim().slice(0, 80) || email.split("@")[0];
  const onList = admins.includes(email);
  const promote = (u: User) => {
    if (onList && u.status === "pending") (u.status = "approved"), (u.role = "admin");
  };
  return updateUsers((users): IdentityAnswer => {
    const linked = users.find((u) => (u.links ?? []).some((l) => l.provider === provider && l.subject === subject));
    if (linked) {
      const l = linked.links!.find((x) => x.provider === provider && x.subject === subject)!;
      (l.email = email), (l.at = Date.now());
      promote(linked);
      return { user: linked };
    }
    const same = users.find((u) => u.login === email);
    if (same) {
      if ((same.links ?? []).some((l) => l.provider === provider)) return { status: 403, error: `${email} is linked to another ${provider} account on this purrbot: ask the admin` };
      same.links = [...(same.links ?? []), { provider, subject, email, at: Date.now() }];
      promote(same);
      return { user: same };
    }
    if (!LOGIN.test(email)) return { status: 403, error: `${email} cannot be a sign-in name here` };
    if (!onList && users.filter((x) => x.status === "pending").length >= MAX_PENDING) return { status: 429, error: "too many people wait for approval: ask the admin" };
    const u: User = {
      id: `u_${rid()}`,
      login: email,
      name,
      role: onList ? "admin" : "user",
      status: onList ? "approved" : "pending",
      via: "signin",
      createdAt: Date.now(),
      tokens: [],
      passkeys: [],
      links: [{ provider, subject, email, at: Date.now() }],
    };
    users.push(u);
    return { user: u };
  });
}
export const usersExist = () => existsSync(usersFile());
