// Warm pool: keep a session's `claude` process alive for a while after a turn, so the next turn skips the boot.
// Like OpenBot's IdleThreadPool (catlabbot src/backend/claude-client.ts: release after 5 min idle, few idle kept):
// the prompt is a message queue (streaming input), each turn pushes one user message and reads until `result`,
// then the process is parked. Parked longer than WARM_MS, or more than IDLE_LIMIT parked, it is closed; the next
// turn starts it again with resume. Engine "oneshot" skips all of this (one process per turn).
import { query, type Options, type Query, type SDKMessage, type SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";

export const WARM_MS = Number(process.env.PURRBOT_WARM_MS) || 5 * 60_000; // env override for tests only
export const IDLE_LIMIT = 3;
export const STALE_SLACK_MS = 3000; // the parked process's own last lines can land a moment after it parked

class MsgQueue implements AsyncIterable<SDKUserMessage> {
  #items: SDKUserMessage[] = [];
  #wait: ((r: IteratorResult<SDKUserMessage>) => void) | null = null;
  #ended = false;
  push(m: SDKUserMessage) {
    if (this.#wait) {
      const w = this.#wait;
      this.#wait = null;
      w({ value: m, done: false });
    } else this.#items.push(m);
  }
  end() {
    this.#ended = true;
    if (this.#wait) this.#wait({ value: undefined as never, done: true });
  }
  [Symbol.asyncIterator](): AsyncIterator<SDKUserMessage> {
    return {
      next: () =>
        this.#items.length
          ? Promise.resolve({ value: this.#items.shift()!, done: false })
          : this.#ended
            ? Promise.resolve({ value: undefined as never, done: true })
            : new Promise((r) => (this.#wait = r)),
    };
  }
}

type CanUse = NonNullable<Options["canUseTool"]>;

/**
 * canUseTool only where it can be called. In bypassPermissions every tool call passes before the callback is consulted,
 * and the SDK says so on every query it starts with one (CLAUDE_SDK_CAN_USE_TOOL_SHADOWED): a warning line per turn
 * in the server's pane (m5, 2026-12-10). Nothing changes for the turn: the callback was never called there.
 */
export const approvalHook = <T>(permissionMode: unknown, canUseTool: T): { canUseTool?: T } => (permissionMode === "bypassPermissions" ? {} : { canUseTool });
export type Warm = {
  key: string; // what the process was started with (folder, permission, auth, prompt append...), the model apart
  model: string; // the model it was started with ("" = none named); actual: the one its init reported
  actual: string;
  session: string | null; // known after the first init
  q: Query;
  it: AsyncIterator<SDKMessage>;
  input: MsgQueue;
  abort: AbortController;
  busy: boolean;
  turns: number;
  started: number;
  lastUsed: number;
  timer: ReturnType<typeof setTimeout> | null;
  hooks: { canUseTool: CanUse | null; stderr: ((s: string) => void) | null }; // the current turn's handlers
};

const pool = new Map<string, Warm>(); // by session id
let onEvent: (kind: string, session: string | null, data: unknown) => void = () => {};
export const poolLog = (f: typeof onEvent) => (onEvent = f);

// a parked process for this session started the same way, or null (a different start closes the old one).
// writtenAt: when the session's transcript was last written. Written after the process was parked means another
// process (a herdr pane woken and put back to sleep, a terminal) added turns this one never saw: reusing it would
// answer from a stale copy and append beside them (engine test 2026-12-11: woken solis got CHARLIE in its pane, the
// parked process still knew only ALPHA and BRAVO).
/** can a parked process take a turn that asks for this model? No model named (a resume that keeps the session's own
 *  model) fits any process of that session; a named one fits the process started with it, or running it. Before this,
 *  the model sat in the key: a new session's first turn names startModel(), its resume names none, so every second turn
 *  closed the warm process ("started differently") and started cold (engine bench 2026-12-11). Pure. */
export const modelFits = (want: string, w: { model: string; actual: string }) => !want || want === w.model || want === w.actual;
export const writtenSince = (parkedAt: number, writtenAt?: number | null) => Boolean(writtenAt && writtenAt > parkedAt + STALE_SLACK_MS);
export function takeWarm(session: string | undefined | null, key: string, writtenAt?: number | null, model = ""): Warm | null {
  if (!session) return null;
  const w = pool.get(session);
  if (!w || w.busy) return null;
  if (writtenSince(w.lastUsed, writtenAt)) {
    closeWarm(w, "the transcript was written by another process since");
    return null;
  }
  if (w.key !== key || !modelFits(model, w)) {
    closeWarm(w, "started differently (model, permission, credentials or prompt changed)");
    return null;
  }
  if (w.timer) clearTimeout(w.timer);
  w.timer = null;
  w.busy = true;
  return w;
}

export function openWarm(key: string, options: Options, model = ""): Warm {
  const input = new MsgQueue();
  const abort = new AbortController();
  const w = {} as Warm;
  const q = query({
    prompt: input,
    options: {
      ...options,
      abortController: abort,
      ...approvalHook<CanUse>(options.permissionMode, (name, inp, opts) => (w.hooks.canUseTool ? w.hooks.canUseTool(name, inp, opts) : Promise.resolve({ behavior: "allow" as const, updatedInput: inp }))),
      stderr: (s) => w.hooks.stderr?.(s),
    },
  });
  Object.assign(w, { key, model, actual: "", session: null, q, it: q[Symbol.asyncIterator](), input, abort, busy: true, turns: 0, started: Date.now(), lastUsed: Date.now(), timer: null, hooks: { canUseTool: null, stderr: null } });
  return w;
}

// one turn on a warm process: push the user message, yield everything up to and including `result`
export async function* warmTurn(w: Warm, message: SDKUserMessage): AsyncGenerator<SDKMessage> {
  w.input.push(message);
  w.turns++;
  while (true) {
    const r = await w.it.next();
    if (r.done) {
      closeWarm(w, "process ended");
      return;
    }
    const m = r.value;
    if (m.type === "system" && m.subtype === "init" && !w.session) {
      w.session = m.session_id;
      w.actual = m.model ?? "";
      const old = pool.get(m.session_id);
      if (old && old !== w) closeWarm(old, "replaced");
      pool.set(m.session_id, w);
    }
    yield m;
    if (m.type === "result") return;
  }
}

// the turn is over: park it, close it after WARM_MS, and keep at most IDLE_LIMIT parked
export function parkWarm(w: Warm) {
  w.busy = false;
  w.lastUsed = Date.now();
  w.hooks = { canUseTool: null, stderr: null };
  if (!w.session || !pool.has(w.session)) return closeWarm(w, "no session");
  w.timer = setTimeout(() => closeWarm(w, `idle ${WARM_MS >= 60000 ? `${Math.round(WARM_MS / 60000)} min` : `${Math.round(WARM_MS / 1000)} s`}`), WARM_MS);
  const parked = [...pool.values()].filter((x) => !x.busy).sort((a, b) => a.lastUsed - b.lastUsed);
  for (const x of parked.slice(0, Math.max(0, parked.length - IDLE_LIMIT))) closeWarm(x, `more than ${IDLE_LIMIT} parked`);
  onEvent("pool.park", w.session, { turns: w.turns, parked: Math.min(parked.length, IDLE_LIMIT) });
}

export function closeWarm(w: Warm, why: string) {
  if (w.timer) clearTimeout(w.timer);
  w.timer = null;
  if (w.session && pool.get(w.session) === w) pool.delete(w.session);
  try {
    w.input.end();
    w.q.close();
  } catch {}
  try {
    w.abort.abort();
  } catch {}
  onEvent("pool.close", w.session, { why, turns: w.turns, aliveMs: Date.now() - w.started });
}

// another writer wants the session (a terminal, herdr, a different server): let go of a parked process first
export function releaseWarm(session: string, why: string) {
  const w = pool.get(session);
  if (w && !w.busy) closeWarm(w, why);
}
export const isWarm = (session: string) => pool.has(session);
export function poolStatus() {
  return [...pool.values()].map((w) => ({
    session: w.session,
    busy: w.busy,
    turns: w.turns,
    aliveSec: Math.round((Date.now() - w.started) / 1000),
    idleSec: w.busy ? 0 : Math.round((Date.now() - w.lastUsed) / 1000),
    closesInSec: w.busy ? null : Math.max(0, Math.round((w.lastUsed + WARM_MS - Date.now()) / 1000)),
  }));
}
