// The plugin library: the one file a purrbot plugin imports (plugins/README.md). Nat 2026-12-07: "no mqtt should not
// inside / tunnel too make it plugin library not core can enable disable". purrbot itself knows no plugin by name: it
// runs each plugin that is turned on as a process of its own and talks to it in JSON lines.
//
//   purrbot -> plugin (stdin)    {"type":"action","id":1,"action":"test"}     {"type":"stop"}
//                                {"type":"call","id":2,"method":"signin/start","params":{...},"who":{...}}
//   plugin -> purrbot (stdout)   {"type":"status","state":"on","summary":"..."}
//                                {"type":"result","id":1,"ok":true,"message":"sent"}
//                                {"type":"result","id":2,"ok":true,"value":{...}}   (or "ok":false,"error":"...")
//                                {"type":"log","line":"..."}
//
// A call names the person it is made for ("who": their id, login, name, role and how they came in), or null when nobody
// is signed in yet (signin/start, signin/finish). A plugin works FOR that person: it never decides their role.
//
// Anything else the plugin prints (console.log, a stack trace) lands in its log in Settings. When purrbot stops, the
// plugin's stdin closes and the plugin stops with it: a plugin never outlives purrbot, even after a kill -9.

// A direct engine (plugin.json "engine": {"direct": "direct.ts"}): a module exporting `engine`, which runs a turn with
// no purrbot server (purrbot ask --direct --engine <id>, purrbot-lite). Its interface lives with the runner.
export type { DirectArgvPlan, DirectAvailability, DirectCommand, DirectEngine, DirectHolder, DirectParser, DirectPermission, DirectSession } from "../server/lite/engines";
export type { TurnEvent } from "../server/models/chat";

export type Status = {
  state: "starting" | "on" | "error" | "off";
  summary?: string; // one line under the plugin's name
  url?: string; // an address to open or copy (https only is shown as a link)
  error?: string;
  facts?: { label: string; value: string }[]; // a few label/value rows
  copy?: string; // a command worth copying, e.g. the mosquitto_sub that shows what is published
  actions?: string[]; // which of plugin.json's actions make sense now (all of them when left out)
};

export type Context = {
  id: string; // plugin.json's id
  machine: string; // this machine's short name, e.g. m5
  purrbot: string; // purrbot's own address, http://127.0.0.1:<port>
  port: number;
  settings: Record<string, string>; // the values set in Settings, by plugin.json field key
  secret(key: string): string | undefined; // a "pass" field: purrbot reads the entry from pass and hands over the value
  dataDir: string; // a folder this plugin may keep files in
  status(s: Status): void;
  log(line: string): void;
  api<T = unknown>(path: string, init?: RequestInit): Promise<T>; // purrbot's API, as this computer (no pairing)
};

// the person a call is made for, or null (signing in: nobody yet)
export type Who = { id: string; login: string; name: string; role: "admin" | "user"; how: string } | null;

export type Plugin = {
  start(ctx: Context): void | Promise<void>;
  // the methods purrbot calls (plugin.json "provides" says which: a redirect sign-in plugin has signin/start and
  // signin/finish; a proxy one, tailnet logins, has none: purrbot reads the request itself);
  // the returned value is the answer, a thrown error its failure (the message is shown)
  calls?: Record<string, (params: Record<string, unknown>, who: Who, ctx: Context) => unknown | Promise<unknown>>;
  stop?(ctx: Context): void | Promise<void>;
  // plugin.json's actions by id; the returned text is shown to whoever pressed the button
  actions?: Record<string, (ctx: Context) => string | void | Promise<string | void>>;
};

const write = (x: unknown) => process.stdout.write(`${JSON.stringify(x)}\n`);

