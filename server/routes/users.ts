// People: signing in (name + password, an invite link, a passkey), what a person may do for themselves (/api/me: their
// password, API tokens and passkeys), and the admin's People page (/api/users: approve, role, block, invite).
// Who may call which is in server/http/roles.ts; the store is server/http/users.ts.
import { Elysia, t } from "elysia";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticatorTransport,
} from "@simplewebauthn/server";
import { parsers, whoOf } from "../http/http";
import { pairQrSvg, servedBase } from "../http/pair";
import { clientIp, cookie } from "../http/identity";
import { closed, open } from "../http/signin";
import {
  acceptInvite,
  endSession,
  endSessions,
  invite,
  LOGIN,
  makeToken,
  publicUser,
  readUsers,
  revokeToken,
  sessionCookie,
  setPassword,
  signIn,
  startSession,
  updateUsers,
  userById,
  type Who,
} from "../http/users";
import { commonModels } from "../models/common";
import { clearMemory, readMemory } from "../sessions/bot-memory";
import { readConfig, setUserPermission, userPermission } from "../workspaces/config";
import { userSandbox } from "../engines/user-sandbox";
import type { Purr } from "../app";

const Role = t.Union([t.Literal("admin"), t.Literal("user")]);
const Status = t.Union([t.Literal("pending"), t.Literal("approved"), t.Literal("blocked")]);
const TokenMeta = t.Object({ id: t.String(), name: t.String(), createdAt: t.Number(), lastUsed: t.Optional(t.Number()) });
const PasskeyMeta = t.Object({ id: t.String(), name: t.String(), createdAt: t.Number(), lastUsed: t.Optional(t.Number()) });
const UserSettings = t.Object({
  userPermission: t.String({ description: "default (ask) | acceptEdits" }),
  set: t.Boolean(),
  defaultPermission: t.String({ description: "the server's own default, which users do NOT follow" }),
  sandbox: t.Boolean({ description: "users' turns run in Claude Code's sandbox on this machine (no network to this computer, writes in the bot's folder)" }),
  bypass: t.Boolean({ description: "always false: users never skip asks" }),
});
export const PublicUser = t.Object({
  id: t.String(),
  login: t.String({ examples: ["mai"] }),
  name: t.String({ examples: ["Mai"] }),
  role: Role,
  status: Status,
  via: t.Union([t.Literal("invite"), t.Literal("tailnet"), t.Literal("signin")]),
  links: t.Array(t.Object({ provider: t.String({ examples: ["google"] }), email: t.Optional(t.String()), at: t.Number() }), { description: "outside accounts that sign in as this person (a sign-in plugin)" }),
  invitedBy: t.Optional(t.String()),
  createdAt: t.Number(),
  hasPassword: t.Boolean(),
  inviteOpen: t.Boolean(),
  tokens: t.Array(TokenMeta),
  passkeys: t.Array(PasskeyMeta),
});
export const Me = t.Object({
  id: t.String(),
  login: t.String(),
  name: t.String(),
  role: Role,
  how: t.Union([t.Literal("local"), t.Literal("pair"), t.Literal("tailnet"), t.Literal("session"), t.Literal("token")]),
  status: Status,
  person: t.Boolean({ description: "a person in users.json (can have a password, tokens, passkeys); false for this computer, the pair token, the tailnet owner" }),
  hasPassword: t.Boolean(),
  tokens: t.Array(TokenMeta),
  passkeys: t.Array(PasskeyMeta),
});
const Invited = t.Object({ user: PublicUser, link: t.String(), qr: t.String({ description: "the link as an SVG QR code" }), expiresAt: t.Number() });

