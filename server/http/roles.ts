// Every route and who may call it (Nat 2026-12-11: "admin see all and config / normal user can talk / the bot team
// same but only user see themself user"). ONE table, keyed by Elysia's route pattern ("METHOD /path/:param"):
//
//   public  answered before sign-in (signing in itself)
//   user    a signed-in user may call it, under the rule's guard (owner checks, cleaned bodies) and filter (only
//           their own rows in a list); an admin calls it as it is
//   admin   admins only (this computer, the pair token, the tailnet owner, a user with role admin)
//
// A route that is not in the table is admin only (deny by default), and the server says so at start:
// unclassified() lists them, and test/server/http/roles.test.ts fails while one exists.
// HEAD follows GET. The shell (http.ts) runs guard() in onBeforeHandle and filter() in onAfterHandle.
import type { Who } from "./users";
import { ownedWhere, ownerOf } from "../sessions/origin";
import { userScratch } from "../engines/user-sandbox";
import { userPermission } from "../workspaces/config";

export type Ctx = { who: Who; params: Record<string, string>; query: Record<string, unknown>; body: unknown };
// a refusal (status + words), or nothing: go on. A guard may clean the body in place.
export type Refusal = { status: 401 | 403 | 404; error: string };
type Guard = (c: Ctx) => Refusal | null | undefined | void;
type Filter = (value: unknown, who: Who, c: Ctx) => unknown;
export type Rule = { role: "public" | "user" | "admin"; guard?: Guard; filter?: Filter; why?: string; pending?: boolean };

// what the guards need from the running server (app.ts fills it): the approval cards, the turn ids, the bots
export const deps = {
  approvalSession: (_id: string): string | null | undefined => undefined,
  approvalAdminOnly: (_id: string): boolean => true,
  bot: (_ws: string, _bot: string): { cwd: string } | undefined => undefined,
};

export const NOT_YOURS: Refusal = { status: 403, error: "not your session" };
export const owns = (who: Who, session: string | null | undefined) => who.role === "admin" || Boolean(session && ownerOf(session) === who.login);
const ownParam: Guard = ({ who, params }) => (owns(who, params.id) ? null : NOT_YOURS);
const SID = /^[0-9a-f-]{36}$/;