export function contextFromEnv(env: Record<string, string | undefined> = process.env): Context {
  const port = Number(env.PURRBOT_PORT) || 4747;
  const purrbot = (env.PURRBOT_URL || `http://127.0.0.1:${port}`).replace(/\/+$/, "");
  let settings: Record<string, string> = {};
  try {
    settings = JSON.parse(env.PURRBOT_PLUGIN_SETTINGS || "{}");
  } catch {}
  let last = "";
  return {
    id: env.PURRBOT_PLUGIN_ID || "plugin",
    machine: env.PURRBOT_MACHINE || "local",
    purrbot,
    port,
    settings,
    secret: (key) => env[`PURRBOT_SECRET_${key.toUpperCase()}`] || undefined,
    dataDir: env.PURRBOT_PLUGIN_DATA || ".",
    status(s) {
      const line = JSON.stringify({ type: "status", ...s });
      if (line === last) return; // the same status twice says nothing new
      last = line;
      process.stdout.write(`${line}\n`);
    },
    log: (line) => write({ type: "log", line }),
    async api<T>(path: string, init?: RequestInit): Promise<T> {
      const r = await fetch(purrbot + path, init);
      const body = (await r.json().catch(() => null)) as { error?: string } | null;
      if (!r.ok) throw new Error(body?.error ?? `purrbot answered ${r.status} for ${path}`);
      return body as T;
    },
  };
}

// Run a plugin: start it, answer purrbot's actions, stop when told to or when purrbot goes away.
export function definePlugin(p: Plugin): Context {
  const ctx = contextFromEnv();
  let ending = false;
  const end = async (code: number) => {
    if (ending) return;
    ending = true;
    try {
      await p.stop?.(ctx);
    } catch (e) {
      ctx.log(`stop failed: ${(e as Error).message}`);
    }
    process.exit(code);
  };
  const fail = (e: unknown) => {
    const err = e instanceof Error ? e : new Error(String(e));
    ctx.status({ state: "error", error: err.message });
    if (err.stack) ctx.log(err.stack);
    void end(1);
  };
  process.on("SIGTERM", () => void end(0));
  process.on("SIGINT", () => void end(0));
  process.on("uncaughtException", fail);
  process.on("unhandledRejection", fail);

  const handle = async (line: string) => {
    let m: { type?: string; id?: number; action?: string; method?: string; params?: unknown; who?: Who };
    try {
      m = JSON.parse(line);
    } catch {
      return;
    }
    if (m.type === "stop") return void end(0);
    if (m.type === "call") {
      const call = m.method ? p.calls?.[m.method] : undefined;
      if (!call) return write({ type: "result", id: m.id, ok: false, error: `this plugin has no method "${m.method}"` });
      try {
        const params = m.params && typeof m.params === "object" && !Array.isArray(m.params) ? (m.params as Record<string, unknown>) : {};
        return write({ type: "result", id: m.id, ok: true, value: (await call(params, m.who ?? null, ctx)) ?? null });
      } catch (e) {
        return write({ type: "result", id: m.id, ok: false, error: (e as Error).message });
      }
    }
    if (m.type !== "action") return;
    const fn = m.action ? p.actions?.[m.action] : undefined;
    if (!fn) return write({ type: "result", id: m.id, ok: false, message: `this plugin has no action "${m.action}"` });
    try {
      write({ type: "result", id: m.id, ok: true, message: (await fn(ctx)) || "done" });
    } catch (e) {
      write({ type: "result", id: m.id, ok: false, message: (e as Error).message });
    }
  };
  void (async () => {
    const dec = new TextDecoder();
    let buf = "";
    for await (const chunk of Bun.stdin.stream()) {
      buf += dec.decode(chunk, { stream: true });
      for (let i = buf.indexOf("\n"); i >= 0; i = buf.indexOf("\n")) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        if (line.trim()) void handle(line);
      }
    }
    // stdin closed: purrbot stopped (or was killed). Go with it.
    await end(0);
  })();

  ctx.status({ state: "starting" });
  Promise.resolve()
    .then(() => p.start(ctx))
    .catch(fail);
  return ctx;
}