const me = (who: Who) => {
  const u = who.user ? userById(who.user.id) ?? who.user : undefined;
  const p = u ? publicUser(u) : undefined;
  return {
    id: who.id,
    login: who.login,
    name: u?.name ?? who.name,
    role: u?.role ?? who.role,
    how: who.how,
    status: u?.status ?? ("approved" as const),
    person: Boolean(u),
    hasPassword: p?.hasPassword ?? false,
    tokens: p?.tokens ?? [],
    passkeys: p?.passkeys ?? [],
  };
};
// the one address passkeys are for (review #7): this server's tailnet https address (tailscale serve, or
// PURRBOT_PAIR_BASE), never a Host header a client sends. Without one, only this computer itself (localhost).
function relyingParty(req: Request, port: number): { rp: string; origin: string } | null {
  const base = servedBase(port);
  if (base) {
    const u = new URL(base);
    return { rp: u.hostname, origin: u.origin };
  }
  const o = req.headers.get("origin") ?? "";
  try {
    const u = new URL(o);
    if (u.hostname === "localhost" && u.port === String(port)) return { rp: "localhost", origin: u.origin };
  } catch {}
  return null;
}
const b64u = (b: Uint8Array) => Buffer.from(b).toString("base64url");

// passkey challenges waiting for an answer: 5 minutes each
const challenges = new Map<string, { user?: string; rp: string; until: number }>();
const keepChallenge = (c: string, v: { user?: string; rp: string }) => {
  for (const [k, x] of challenges) if (x.until < Date.now()) challenges.delete(k);
  challenges.set(c, { ...v, until: Date.now() + 5 * 60_000 });
};
const takeChallenge = (c: string) => {
  const x = challenges.get(c);
  challenges.delete(c);
  return x && x.until > Date.now() ? x : null;
};
const clientChallenge = (clientDataJSON: unknown) => {
  try {
    return String(JSON.parse(Buffer.from(String(clientDataJSON), "base64url").toString("utf8")).challenge ?? "");
  } catch {
    return "";
  }
};