// a user's turn: their own session, or a new chat with a team bot in that bot's folder; no server-side knobs
const turnGuard: Guard = ({ who, body }) => {
  const b = (body ?? {}) as Record<string, unknown>;
  if (b.sessionId) {
    if (!owns(who, String(b.sessionId))) return NOT_YOURS;
    // a continued chat runs where it started, with the bot it started with: never what the client says (review #6)
    const w = ownedWhere(String(b.sessionId));
    // and only in the person's own scratch folder (a chat from before that rule would write in the bot's folder)
    if (!w || !w.cwd.includes("/.purrbot-users/")) return { status: 403, error: "this chat has no recorded bot: start a new chat" };
    b.cwd = w.cwd;
    b.workspace = w.ws ?? null;
    b.bot = w.bot ?? null;
  } else {
    const bot = typeof b.workspace === "string" && typeof b.bot === "string" ? deps.bot(b.workspace, b.bot) : undefined;
    if (!bot) return { status: 403, error: "start a chat with one of the team's bots (workspace + bot)" };
    // the person's own folder inside the bot's: their writes never become the bot's files (review 2 #5)
    b.cwd = userScratch(bot.cwd, who.login);
  }
  // a message that starts with "/" is text, never a slash command or skill (review 3 #1; claude also runs with
  // --disable-slash-commands for users): a zero-width space in front keeps it as the person wrote it
  if (typeof b.prompt === "string" && /^\s*\//.test(b.prompt)) b.prompt = `\u200b${b.prompt}`;
  // the credentials, flags, engine and debug of a turn are the admin's
  for (const k of ["auth", "args", "engine", "debug"]) delete b[k];
  // the mode is the admin's choice for all users (Settings > People), never the user's own
  b.permissionMode = userPermission();
  b.origin = "human";
  // a user's turn id lives in their own namespace, so nobody can claim or stop another person's (review #7)
  if (typeof b.turnId === "string" && b.turnId) b.turnId = userTurnId(who, b.turnId);
  return null;
};
const userTurnId = (who: Who, id: string) => `u:${who.id}:${id.slice(0, 40)}`;
const stopGuard: Guard = ({ who, body }) => {
  const b = (body ?? {}) as { turnId?: string | null; sessionId?: string | null };
  if (b.turnId) b.turnId = userTurnId(who, b.turnId);
  if (b.sessionId && !owns(who, b.sessionId)) return NOT_YOURS;
  return null;
};
// a card of a user's turn for a tool that writes, runs or fetches is an admin's to answer (user-sandbox.ts)
const approvalGuard: Guard = ({ who, params }) =>
  !owns(who, deps.approvalSession(params.id)) ? { status: 403, error: "not your session's card" } : deps.approvalAdminOnly(params.id) ? { status: 403, error: "an admin answers this one" } : null;
const approvalsQuery: Guard = ({ who, query }) => (query.session && !owns(who, String(query.session)) ? NOT_YOURS : null);

const onlyOwn = (key: string) => (v: unknown, who: Who) => (Array.isArray(v) ? v.filter((x) => owns(who, typeof x === "string" ? x : (x as Record<string, string>)?.[key])) : v);
// a team bot as a user sees it: who it is and where, not its keys, soul, sessions or Discord body
const BOT_HIDE = ["soul", "token", "tokenRef", "stateDir", "mainSession", "session", "discord"];
const cleanWorkspace: Filter = (v) => {
  if (!v || typeof v !== "object" || !Array.isArray((v as { bots?: unknown }).bots)) return v;
  const w = v as Record<string, unknown> & { bots: Record<string, unknown>[] };
  return { ...w, bots: w.bots.map((b) => Object.fromEntries(Object.entries(b).filter(([k]) => !BOT_HIDE.includes(k)))) };
};
const cleanInfo: Filter = (v) => {
  const i = (v ?? {}) as Record<string, unknown>;
  return { host: i.host, port: i.port, machine: i.machine, version: i.version, sites: i.sites, claude: "", claudeVersion: i.claudeVersion, configFile: "", charter: null, uploads: null, gateway: null, terminals: { open: 0 } };
};

const A = (why: string): Rule => ({ role: "admin", why });
const U = (why: string, more: Partial<Rule> = {}): Rule => ({ role: "user", why, ...more });
const P = (why: string): Rule => ({ role: "public", why });

export const ROUTES: Record<string, Rule> = {
  // ── signing in (users.ts / routes/users.ts) ──
  "POST /api/auth/login": P("name + password"),
  "POST /api/auth/invite": P("an invite link sets the first password"),
  "POST /api/auth/logout": P("ends this sign-in"),
  "POST /api/auth/passkey/options": P("a passkey sign-in challenge"),
  "POST /api/auth/passkey/verify": P("a passkey sign-in"),
  "GET /api/auth/signin/:id": P("a sign-in plugin (Google): the way to its provider"),
  "GET /api/auth/signin/:id/callback": P("a sign-in plugin: the way back from its provider"),
  // ── me ──
  "GET /api/me": U("who I am, my role (a pending login too)", { pending: true }),
  "POST /api/me/password": U("change my password"),
  "GET /api/me/tokens": U("my API tokens"),
  "POST /api/me/tokens": U("make an API token"),
  "DELETE /api/me/tokens/:id": U("revoke my API token"),
  "GET /api/me/passkeys": U("my passkeys"),
  "POST /api/me/passkeys/options": U("start adding a passkey"),
  "POST /api/me/passkeys/verify": U("add a passkey"),
  "DELETE /api/me/passkeys/:id": U("remove my passkey"),
  "* /mcp": U("MCP: each tool calls the API as the same person, so this table holds there too"),
  // ── people (admin) ──
  "GET /api/users": A("everyone, pending first"),
  "POST /api/users/invite": A("invite a person / reset a password"),
  "PUT /api/users/:id": A("approve, role, block"),
  "GET /api/users/settings": A("the users' permission mode"),
  "PUT /api/users/settings": A("the users' permission mode"),
  "GET /api/users/signin": A("the sign-in mode and the e-mails a sign-in plugin makes admin"),
  "PUT /api/users/signin": A("the sign-in mode (refused when it would lock the caller out)"),
  "DELETE /api/users/:id": A("remove a person"),
  "GET /api/roles": A("this table"),
  "GET /api/bot-memory": A("a bot's memory"),
  "DELETE /api/bot-memory": A("clear a bot's memory"),
  // ── chat ──
  "POST /api/turn": U("talk: own session, or a new chat with a team bot", { guard: turnGuard }),
  "POST /api/turn/stop": U("stop my own turn", { guard: stopGuard }),
  "GET /api/approvals": U("my sessions' permission cards (not the admin's to answer)", {
    guard: approvalsQuery,
    filter: (v, who) => (Array.isArray(v) ? (onlyOwn("session")(v, who) as { id: string }[]).filter((a) => !deps.approvalAdminOnly(a.id)) : v),
  }),
  "POST /api/approvals/:id": U("answer my session's card", { guard: approvalGuard }),
  "POST /api/approvals/ask": A("the claude -p engine's prompt (mcp/approve.ts, this computer)"),
  "POST /api/upload": U("stage a file for my turn (only staged files reach a turn)"),
  "GET /api/file": A("reads any image path on this computer"),
  "GET /api/proof": A("every turn's credentials and engine"),
  "GET /api/proof/started": A("folders"),
  "POST /api/proof/run": A("runs a script"),
  "GET /api/timings": U("my sessions' turns only (#146)", { filter: onlyOwn("session") }),
  "POST /api/github": A("reads any folder's git remote"),
  // ── sessions ──
  // the whole list is read and cut to the user's own, then to the limit they asked for
  "GET /api/sessions": U("my sessions only", {
    guard: ({ query }) => void ((query.__want = Number(query.limit ?? 50) || 50), (query.limit = 5000)),
    filter: (v, who, c) => (Array.isArray(v) ? (onlyOwn("sessionId")(v, who) as unknown[]).slice(0, Number(c.query.__want) || 50) : v),
  }),
  // the bus (routes/events.ts): the stream cuts every event to the person's own sessions itself
  "GET /api/events": U("hears about my own sessions only (cut in the stream)"),
  // the Sessions page: the snapshot's rows cut to the user's own, then to the limit they asked for
  "GET /api/sessions/table": U("my sessions only, with project and folder", {
    guard: ({ query }) => void ((query.__want = Number(query.limit ?? 1000) || 1000), delete query.limit),
    filter: (v, who, c) => {
      const s = v as { rows?: unknown[] } | null;
      return s && Array.isArray(s.rows) ? { ...s, rows: (onlyOwn("sessionId")(s.rows, who) as unknown[]).slice(0, Number(c.query.__want) || 1000) } : v;
    },
  }),
  "GET /api/sessions/:id": U("read my session", { guard: ownParam }),
  "GET /api/sessions/:id/meta": U("my session's title", { guard: ownParam }),
  "GET /api/sessions/:id/writer": U("who writes my session", { guard: ownParam }),
  "GET /api/sessions/:id/status": U("what runs my session", { guard: ownParam }),
  "POST /api/sessions/:id/rename": U("rename my session", { guard: ownParam }),
  "POST /api/sessions/:id/send": A("types into a live herdr pane or terminal, which runs outside any sandbox (review 2 #6)"),
  "POST /api/sessions/:id/open-herdr": A("opens a window on this computer"),
  "POST /api/sessions/:id/summon": A("herdr"),
  "POST /api/sessions/:id/fork-herdr": A("herdr"),
  "GET /api/sessions/:id/ask": A("reads a herdr pane's screen"),
  // a person checks their own chat too (Nat 2026-12-13: "User ธรรมดาก็ควรจะ health check ได้ด้วยนะ ไม่งั้นมันก็ไม่รู้ดิ
  // ว่ามันพัง"): their own session's transcript checks, never a herdr pane's screen or where it runs (the admin's machine)
  "GET /api/sessions/:id/health": U("why my session may not answer (transcript checks, no screen)", {
    guard: (c) => ownParam(c) ?? void (c.query.lines = 0),
    filter: (v) => {
      if (!v || typeof v !== "object" || Array.isArray(v)) return v;
      const { screen: _screen, pane: _pane, hsession: _hsession, status: _status, checks, ...rest } = v as Record<string, unknown>;
      // only what the transcript says: a check read from the screen or herdr names the pane, and the level follows
      const kept = (Array.isArray(checks) ? checks : []).filter((c) => (c as { from?: string }).from === "transcript") as { level: string }[];
      const level = kept.some((c) => c.level === "bad") ? "bad" : kept.some((c) => c.level === "warn") ? "warn" : "ok";
      return { ...rest, level, checks: kept };
    },
  }),
  "POST /api/sessions/:id/ask": A("presses keys in a herdr pane, which runs outside any sandbox"),
  "POST /api/sessions/:id/fork": A("copies a transcript"),
  "POST /api/sessions/:id/file": A("files a session under a team bot"),
  "POST /api/sessions/:id/release": A("herdr"),
  "GET /api/sessions/:id/keep": A("sleep settings"),
  "POST /api/sessions/:id/keep": A("sleep settings"),
  "GET /api/working": U("my sessions being written", { filter: onlyOwn("") }),
  "GET /api/session-states": U("my live sessions", { filter: onlyOwn("session") }),
  // ── teams (read-only for users) ──
  "GET /api/workspaces": U("the list of teams"),
  "GET /api/workspaces/:ws": U("a team and its bots (no keys, no soul)", { filter: cleanWorkspace }),
  "POST /api/workspaces/new": A("make a team"),
  "POST /api/workspaces/import": A("import a team"),
  "POST /api/workspaces/check": A("reads a file"),
  "DELETE /api/workspaces/:ws": A("delete a team"),
  "POST /api/workspaces/:ws/add": A("add a bot"),
  "PUT /api/workspaces/:ws/bots/:bot": A("edit a bot"),
  "POST /api/workspaces/:ws/bots/:bot/trust": A("folder trust"),
  "* /api/workspaces/:ws/:what": A("team wake / sleep"),
  "* /api/workspaces/:ws/bots/:bot/:act": A("bot wake / sleep"),
  "GET /api/workspaces/:ws/charter": A("charter"),
  "GET /api/workspaces/:ws/charter/file": A("reads a charter file"),
  "POST /api/workspaces/:ws/charter/members": A("charter"),
  "POST /api/local/status": A("this computer's folders"),
  "POST /api/local/:act": A("wake / sleep a folder"),
  "POST /api/bots": A("make a bot"),
  "POST /api/bots/identities": A("reads folders"),
  "GET /api/bots/icon": A("reads a folder's icon"),
  "PUT /api/bots/icon": A("writes an icon"),
  "DELETE /api/bots/icon": A("removes an icon"),
  "GET /api/teams": A("charter teams, live panes"),
  "GET /api/keep": A("the keeper"),
  // ── system ──
  "GET /api/info": U("machine name and version (paths left out)", { filter: cleanInfo }),
  "GET /api/models": U("the model picker"),
  "GET /api/peer": A("peers"),
  "GET /api/peers": A("the tailnet"),
  "GET /api/pair": A("the pairing key"),
  "POST /api/pair": A("the pairing key"),
  "GET /api/audit": A("the audit log"),
  "GET /api/pool": A("engine pool"),
  "GET /api/pool/omp": A("engine pool"),
  "POST /api/pool/release": A("engine pool"),
  "GET /api/repos": A("every repo on this computer"),
  "GET /api/where": A("git state of any folder"),
  "GET /api/agents": A("every herdr pane"),
  "GET /api/spaces": A("herdr"),
  "GET /api/herdr": A("herdr"),
  "GET /api/herdr/layout": A("herdr"),
  "GET /api/herdr/map": A("herdr"),
  "POST /api/herdr/show": A("herdr"),
  "GET /api/herdr/targets": A("herdr"),
  "POST /api/herdr/move": A("herdr"),
  "GET /api/term": A("a terminal: runs anything"),
  // ── settings ──
  "GET /api/config": A("settings"),
  "PUT /api/config": A("settings"),
  "GET /api/prefs": A("per-folder settings"),
  "PUT /api/prefs": A("per-folder settings"),
  "POST /api/reset": A("reset"),
  "GET /api/auth": A("credentials"),
  "GET /api/omp/models": A("omp"),
  "GET /api/engines": A("engines"),
  "GET /api/engines/:id/models": A("engines"),
  "GET /api/plugin-library": A("plugins"),
  "PUT /api/plugin-library/:id": A("plugins"),
  "POST /api/plugin-library/:id/action/:action": A("plugins"),
  "GET /api/plugins": A("plugins"),
  "POST /api/plugins/:name": A("plugins"),
  "GET /api/machines": A("other machines"),
  "GET /api/machines/:machine/pane/:pane": A("other machines' panes"),
  // ── rooms, tasks, data ──
  "GET /api/rooms": A("rooms"),
  "POST /api/rooms": A("rooms"),
  "GET /api/rooms/:id": A("rooms"),
  "PUT /api/rooms/:id": A("rooms"),
  "POST /api/rooms/:id/messages": A("rooms"),
  "GET /api/tasks/stats": A("tasks"),
  "GET /api/tasks": A("tasks"),
  "POST /api/tasks": A("tasks"),
  "GET /api/tasks/:id": A("tasks"),
  "PUT /api/tasks/:id": A("tasks"),
  "POST /api/tasks/:id/run": A("tasks"),
  "GET /api/data": A("data"),
  "POST /api/data/import": A("data import"),
  "GET /api/data/export": A("data export"),
  // ── brain, orchestra, debug ──
  "GET /api/brain": A("brain"),
  "PUT /api/brain": A("brain"),
  "POST /api/brain/build": A("brain"),
  "GET /api/brain/graph": A("brain"),
  "GET /api/brain/node": A("brain"),
  "GET /api/brain/overview": A("brain"),
  "POST /api/brain/search": A("brain"),
  "POST /api/orchestra/reply": A("hub"),
  "POST /api/orchestra/send": A("hub"),
  "POST /api/orchestra/sync": A("hub"),
  "GET /api/orchestra/sync/:id": A("hub"),
  "POST /api/orchestra/sync/:id/report": A("hub"),
  "GET /api/orchestra/tree": A("hub"),
  "GET /api/debug": A("debug stream"),
  "POST /api/debug/client": A("debug"),
  "GET /api/debug/handlers": A("debug"),
  "GET /api/debug/routes": A("debug"),
  "GET /openapi": A("API document"),
  "GET /openapi/json": A("API document"),
  // ── the page itself ──
  "* /api/*": U("the API's 404"),
  "* /*": U("the web page and its assets (no data in them)"),
};

export function ruleFor(method: string, route: string): Rule | undefined {
  const m = method === "HEAD" ? "GET" : method;
  return ROUTES[`${m} ${route}`] ?? ROUTES[`* ${route}`];
}
// the app's routes that are not in the table (admin only until classified)
export const unclassified = (routes: { method: string; path: string }[]) =>
  [...new Set(routes.map((r) => `${r.method} ${r.path}`))].filter((k) => {
    const [m, ...p] = k.split(" ");
    return !ruleFor(m, p.join(" "));
  });

// may this person call this route? null = yes (then the rule's guard), else the refusal
export function allowed(who: Who | null, rule: Rule | undefined): Refusal | null {
  if (rule?.role === "public") return null;
  if (!who) return { status: 401, error: "sign in first" };
  if (who.user && who.user.status !== "approved") return rule?.pending ? null : { status: 403, error: "waiting for approval" };
  if (who.role === "admin") return null;
  if (rule?.role === "user") return null;
  return { status: 403, error: "admins only" };
}
export const isSessionId = (s: unknown) => typeof s === "string" && SID.test(s);
