// purr SDK: purrbot's HTTP API as typed calls (Nat 2026-12-10: "make purr.sdk then use in maw purr and purrbot cli").
//
// One client for every program that talks to a purrbot server: the purrbot CLI (bin/purrbot.ts), `maw purr`
// (maw/purr.ts), scripts and other oracles. Its one dependency is @elysia/eden (the Eden treaty client); otherwise it
// uses what the runtime has (fetch, ReadableStream and TextDecoder: Bun, Node 18+, a browser) and knows nothing about
// the machine it runs on: no files, no herdr, no maw. Finding which folder a name means (maw locate, herdr panes, the
// ghq tree) is the CLI's job; this only carries calls to a server and back.
//
// Every request and answer type comes from the server itself (issue #110): the calls go through an Eden treaty over
// `import type { App } from "../server/app"`, so a route's query, body and answer are its TypeBox schemas; the two
// streams (a turn's NDJSON, the debug SSE) and the raw upload are plain fetch, typed with the server's own types.
// Only `import type` reaches ../server: no server code runs in the SDK.
//
//   import { Purr } from "<purrbot>/sdk";
//   const purr = new Purr();                                   // $PURRBOT_URL, else http://127.0.0.1:4747
//   const live = await purr.herdr.agents();                    // the Claude Code panes open in herdr
//   for await (const e of purr.turn({ prompt: "hi", cwd: "/path/to/repo" })) if (e.type === "delta") process.stdout.write(e.text);
//
// A call that fails throws a PurrError: the server refused it (kind "http", with its status and its own words), no
// server answered (kind "unreachable"), it took longer than the timeout (kind "timeout"), or the caller's signal stopped
// it (kind "aborted"). `onError` sees every PurrError before it is thrown: the CLI ends there with its own message.
import { treaty } from "@elysia/eden";
import type { App } from "../server/app";
import type { TurnEvent, TurnRequest, UploadedFile } from "../server/models/chat";
import type { BrainBuildEvent } from "../server/models/brain";
import type { DebugEvent } from "../server/core/debug";

export const DEFAULT_URL = "http://127.0.0.1:4747";
export type Method = "GET" | "POST" | "PUT" | "DELETE";

export type PurrOptions = {
  /** the server: default $PURRBOT_URL, else http://127.0.0.1:4747 */
  url?: string;
  /** a personal API token (pbt_..., purrbot users / Settings > Account) or the pairing token: sent as
   *  Authorization: Bearer <token>. Default: $PURRBOT_TOKEN */
  token?: string;
  /** extra headers on every call */
  headers?: Record<string, string>;
  /** milliseconds before a call gives up (kind "timeout"); none by default. A call's own `timeout` wins */
  timeout?: number;
  /** sees every failed call before it is thrown. It may throw an error of its own, or end the process (the CLI does) */
  onError?: (e: PurrError) => unknown;
  /** another fetch (tests, a proxy) */
  fetch?: typeof fetch;
};

/** per call: a signal to stop it, a timeout in milliseconds */
export type CallOptions = { signal?: AbortSignal; timeout?: number };

export type PurrErrorKind = "http" | "unreachable" | "timeout" | "aborted";

export class PurrError extends Error {
  /** http: the server answered with an error · unreachable: nothing answered · timeout · aborted: the caller stopped it */
  readonly kind: PurrErrorKind;
  /** request: no answer had come yet · stream: the answer was being read (a turn's events, a build's log) */
  readonly stage: "request" | "stream";
  /** the HTTP status (kind http), else null */
  readonly status: number | null;
  /** the server's own words ({ error }), else "HTTP <status>"; for the other kinds, what went wrong on the way */
  readonly error: string;
  /** the answer of a refused call: parsed JSON, or its text when it was not JSON */
  readonly body: unknown;
  readonly method: string;
  /** the path asked for, with its query */
  readonly path: string;
  /** the server's address */
  readonly url: string;
  constructor(o: { kind: PurrErrorKind; stage?: "request" | "stream"; status?: number | null; error: string; body?: unknown; method: string; path: string; url: string; cause?: unknown }) {
    super(o.kind === "http" ? o.error : o.kind === "unreachable" ? `no purrbot server answers at ${o.url}` : o.error, { cause: o.cause });
    this.name = "PurrError";
    this.kind = o.kind;
    this.stage = o.stage ?? "request";
    this.status = o.status ?? null;
    this.error = o.error;
    this.body = o.body;
    this.method = o.method;
    this.path = o.path;
    this.url = o.url;
  }
  /** the server has no such route: its catch-all answered 404 "not found", so it is older than this SDK */
  get missingRoute(): boolean {
    return this.status === 404 && this.error === "not found";
  }
}