export const userRoutes = (purr: Purr) =>
  new Elysia({ name: "purr/users", prefix: "/api", tags: ["People"] })
    .use(parsers)
    .model({ ...commonModels, PublicUser, Me })
    // ── signing in ──
    .post("/auth/login", {
      parse: "strict400",
      body: t.Object({ login: t.String({ maxLength: 200 }), password: t.String({ maxLength: 400 }) }),
      response: { 200: "Me", 401: "ErrorBody", 403: "ErrorBody", 429: "ErrorBody" },
      detail: { summary: "Sign in with name and password", description: "Sets the purrbot_user cookie. Wrong name and wrong password answer the same; 5 misses per name and address wait 15 minutes. 403 when the sign-in mode has passwords off." },
    }, async ({ body, request, server, set, status }) => {
      if (!open("password")) return status(403, { error: closed("password") });
      const r = await signIn(body.login, body.password, clientIp(request, server?.requestIP(request)?.address));
      if (!r.ok) return status(r.status, { error: r.error });
      set.headers["set-cookie"] = sessionCookie(startSession(r.user.id, "password"));
      return me({ id: r.user.id, login: r.user.login, name: r.user.name, role: r.user.role, how: "session", user: r.user });
    })
    .post("/auth/invite", {
      parse: "strict400",
      body: t.Object({ token: t.String({ maxLength: 200 }), password: t.String({ maxLength: 400 }) }),
      response: { 200: "Me", 400: "ErrorBody", 403: "ErrorBody" },
      detail: { summary: "Set the first password from an invite link", description: "The link works once and for 7 days. Signs the person in. 403 when the sign-in mode has invite links off." },
    }, async ({ body, set, status }) => {
      if (!open("invite")) return status(403, { error: closed("invite") });
      try {
        const u = await acceptInvite(body.token, body.password);
        set.headers["set-cookie"] = sessionCookie(startSession(u.id, "invite"));
        return me({ id: u.id, login: u.login, name: u.name, role: u.role, how: "session", user: u });
      } catch (e) {
        return status(400, { error: (e as Error).message });
      }
    })
    .post("/auth/logout", {
      response: { 200: "Ok" },
      detail: { summary: "Sign out", description: "Ends this browser's sign-in." },
    }, ({ request, set }) => {
      const sid = cookie(request, "purrbot_user");
      if (sid) endSession(sid);
      set.headers["set-cookie"] = sessionCookie("", 0);
      return { ok: true };
    })
    .post("/auth/passkey/options", {
      response: { 200: t.Record(t.String(), t.Unknown()), 400: "ErrorBody", 403: "ErrorBody" },
      detail: { summary: "Start a passkey sign-in", description: "WebAuthn options for navigator.credentials.get (any passkey made for this address)." },
    }, async ({ request, status }) => {
      if (!open("passkey")) return status(403, { error: closed("passkey") });
      const party = relyingParty(request, purr.port);
      if (!party) return status(400, { error: "passkeys work on this purrbot's https address (tailscale serve) or http://localhost" });
      const rp = party.rp;
      const o = await generateAuthenticationOptions({ rpID: rp, userVerification: "preferred" });
      keepChallenge(o.challenge, { rp });
      return o as unknown as Record<string, unknown>;
    })
    .post("/auth/passkey/verify", {
      parse: "strict400",
      body: t.Object({ id: t.String({ maxLength: 1000 }), response: t.Object({ clientDataJSON: t.String() }, { additionalProperties: true }) }, { additionalProperties: true }),
      response: { 200: "Me", 401: "ErrorBody", 403: "ErrorBody" },
      detail: { summary: "Sign in with a passkey", description: "Checks the passkey's answer against the challenge; sets the purrbot_user cookie." },
    }, async ({ body, request, set, status }) => {
      if (!open("passkey")) return status(403, { error: closed("passkey") });
      const no = status(401, { error: "that passkey did not sign in" });
      const ch = takeChallenge(clientChallenge(body.response.clientDataJSON));
      const party = relyingParty(request, purr.port);
      if (!ch || !party || ch.rp !== party.rp) return no;
      const u = readUsers().find((x) => x.passkeys.some((p) => p.id === body.id));
      const pk = u?.passkeys.find((p) => p.id === body.id);
      if (!u || !pk || u.status !== "approved") return no;
      try {
        const v = await verifyAuthenticationResponse({
          response: body as never,
          expectedChallenge: (c) => c === clientChallenge(body.response.clientDataJSON),
          expectedOrigin: party.origin,
          expectedRPID: ch.rp,
          credential: { id: pk.id, publicKey: Buffer.from(pk.publicKey, "base64url"), counter: pk.counter, transports: pk.transports as AuthenticatorTransport[] },
        });
        if (!v.verified) return no;
        updateUsers((users) => {
          const p = users.find((x) => x.id === u.id)?.passkeys.find((x) => x.id === pk.id);
          if (p) (p.counter = v.authenticationInfo.newCounter), (p.lastUsed = Date.now());
        });
      } catch {
        return no;
      }
      set.headers["set-cookie"] = sessionCookie(startSession(u.id, "passkey"));
      return me({ id: u.id, login: u.login, name: u.name, role: u.role, how: "session", user: u });
    })
    // ── me ──
    .get("/me", {
      response: { 200: "Me", 401: "ErrorBody" },
      detail: { summary: "Who am I", description: "This request's person and role: what the web shows and hides. A pending tailnet login gets its own record (status pending)." },
    }, ({ request, status }) => {
      const who = whoOf(request);
      return who ? me(who) : status(401, { error: "sign in first" });
    })
    .post("/me/password", {
      parse: "strict400",
      body: t.Object({ current: t.Optional(t.String({ maxLength: 400 })), password: t.String({ maxLength: 400 }), revokeTokens: t.Optional(t.Boolean({ description: "also revoke every API token" })) }),
      response: { 200: "Ok", 400: "ErrorBody", 401: "ErrorBody" },
      detail: { summary: "Change my password", description: "Needs the current one when there is one. Ends every other sign-in of this person." },
    }, async ({ request, body, set, status }) => {
      const who = whoOf(request);
      const u = who?.user && userById(who.user.id);
      if (!u) return status(400, { error: "this sign-in is not a person: invite yourself (purrbot users invite <name> --role admin)" });
      if (u.password && !(await Bun.password.verify(body.current ?? "", u.password).catch(() => false))) return status(401, { error: "the current password is wrong" });
      try {
        await setPassword(u.id, body.password);
      } catch (e) {
        return status(400, { error: (e as Error).message });
      }
      endSessions(u.id);
      if (body.revokeTokens) updateUsers((users) => void (users.find((x) => x.id === u.id)!.tokens = []));
      if (who!.how === "session") set.headers["set-cookie"] = sessionCookie(startSession(u.id, "password"));
      return { ok: true };
    })
    .get("/me/tokens", {
      response: { 200: t.Array(TokenMeta) },
      detail: { summary: "My API tokens", description: "Names and dates only: a token is shown once, when it is made." },
    }, ({ request }) => {
      const id = whoOf(request)?.user?.id;
      return id ? publicUser(userById(id)!).tokens : [];
    })
    .post("/me/tokens", {
      parse: "strict400",
      body: t.Object({ name: t.String({ maxLength: 60, examples: ["laptop CLI"] }) }),
      response: { 200: t.Object({ token: t.String({ description: "shown once: keep it" }), meta: TokenMeta }), 400: "ErrorBody" },
      detail: { summary: "Make an API token", description: "Authorization: Bearer <token> is this person, with their role: for the CLI (PURRBOT_TOKEN), the SDK and MCP." },
    }, ({ request, body, status }) => {
      const id = whoOf(request)?.user?.id;
      if (!id) return status(400, { error: "this sign-in is not a person: invite yourself (purrbot users invite <name> --role admin)" });
      try {
        return makeToken(id, body.name);
      } catch (e) {
        return status(400, { error: (e as Error).message });
      }
    })
    .delete("/me/tokens/:id", {
      response: { 200: "Ok", 404: "ErrorBody" },
      detail: { summary: "Revoke my API token" },
    }, ({ request, params, status }) => {
      const id = whoOf(request)?.user?.id;
      return id && revokeToken(id, params.id) ? { ok: true } : status(404, { error: "no such token" });
    })
    .get("/me/passkeys", {
      response: { 200: t.Array(PasskeyMeta) },
      detail: { summary: "My passkeys" },
    }, ({ request }) => {
      const id = whoOf(request)?.user?.id;
      return id ? publicUser(userById(id)!).passkeys : [];
    })
    .post("/me/passkeys/options", {
      response: { 200: t.Record(t.String(), t.Unknown()), 400: "ErrorBody" },
      detail: { summary: "Start adding a passkey", description: "WebAuthn options for navigator.credentials.create, for this address (the tailnet name the page was opened on)." },
    }, async ({ request, status }) => {
      const u = whoOf(request)?.user && userById(whoOf(request)!.user!.id);
      if (!u) return status(400, { error: "this sign-in is not a person: invite yourself first" });
      const party = relyingParty(request, purr.port);
      if (!party) return status(400, { error: "passkeys work on this purrbot's https address (tailscale serve) or http://localhost" });
      const rp = party.rp;
      const o = await generateRegistrationOptions({
        rpName: "purrbot",
        rpID: rp,
        userName: u.login,
        userDisplayName: u.name,
        userID: new TextEncoder().encode(u.id),
        attestationType: "none",
        excludeCredentials: u.passkeys.map((p) => ({ id: p.id, transports: p.transports as AuthenticatorTransport[] })),
        authenticatorSelection: { residentKey: "required", userVerification: "preferred" },
      });
      keepChallenge(o.challenge, { user: u.id, rp });
      return o as unknown as Record<string, unknown>;
    })
    .post("/me/passkeys/verify", {
      parse: "strict400",
      body: t.Object({ name: t.Optional(t.String({ maxLength: 60 })), credential: t.Object({ id: t.String(), response: t.Object({ clientDataJSON: t.String() }, { additionalProperties: true }) }, { additionalProperties: true }) }),
      response: { 200: PasskeyMeta, 400: "ErrorBody" },
      detail: { summary: "Add a passkey", description: "Checks the new passkey's answer and keeps its public key." },
    }, async ({ request, body, status }) => {
      const u = whoOf(request)?.user && userById(whoOf(request)!.user!.id);
      const ch = takeChallenge(clientChallenge(body.credential.response.clientDataJSON));
      const party = relyingParty(request, purr.port);
      if (!u || !ch || !party || ch.user !== u.id || ch.rp !== party.rp) return status(400, { error: "that passkey could not be added: try again" });
      try {
        const v = await verifyRegistrationResponse({
          response: body.credential as never,
          expectedChallenge: (c) => c === clientChallenge(body.credential.response.clientDataJSON),
          expectedOrigin: party.origin,
          expectedRPID: ch.rp,
          requireUserVerification: false,
        });
        if (!v.verified || !v.registrationInfo) throw new Error("not verified");
        const c = v.registrationInfo.credential;
        const pk = { id: c.id, publicKey: b64u(c.publicKey), counter: c.counter, transports: c.transports, name: (body.name ?? "").trim().slice(0, 60) || "passkey", createdAt: Date.now() };
        updateUsers((users) => users.find((x) => x.id === u.id)!.passkeys.push(pk));
        return { id: pk.id, name: pk.name, createdAt: pk.createdAt };
      } catch (e) {
        return status(400, { error: `that passkey could not be added: ${(e as Error).message}` });
      }
    })
    .delete("/me/passkeys/:id", {
      response: { 200: "Ok", 404: "ErrorBody" },
      detail: { summary: "Remove my passkey" },
    }, ({ request, params, status }) => {
      const id = whoOf(request)?.user?.id;
      const gone = id && updateUsers((users) => {
        const u = users.find((x) => x.id === id)!;
        const n = u.passkeys.length;
        u.passkeys = u.passkeys.filter((p) => p.id !== params.id);
        return u.passkeys.length < n;
      });
      return gone ? { ok: true } : status(404, { error: "no such passkey" });
    })
    // ── people (admins) ──
    .get("/users", {
      response: { 200: t.Array(PublicUser) },
      detail: { summary: "List people", description: "Everyone in users.json, the ones waiting for approval first." },
    }, () => readUsers().map(publicUser).sort((a, b) => Number(b.status === "pending") - Number(a.status === "pending") || a.login.localeCompare(b.login)))
    // the permission mode of every user's turn (config.ts userPermission); bypass = the bot runs any command for them
    .get("/users/settings", {
      response: { 200: UserSettings },
      detail: { summary: "Read the users' permission mode", description: "The mode every turn of a person with role user runs in (ask or accept edits; never bypass), and whether those turns run in Claude Code's sandbox here." },
    }, () => {
      const c = readConfig();
      const m = userPermission(c);
      return { userPermission: m, set: Boolean(c.userPermission), defaultPermission: c.defaultPermission ?? "default", sandbox: userSandbox().on, bypass: false };
    })
    .put("/users/settings", {
      parse: "strict400",
      body: t.Object({ userPermission: t.Nullable(t.Union([t.Literal("default"), t.Literal("acceptEdits")])) }),
      response: { 200: UserSettings },
      detail: { summary: "Set the users' permission mode", description: "default (ask) or acceptEdits; null: back to ask." },
    }, ({ body }) => {
      const c = setUserPermission(body.userPermission);
      const m = userPermission(c);
      return { userPermission: m, set: Boolean(c.userPermission), defaultPermission: c.defaultPermission ?? "default", sandbox: userSandbox().on, bypass: false };
    })
    // a team bot's memory of its talks with everyone (bot-memory.ts): admins read and clear it on the bot's page
    .get("/bot-memory", {
      query: t.Object({ ws: t.String({ examples: ["demo-team"] }), bot: t.String({ examples: ["alpha"] }), limit: t.Optional(t.Number()) }),
      response: { 200: t.Array(t.Object({ at: t.Number(), login: t.String(), name: t.String(), role: t.String(), session: t.String(), gist: t.String() })) },
      detail: { summary: "Read a bot's memory", description: "One line per turn with that bot, by anyone: who, when, which session, and a gist of the bot's own answer (never the person's raw words). Newest last." },
    }, ({ query }) => readMemory(query.ws, query.bot, Math.min(2000, query.limit ?? 500)).filter((l) => typeof l.gist === "string"))
    .delete("/bot-memory", {
      query: t.Object({ ws: t.String(), bot: t.String() }),
      response: { 200: "Ok" },
      detail: { summary: "Clear a bot's memory", description: "The bot forgets every talk it remembered (the chats themselves stay)." },
    }, ({ query }) => (clearMemory(query.ws, query.bot), { ok: true }))
    .post("/users/invite", {
      parse: "strict400",
      body: t.Object({ login: t.String({ maxLength: 80, examples: ["mai"] }), name: t.Optional(t.String({ maxLength: 80 })), role: t.Optional(Role) }),
      response: { 200: Invited, 400: "ErrorBody", 409: "ErrorBody" },
      detail: { summary: "Invite a person, or reset a password", description: "A new person (approved, role user unless said) or an existing one, and a one-time link (7 days) that sets the password. A reset ends their sign-ins. 409 when the sign-in mode has invite links off." },
    }, ({ request, body, status }) => {
      if (!open("invite")) return status(409, { error: `${closed("invite")}: people sign in with a sign-in plugin (Google) or a tailnet login and wait for approval` });
      if (!LOGIN.test(body.login.trim().toLowerCase())) return status(400, { error: "a name is letters, digits and . _ @ + - (at most 80), starting with a letter or digit" });
      const by = whoOf(request)?.login ?? "local";
      const r = invite({ login: body.login, name: body.name, role: body.role, by });
      // the phone address (tailscale serve), else the address this page was opened on
      const fromPage = request.headers.get("origin");
      const base = servedBase(purr.port) ?? (fromPage && !/\/\/(127\.|localhost)/.test(fromPage) ? fromPage : `http://127.0.0.1:${purr.port}`);
      const link = `${base}/?invite=${r.token}`;
      return { user: publicUser(r.user), link, qr: pairQrSvg(link), expiresAt: r.user.invite!.expires };
    })
    .put("/users/:id", {
      parse: "strict400",
      body: t.Object({ role: t.Optional(Role), status: t.Optional(Status), name: t.Optional(t.String({ maxLength: 80 })) }),
      response: { 200: PublicUser, 404: "ErrorBody" },
      detail: { summary: "Approve, change role, block", description: "Approve a waiting tailnet login (and pick its role), change a role, block (ends their sign-ins; tokens stop working) or unblock." },
    }, ({ params, body, status }) => {
      const u = updateUsers((users) => {
        const x = users.find((y) => y.id === params.id);
        if (!x) return null;
        if (body.role) x.role = body.role;
        if (body.status) x.status = body.status;
        // blocked: their API tokens and passkeys go too (an unblock does not bring them back; review #5)
        if (body.status === "blocked") (x.tokens = []), (x.passkeys = []);
        if (body.name?.trim()) x.name = body.name.trim();
        return x;
      });
      if (!u) return status(404, { error: "no such person" });
      if (u.status !== "approved") endSessions(u.id);
      return publicUser(u);
    })
    .delete("/users/:id", {
      response: { 200: "Ok", 404: "ErrorBody" },
      detail: { summary: "Remove a person", description: "Their sign-ins and tokens end. Their sessions stay, the admins' only. A tailnet login that comes back waits for approval again." },
    }, ({ params, status }) => {
      const gone = updateUsers((users) => {
        const i = users.findIndex((x) => x.id === params.id);
        if (i >= 0) users.splice(i, 1);
        return i >= 0;
      });
      if (!gone) return status(404, { error: "no such person" });
      endSessions(params.id);
      return { ok: true };
    });