// ── the treaty and the types read off it ──────────────────────────────────────────────────────────────────────────

const edenOf = (url: string, config: Parameters<typeof treaty>[1]) => treaty<App>(url, config);
/** the server's /api routes as the treaty sees them */
type Api = ReturnType<typeof edenOf>["api"];
type Fn = (...a: never[]) => unknown;
/** a body route's body */
type Body<F extends Fn> = NonNullable<Parameters<F>[0]>;
/** a GET route's query */
type Query<F extends Fn> = NonNullable<NonNullable<Parameters<F>[0]> extends { query?: infer Q } ? Q : never>;
/** a body route's query (the second argument) */
type BodyQuery<F extends Fn> = NonNullable<NonNullable<Parameters<F>[1]> extends { query?: infer Q } ? Q : never>;
// what a treaty call resolves to: the answer, or an error with its status and body (response undefined: the fetch
// itself failed, and `value` is what the fetcher threw)
type Answer<D> = { data: D; error: null } | { data: null; error: { status: unknown; value: unknown }; response?: Response };

// one call in flight, found by the fetcher through its signal: the caller's options and the timer, then the method
// and path the fetcher saw (for the PurrError)
type Call = { o: CallOptions; timer?: AbortSignal; ms?: number; method: string; path: string };
const calls = new WeakMap<AbortSignal, Call>();

const env = (k: string): string | undefined => (typeof process !== "undefined" ? process.env?.[k] : undefined) || undefined;
// a query string from the values that are set; every value encoded the same way (encodeURIComponent)
const qs = (q: Record<string, string | number | boolean | undefined | null>): string => {
  const parts = Object.entries(q)
    .filter(([, v]) => v !== undefined && v !== null && v !== false)
    .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`);
  return parts.length ? `?${parts.join("&")}` : "";
};

export class Purr {
  /** the server's address, without a trailing slash */
  readonly url: string;
  readonly options: Readonly<PurrOptions>;
  private readonly api: Api;

  constructor(options: PurrOptions = {}) {
    this.options = options;
    this.url = (options.url ?? env("PURRBOT_URL") ?? DEFAULT_URL).replace(/\/+$/, "");
    this.api = edenOf(this.url, {
      fetcher: this.fetcher,
      headers: options.headers,
      // the API sends ISO dates as plain strings on purpose; keep them strings (the schemas say string)
      parseDate: false,
    }).api;
  }

  /** the same client with some options changed: another server (a peer's purrbot), no onError, a token */
  with(options: Partial<PurrOptions>): Purr {
    return new Purr({ ...this.options, url: this.url, ...options });
  }

  // ── the core: one request, one NDJSON stream, one SSE stream ──────────────────────────────────────────────────────

  /** one call to any path: JSON in, JSON out (the answer's text when it is not JSON). Throws a PurrError when it fails.
   *  The typed methods below go through the treaty; this stays for a route they do not cover */
  async request<R = unknown>(method: Method, path: string, body?: unknown, o: CallOptions = {}): Promise<R> {
    const { res, timer, ms } = await this.open(method, path, body, o);
    let text: string;
    try {
      text = await res.text();
    } catch (cause) {
      throw this.fail(this.wayError(cause, method, path, "stream", o, timer, ms));
    }
    let data: unknown = text;
    try {
      data = JSON.parse(text);
    } catch {}
    if (!res.ok) throw this.fail({ kind: "http", status: res.status, error: errorOf(data, res.status), body: data, method, path });
    return data as R;
  }

  /** a POST whose answer is NDJSON: one event per line, as it comes (a turn, a brain build) */
  async *stream<E = Record<string, unknown>>(path: string, body: unknown, o: CallOptions = {}): AsyncGenerator<E> {
    const { res, timer, ms } = await this.open("POST", path, body, o);
    if (!res.ok || !res.body) {
      const data = await res.json().catch(() => ({}));
      throw this.fail({ kind: "http", status: res.status, error: errorOf(data, res.status), body: data, method: "POST", path });
    }
    yield* this.lines<E>(res.body, { method: "POST", path, o, timer, ms }, (line) => (line.trim() ? [JSON.parse(line) as E] : []), "\n");
  }

  /** a GET whose answer is Server-Sent Events: each event's data: line, parsed */
  async *events<E = unknown>(path: string, o: CallOptions = {}): AsyncGenerator<E> {
    const { res, timer, ms } = await this.open("GET", path, undefined, o);
    if (!res.ok || !res.body) {
      const text = await res.text().catch(() => "");
      let data: unknown = text;
      try {
        data = JSON.parse(text);
      } catch {}
      throw this.fail({ kind: "http", status: res.status, error: errorOf(data, res.status), body: data, method: "GET", path });
    }
    yield* this.lines<E>(res.body, { method: "GET", path, o, timer, ms }, (part) => {
      const line = part.split("\n").find((l) => l.startsWith("data: "));
      return line ? [JSON.parse(line.slice(6)) as E] : [];
    }, "\n\n");
  }

  // the caller's signal and the timeout, joined
  private signals(o: CallOptions) {
    const ms = o.timeout ?? this.options.timeout;
    const timer = ms ? AbortSignal.timeout(ms) : undefined;
    const signals = [o.signal, timer].filter((s): s is AbortSignal => Boolean(s));
    return { ms, timer, signals };
  }

  // the init every fetch goes with. timeout false: Bun cuts a fetch that gets no data for 360 s by default, and a turn
  // can be quiet longer (a tool waiting for approval, a long build): the CLI died with "TimeoutError" while the turn
  // ran on (issue #78). Only this client's own `timeout` ends a call. Other runtimes ignore the key
  private init(method: string, headers: Record<string, string>, body: BodyInit | undefined, signal: AbortSignal | undefined): RequestInit & { timeout?: boolean } {
    const token = this.options.token ?? env("PURRBOT_TOKEN");
    if (token) headers.authorization = `Bearer ${token}`;
    return { method, headers: Object.keys(headers).length ? headers : undefined, body, signal, timeout: false };
  }

  // the fetch, with the caller's signal and the timeout joined; the timer goes on to whoever reads the answer, so a
  // timeout while a stream is read is still a timeout
  private async open(method: Method, path: string, body: unknown, o: CallOptions): Promise<{ res: Response; timer?: AbortSignal; ms?: number }> {
    const { ms, timer, signals } = this.signals(o);
    const signal = signals.length > 1 ? AbortSignal.any(signals) : signals[0];
    const headers: Record<string, string> = { ...this.options.headers };
    const raw = body instanceof Blob || body instanceof ArrayBuffer || ArrayBuffer.isView(body);
    if (body !== undefined) headers["content-type"] = raw ? "application/octet-stream" : "application/json";
    const init = this.init(method, headers, body === undefined ? undefined : raw ? (body as BodyInit) : JSON.stringify(body), signal);
    try {
      const res = await (this.options.fetch ?? fetch)(this.url + path, init);
      return { res, timer, ms };
    } catch (cause) {
      throw this.fail(this.wayError(cause, method, path, "request", o, timer, ms));
    }
  }

  // the treaty's fetch: the token, Bun's idle cut off, and a failed fetch as a PurrError (the treaty hands what this
  // throws back as an error with no response, and call() throws it on). The call is found through its signal
  private readonly fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const u = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
    const method = (init?.method ?? "GET").toUpperCase();
    const at = init?.signal ? calls.get(init.signal) : undefined;
    if (at) {
      at.method = method;
      at.path = u.pathname + u.search;
    }
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((v, k) => (headers[k] = v));
    // the treaty marks a GET's options object as JSON; a GET has no body, so no content-type either
    if (method === "GET" || method === "HEAD") delete headers["content-type"];
    try {
      return await (this.options.fetch ?? fetch)(String(input), { ...this.init(method, headers, init?.body ?? undefined, init?.signal ?? undefined) });
    } catch (cause) {
      throw this.fail(this.wayError(cause, method as Method, u.pathname + u.search, "request", at?.o ?? {}, at?.timer, at?.ms));
    }
  }) as typeof fetch;

  // one treaty call: its own signal (the key the fetcher finds it by), the answer unwrapped, every failure a PurrError
  private async call<D>(o: CallOptions | undefined, send: (opt: { fetch: { signal: AbortSignal } }) => Promise<Answer<D>>): Promise<D> {
    const co = o ?? {};
    const { ms, timer, signals } = this.signals(co);
    const signal = AbortSignal.any([new AbortController().signal, ...signals]);
    const at: Call = { o: co, timer, ms, method: "GET", path: "" };
    calls.set(signal, at);
    let r: Answer<D>;
    try {
      r = await send({ fetch: { signal } });
    } catch (cause) {
      // the answer came but reading it failed: a timeout or a stop while the body was read, or the way broke
      throw this.fail(this.wayError(cause, at.method as Method, at.path, "stream", co, timer, ms));
    }
    if (r.error === null) return r.data;
    // no response: the fetch itself failed, and the fetcher already made (and reported) the PurrError
    if (!r.response) throw r.error.value;
    const status = typeof r.error.status === "number" ? r.error.status : r.response.status;
    throw this.fail({ kind: "http", status, error: errorOf(r.error.value, status), body: r.error.value, method: at.method, path: at.path });
  }

  // the answer's body, cut into records at `sep` (the last one may come without it), each turned into events
  private async *lines<E>(
    body: ReadableStream<Uint8Array>,
    at: { method: Method; path: string; o: CallOptions; timer?: AbortSignal; ms?: number },
    parse: (rec: string) => E[],
    sep: string,
  ): AsyncGenerator<E> {
    const dec = new TextDecoder();
    let buf = "";
    try {
      for await (const chunk of body as unknown as AsyncIterable<Uint8Array>) {
        buf += dec.decode(chunk, { stream: true });
        const recs = buf.split(sep);
        buf = recs.pop() ?? "";
        for (const r of recs) yield* parse(r);
      }
    } catch (cause) {
      if (cause instanceof SyntaxError) throw cause; // a record that is not JSON: the server's bug, not the way
      throw this.fail(this.wayError(cause, at.method, at.path, "stream", at.o, at.timer, at.ms));
    }
    buf += dec.decode();
    if (buf.trim()) yield* parse(buf);
  }

  private wayError(cause: unknown, method: Method, path: string, stage: "request" | "stream", o: CallOptions, timer: AbortSignal | undefined, ms: number | undefined) {
    const msg = (cause as Error)?.message ?? String(cause);
    if (timer?.aborted && !o.signal?.aborted) return { kind: "timeout" as const, stage, error: `no answer in ${(ms ?? 0) / 1000} s`, method, path, cause };
    if (o.signal?.aborted) return { kind: "aborted" as const, stage, error: "stopped", method, path, cause };
    return { kind: "unreachable" as const, stage, error: msg, method, path, cause };
  }

  private fail(o: Omit<ConstructorParameters<typeof PurrError>[0], "url">): PurrError {
    const e = new PurrError({ ...o, url: this.url });
    this.options.onError?.(e);
    return e;
  }

  // ── the server ────────────────────────────────────────────────────────────────────────────────────────────────

  /** what this server is: machine, version, its claude, its config file, gateway, terminals */
  info(o?: CallOptions) {
    return this.call(o, (f) => this.api.info.get(f));
  }
  /** the sessions a purrbot turn is writing now (this server, or another purrbot server on this machine) */
  working(o?: CallOptions) {
    return this.call(o, (f) => this.api.working.get(f));
  }
  /** which purrbot runs a machine's bots: this one (local), or a peer from PURRBOT_PEERS (url null: none set for it) */
  peer(machine: string, o?: CallOptions) {
    return this.call(o, (f) => this.api.peer.get({ query: { machine }, ...f }));
  }
  /** the purrbots on the tailnet (null: no tailscale, or it is not running) */
  peers(o?: CallOptions) {
    return this.call(o, (f) => this.api.peers.get(f));
  }
  /** every machine's herdr agents: this machine first, then the peers' */
  machines(o?: CallOptions) {
    return this.call(o, (f) => this.api.machines.get(f));
  }
  /** what each live session is doing: need (an approval or a blocked pane), work, idle */
  sessionStates(o?: CallOptions) {
    return this.call(o, (f) => this.api["session-states"].get(f));
  }
  /** the pairing token (renew: a new one, which unpairs every device) and the server's port. Only from this computer */
  pair(req: Body<Api["pair"]["post"]> = {}, o?: CallOptions) {
    return this.call(o, (f) => this.api.pair.post(req, f));
  }
  /** the phone link and its QR code (an SVG); link null: the server is not on tailscale serve yet */
  pairLink(o?: CallOptions) {
    return this.call(o, (f) => this.api.pair.get(f));
  }
  /** where purrbot keeps its data: one row per kind, with files and bytes */
  data(o?: CallOptions) {
    return this.call(o, (f) => this.api.data.get(f));
  }
  /** all of purrbot's own data in one object: workspaces, rooms, tasks */
  exportData(o?: CallOptions) {
    return this.call(o, (f) => this.api.data.export.get(f));
  }
  /** what really ran for each turn (engine, endpoint, model, provider, the NAME of the key's pass entry), newest first.
   *  Rows follow the server's ProofRow model (older rows may carry fewer fields) */
  async proof(q: Query<Api["proof"]["get"]> = {}, o?: CallOptions) {
    return this.call(o, (f) => this.api.proof.get({ query: q, ...f }));
  }
  /** every timed turn (#146), newest first: queued / started / first output / ended, so wait, wake, work, cost and
   *  tokens, joined across hops by trace. A user gets their own sessions' turns only */
  timings(q: Query<Api["timings"]["get"]> = {}, o?: CallOptions) {
    return this.call(o, (f) => this.api.timings.get({ query: q, ...f }));
  }
  /** the sessions whose first turn was asked for this folder while running at its repo root. An absolute path: no "~" */
  startedFor(dir: string, o?: CallOptions) {
    return this.call(o, (f) => this.api.proof.started.get({ query: { dir }, ...f }));
  }
  /** stage a file for a turn: then pass { path, mediaType } in TurnRequest.attachments. Plain fetch: the body is the
   *  raw file (the route parses nothing), which the treaty would send as JSON */
  upload(file: Blob | ArrayBuffer | Uint8Array, q: BodyQuery<Api["upload"]["post"]> = {}, o?: CallOptions) {
    return this.request<UploadedFile>("POST", `/api/upload${qs(q)}`, file, o);
  }

  // ── turns ─────────────────────────────────────────────────────────────────────────────────────────────────────

  /** one turn of a session: its events as they come (init, delta, assistant, user, approval, result, error, ...).
   *  Stopping the iteration only leaves: the turn runs to its end on the server. stop() ends it.
   *  Plain fetch: the answer is NDJSON, one TurnEvent (the server's model) per line */
  turn(req: TurnRequest, o?: CallOptions): AsyncGenerator<TurnEvent> {
    // an SDK caller is an agent unless it says otherwise (server/sessions/origin.ts)
    return this.stream<TurnEvent>("/api/turn", { origin: "agent", via: "sdk", ...req }, o);
  }
  /** stop the turn running in a session (a session id), or the turn with your turnId */
  stop(target: string | Body<Api["turn"]["stop"]["post"]>, o?: CallOptions) {
    return this.call(o, (f) => this.api.turn.stop.post(typeof target === "string" ? { sessionId: target } : target, f));
  }
  /** the server's log, live: one session's events and the server-wide ones (SDK messages, the proof, claude --debug).
   *  Plain fetch: Server-Sent Events, one `data: <DebugEvent>` frame each */
  debug(session?: string, o?: CallOptions): AsyncGenerator<DebugEvent> {
    return this.events<DebugEvent>(`/api/debug${qs({ session })}`, o);
  }

  readonly approvals = {
    /** tool calls waiting for Allow or Deny (denied after 15 min) */
    list: (q: Query<Api["approvals"]["get"]> = {}, o?: CallOptions) => this.call(o, (f) => this.api.approvals.get({ query: q, ...f })),
    /** answer one (always: allow this tool for the rest of the session) */
    answer: (id: string, req: Body<ReturnType<Api["approvals"]>["post"]>, o?: CallOptions) => this.call(o, (f) => this.api.approvals({ id }).post(req, f)),
  };

  // ── herdr ─────────────────────────────────────────────────────────────────────────────────────────────────────

  readonly herdr = {
    /** the Claude Code agents open in herdr panes, every herdr session. fresh: past the server's 3 s cache */
    agents: (q: { fresh?: boolean } = {}, o?: CallOptions) => this.call(o, (f) => this.api.herdr.get({ query: { fresh: q.fresh ? "1" : undefined }, ...f })),
    /** close the sessions' idle panes so purrbot continues them, and file each under its team bot */
    move: (req: Body<Api["herdr"]["move"]["post"]>, o?: CallOptions) => this.call(o, (f) => this.api.herdr.move.post(req, f)),
  };

  // ── agents ────────────────────────────────────────────────────────────────────────────────────────────────────

  readonly agents = {
    /** every agent on this machine: herdr panes of any kind (claude, omp, codex), Claude Code background sessions and
     * headless turns, each flagged STALLED / BLOCKED / GHOST / WAITING / DEADREC / stale. sdk:false skips the titles */
    list: (q: Omit<Query<Api["agents"]["get"]>, "sdk"> & { sdk?: boolean } = {}, o?: CallOptions) =>
      this.call(o, (f) =>
        this.api.agents.get({ query: { minutes: q.minutes, stalledMin: q.stalledMin, staleHours: q.staleHours, sdk: q.sdk === false ? "0" : undefined }, ...f }),
      ),
  };

  readonly spaces = {
    /** every herdr space: checkout (main or linked worktree), branch, uncommitted files, panes (agent or shell, status,
     * RAM of the pane's process tree), plus closed worktrees on disk and the heavy processes no pane holds */
    list: (o?: CallOptions) => this.call(o, (f) => this.api.spaces.get(f)),
  };

  readonly pool = {
    /** let parked warm processes of these sessions go (purrbot unfocus calls it before `claude --resume` in herdr,
     * so the woken pane is the only process on its session); released: the ones that were parked */
    release: (sessions: string[], o?: CallOptions) => this.call(o, (f) => this.api.pool.release.post({ sessions }, f)),
  };

  // ── sessions ──────────────────────────────────────────────────────────────────────────────────────────────────

  readonly sessions = {
    /** Claude Code (and omp) sessions, newest first; dir: one folder's own list */
    list: (q: Query<Api["sessions"]["get"]> = {}, o?: CallOptions) => this.call(o, (f) => this.api.sessions.get({ query: q, ...f })),
    /** one session's messages, with the recalls saved for them */
    history: (id: string, o?: CallOptions) => this.call(o, (f) => this.api.sessions({ id }).get(f)),
    /** who writes it now: a purrbot chat turn, a terminal, a herdr pane, or nobody (null) */
    writer: (id: string, o?: CallOptions) => this.call(o, (f) => this.api.sessions({ id }).writer.get(f)),
    /** type a message into the terminal or herdr pane that runs the session (maw hey). 409 "not live" when none does */
    send: (id: string, text: string, o?: CallOptions & { origin?: "human" | "agent" }) =>
      this.call(o, (f) => this.api.sessions({ id }).send.post({ text, origin: o?.origin ?? "agent", via: "sdk" }, f)),
    /** how the session lives between messages */
    keepView: (id: string, q: Query<ReturnType<Api["sessions"]>["keep"]["get"]> = {}, o?: CallOptions) =>
      this.call(o, (f) => this.api.sessions({ id }).keep.get({ query: q, ...f })),
    /** set it: adhoc, short, longrun (woken in herdr now), or null for its folder's default */
    keep: (id: string, req: Body<ReturnType<Api["sessions"]>["keep"]["post"]>, o?: CallOptions) => this.call(o, (f) => this.api.sessions({ id }).keep.post(req, f)),
    /** every saved Sleep choice, by session id (and "member:<ws>/<bot>" for team members) */
    keeps: (o?: CallOptions) => this.call(o, (f) => this.api.keep.get(f)),
    /** a copy of the session under a new id, with the same memory */
    fork: (id: string, req: Body<ReturnType<Api["sessions"]>["fork"]["post"]> = {}, o?: CallOptions) => this.call(o, (f) => this.api.sessions({ id }).fork.post(req, f)),
    /** file the session under the team bot of the oracle in its path */
    file: (id: string, req: Body<ReturnType<Api["sessions"]>["file"]["post"]> = {}, o?: CallOptions) => this.call(o, (f) => this.api.sessions({ id }).file.post(req, f)),
    /** the same session into a herdr pane (claude --resume), kept awake as a long run */
    summon: (id: string, req: Body<ReturnType<Api["sessions"]>["summon"]["post"]> = {}, o?: CallOptions) =>
      this.call(o, (f) => this.api.sessions({ id }).summon.post(req, f)),
    /** close the herdr pane that holds it (refused while it works); the session stays */
    release: (id: string, o?: CallOptions) => this.call(o, (f) => this.api.sessions({ id }).release.post(undefined, f)),
  };

  // ── workspaces, rooms, tasks ──────────────────────────────────────────────────────────────────────────────────

  readonly workspaces = {
    /** "local" (this computer) first, then the team workspaces */
    list: (o?: CallOptions) => this.call(o, (f) => this.api.workspaces.get(f)),
    /** one team workspace with its bots ("local" is not stored: 404 "no such workspace") */
    get: (id: string, o?: CallOptions) => this.call(o, (f) => this.api.workspaces({ ws: id }).get(f)),
    create: (name: string, o?: CallOptions) => this.call(o, (f) => this.api.workspaces.new.post({ name }, f)),
    /** a folder of this computer as a new bot of the workspace */
    add: (id: string, req: Body<ReturnType<Api["workspaces"]>["add"]["post"]>, o?: CallOptions) => this.call(o, (f) => this.api.workspaces({ ws: id }).add.post(req, f)),
  };

  readonly rooms = {
    /** rooms with their last message, newest activity first; no workspace: every room */
    list: (workspace?: string, o?: CallOptions) => this.call(o, (f) => this.api.rooms.get({ query: { workspace }, ...f })),
    get: (id: string, o?: CallOptions) => this.call(o, (f) => this.api.rooms({ id }).get(f)),
    create: (req: Body<Api["rooms"]["post"]>, o?: CallOptions) => this.call(o, (f) => this.api.rooms.post(req, f)),
    /** say something in a room; its members answer later, in turn (rooms.get shows them) */
    say: (id: string, req: Body<ReturnType<Api["rooms"]>["messages"]["post"]>, o?: CallOptions) => this.call(o, (f) => this.api.rooms({ id }).messages.post(req, f)),
  };

  readonly tasks = {
    list: (workspace?: string, o?: CallOptions) => this.call(o, (f) => this.api.tasks.get({ query: { workspace }, ...f })),
    /** give a bot a task (run: it starts now, in the background) */
    create: (req: Body<Api["tasks"]["post"]>, o?: CallOptions) => this.call(o, (f) => this.api.tasks.post(req, f)),
  };

  // ── plugins ───────────────────────────────────────────────────────────────────────────────────────────────────

  readonly plugins = {
    /** the plugin library: every plugin, on or off, its settings, status and log */
    list: (o?: CallOptions) => this.call(o, (f) => this.api["plugin-library"].get(f)),
    /** turn a plugin on or off, or save its settings. settings REPLACES them all: keys left out are dropped */
    update: (id: string, req: Body<ReturnType<Api["plugin-library"]>["put"]>, o?: CallOptions) => this.call(o, (f) => this.api["plugin-library"]({ id }).put(req, f)),
    /** press one of its buttons (plugin.json actions); the running plugin answers */
    run: (id: string, action: string, o?: CallOptions) => this.call(o, (f) => this.api["plugin-library"]({ id }).action({ action }).post(undefined, f)),
  };

  // ── people: who I am, my tokens; the admin's People ─────────────────────────────────────────────────────────

  /** who this client is to the server: login, role (admin | user), how (local, pair, token, session, tailnet) */
  me(o?: CallOptions) {
    return this.call(o, (f) => this.api.me.get(f));
  }
  readonly tokens = {
    list: (o?: CallOptions) => this.call(o, (f) => this.api.me.tokens.get(f)),
    /** a new personal API token: the answer's token is shown once */
    create: (name: string, o?: CallOptions) => this.call(o, (f) => this.api.me.tokens.post({ name }, f)),
    revoke: (id: string, o?: CallOptions) => this.call(o, (f) => this.api.me.tokens({ id }).delete(undefined, f)),
  };
  /** admins only */
  readonly users = {
    list: (o?: CallOptions) => this.call(o, (f) => this.api.users.get(f)),
    /** a new person (or a password reset) and their one-time link */
    invite: (req: Body<Api["users"]["invite"]["post"]>, o?: CallOptions) => this.call(o, (f) => this.api.users.invite.post(req, f)),
    /** approve, change role, block (status), rename */
    update: (id: string, req: Body<ReturnType<Api["users"]>["put"]>, o?: CallOptions) => this.call(o, (f) => this.api.users({ id }).put(req, f)),
    remove: (id: string, o?: CallOptions) => this.call(o, (f) => this.api.users({ id }).delete(undefined, f)),
    /** the permission mode every user's turn runs in */
    settings: (o?: CallOptions) => this.call(o, (f) => this.api.users.settings.get(f)),
    setPermission: (userPermission: "default" | "acceptEdits" | null, o?: CallOptions) => this.call(o, (f) => this.api.users.settings.put({ userPermission }, f)),
  };
  /** admins only: which ways in are open (owner, nopassword, everything), who a sign-in plugin makes admin, and the
   *  addresses to register at the provider */
  readonly signin = {
    get: (o?: CallOptions) => this.call(o, (f) => this.api.users.signin.get(f)),
    /** 409 when PURRBOT_SIGNIN fixes the mode, or when the new mode would close the way you came in */
    set: (req: Body<Api["users"]["signin"]["put"]>, o?: CallOptions) => this.call(o, (f) => this.api.users.signin.put(req, f)),
  };

  // ── engines ───────────────────────────────────────────────────────────────────────────────────────────────────

  readonly engines = {
    /** claude -p, the SDK pool and one-shot, omp, then every engine plugin (on or off) and whether it is ready */
    list: (o?: CallOptions) => this.call(o, (f) => this.api.engines.get(f)),
    /** an engine plugin's models, as provider/id; 409 when the plugin is off */
    models: (id: string, o?: CallOptions) => this.call(o, (f) => this.api.engines({ id }).models.get(f)),
  };

  // ── brain ─────────────────────────────────────────────────────────────────────────────────────────────────────

  readonly brain = {
    /** a folder's brain: built or not, on or off, notes changed since */
    status: (cwd: string, o?: CallOptions) => this.call(o, (f) => this.api.brain.get({ query: { cwd }, ...f })),
    /** build a folder's brain: its log lines as they come ({ type: "log", line }), then { type: "done", status } or
     *  { type: "error", message }. Plain fetch: the answer is NDJSON, and the server has no schema for its lines */
    build: (req: Body<Api["brain"]["build"]["post"]>, o?: CallOptions) => this.stream<BrainBuildEvent>("/api/brain/build?stream=1", req, o),
    search: (req: Body<Api["brain"]["search"]["post"]>, o?: CallOptions) => this.call(o, (f) => this.api.brain.search.post(req, f)),
  };

  // ── orchestra: a team bot's main session and its worktree sessions ────────────────────────────────────────────

  readonly orchestra = {
    /** a bot's checkouts (main, worktrees), their sessions, and the report a sync would hand to main */
    tree: (ws: string, bot: string, o?: CallOptions) => this.call(o, (f) => this.api.orchestra.tree.get({ query: { ws, bot }, ...f })),
    /** ask every worktree session of a bot for a report; it goes to main when all are in (or at the deadline) */
    sync: (req: Body<Api["orchestra"]["sync"]["post"]>, o?: CallOptions) => this.call(o, (f) => this.api.orchestra.sync.post(req, f)),
    syncState: (id: string, o?: CallOptions) => this.call(o, (f) => this.api.orchestra.sync({ id }).get(f)),
    /** a worktree session's answer to a sync */
    report: (syncId: string, req: Body<ReturnType<Api["orchestra"]["sync"]>["report"]["post"]>, o?: CallOptions) =>
      this.call(o, (f) => this.api.orchestra.sync({ id: syncId }).report.post(req, f)),
    /** a text to a bot's sessions (main, one session, all); replyTo says where the answers go */
    send: (req: Body<Api["orchestra"]["send"]["post"]>, o?: CallOptions) => this.call(o, (f) => this.api.orchestra.send.post(req, f)),
    /** an answer for a session, delivered as soon as it is free */
    reply: (req: Body<Api["orchestra"]["reply"]["post"]>, o?: CallOptions) => this.call(o, (f) => this.api.orchestra.reply.post(req, f)),
  };
}

// the server's own words from an error answer: { error: "..." }, else the status
function errorOf(data: unknown, status: number): string {
  const e = data && typeof data === "object" ? (data as { error?: unknown }).error : undefined;
  return typeof e === "string" ? e : `HTTP ${status}`;
}

/** a client for the server in $PURRBOT_URL (or the one named) */
export const purr = (options: PurrOptions = {}) => new Purr(options);
