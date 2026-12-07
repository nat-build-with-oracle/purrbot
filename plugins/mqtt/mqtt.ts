// The MQTT plugin's protocol side: a QoS 0 MQTT 3.1.1 publisher in a few dozen lines (no dependency), and what it
// publishes about purrbot's sessions. index.ts wires it to purrbot.
//
//   <prefix>/status            online | offline (retained; offline is also the broker's last will)
//   <prefix>/summary           {"need":1,"working":2,"live":9,...}                 (retained, when it changes)
//   <prefix>/session/<id>      {"state":"need|work|idle","title":...,"bot":...}    (retained; cleared when the
//                                                                                   session leaves herdr)
//   <prefix>/event             {"type":"needs-you|working|done","session":...}     (as it happens)
//   <prefix>/test              Settings' "Send a test message"
//
// Publish only: purrbot takes no orders over MQTT. A local broker has no login (the machine is the trust boundary); a
// URL with a password is refused so none ends up in purrbot's config.

export type SessionState = { state: "need" | "work" | "idle"; title?: string; bot?: string; cwd?: string; pane?: string; hsession?: string };
export type MqttState = { state: "connecting" | "on" | "error" | "off"; url: string; prefix: string; error: string | null; sent: number; lastAt: number | null; retryIn: number | null };

// the fleet's local mosquitto (the canonical port in the mqtt-online skill)
export const DEFAULT_URL = "mqtt://127.0.0.1:1883";
export const defaultPrefix = (machine: string) => `purrbot/${machine}`;

// a broker URL as typed -> URL, or an error to show
export function brokerUrl(raw: string | undefined): URL {
  const u = new URL((raw ?? "").trim() || DEFAULT_URL);
  if (u.protocol !== "mqtt:" && u.protocol !== "mqtts:") throw new Error("the broker URL starts with mqtt:// or mqtts://");
  if (!u.hostname) throw new Error("the broker URL needs a host");
  if (u.username || u.password) throw new Error("no login in the broker URL: purrbot keeps no passwords in its config");
  return u;
}

// a topic prefix: plain levels, no wildcards, no empty level
export function cleanPrefix(raw: string | undefined, machine: string): string {
  const p = (raw ?? "").trim().replace(/^\/+|\/+$/g, "");
  if (!p) return defaultPrefix(machine);
  if (!/^[\w.-]+(\/[\w.-]+)*$/.test(p) || p.length > 80) throw new Error("the topic prefix is plain words split by /, no + or #");
  return p;
}

// the command that shows everything published, for Settings
export function subCommand(url: URL, prefix: string): string {
  const tls = url.protocol === "mqtts:";
  return `mosquitto_sub -h ${url.hostname} -p ${Number(url.port) || (tls ? 8883 : 1883)}${tls ? " --tls-use-os-certs" : ""} -t '${prefix}/#' -v`;
}

// ── MQTT 3.1.1 packets (only what a QoS 0 publisher needs) ──────────────────────────────────────────────────────────
const te = new TextEncoder();
const utf8 = (s: string) => {
  const b = te.encode(s);
  const out = new Uint8Array(2 + b.length);
  out[0] = b.length >> 8;
  out[1] = b.length & 255;
  out.set(b, 2);
  return out;
};
export function remainingLength(n: number): number[] {
  const out: number[] = [];
  do {
    let d = n % 128;
    n = Math.floor(n / 128);
    if (n > 0) d |= 128;
    out.push(d);
  } while (n > 0);
  return out;
}
function packet(first: number, parts: Uint8Array[]): Uint8Array {
  const len = parts.reduce((a, b) => a + b.length, 0);
  const head = [first, ...remainingLength(len)];
  const out = new Uint8Array(head.length + len);
  out.set(head, 0);
  let o = head.length;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
export function connectPacket(clientId: string, keepalive: number, will?: { topic: string; payload: string; retain: boolean }): Uint8Array {
  let flags = 0x02; // clean session
  if (will) flags |= 0x04 | (will.retain ? 0x20 : 0);
  const head = new Uint8Array([0, 4, 0x4d, 0x51, 0x54, 0x54, 4, flags, keepalive >> 8, keepalive & 255]);
  return packet(0x10, will ? [head, utf8(clientId), utf8(will.topic), utf8(will.payload)] : [head, utf8(clientId)]);
}
export const publishPacket = (topic: string, payload: string, retain = false) => packet(0x30 | (retain ? 1 : 0), [utf8(topic), te.encode(payload)]);
const PINGREQ = new Uint8Array([0xc0, 0]);
const DISCONNECT = new Uint8Array([0xe0, 0]);

// ── what is published ────────────────────────────────────────────────────────────────────────────────────────────────
export function summaryOf(map: Map<string, SessionState>, machine: string) {
  let need = 0, working = 0;
  for (const s of map.values()) {
    if (s.state === "need") need++;
    else if (s.state === "work") working++;
  }
  return { need, working, live: map.size, machine };
}

// the event a change of state is worth, if any: asks you, starts working, finishes
export function eventOf(before: SessionState["state"] | undefined, after: SessionState["state"] | undefined): "needs-you" | "working" | "done" | null {
  if (after === "need" && before !== "need") return "needs-you";
  if (after === "work" && before !== "work" && before !== "need") return "working";
  if (before === "work" && (after === "idle" || after === undefined)) return "done";
  return null;
}

// ── the link to the broker ───────────────────────────────────────────────────────────────────────────────────────────
type Sock = Awaited<ReturnType<typeof Bun.connect>>;
export type LinkOptions = {
  url: URL;
  prefix: string;
  machine: string;
  snapshot: () => Promise<Map<string, SessionState>>; // what every live session is doing now
  onChange?: (s: MqttState) => void;
  every?: number; // ms between snapshots (5 s)
};

export class MqttLink {
  private sock: Sock | null = null;
  private ready = false;
  private stopped = false;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private ping: ReturnType<typeof setInterval> | null = null;
  private tick: ReturnType<typeof setInterval> | null = null;
  private backoff = 2000;
  private refused: string | null = null; // why the broker said no, kept for the close that follows
  private last = new Map<string, string>(); // session id -> the JSON last published for it
  private lastSummary = "";
  private st: MqttState;

  constructor(private o: LinkOptions) {
    this.st = { state: "connecting", url: o.url.toString(), prefix: o.prefix, error: null, sent: 0, lastAt: null, retryIn: null };
  }

  state = (): MqttState => ({ ...this.st });

  private set(patch: Partial<MqttState>) {
    this.st = { ...this.st, ...patch };
    this.o.onChange?.(this.state());
  }

  start() {
    void this.open();
    this.tick = setInterval(() => void this.publishNow(), this.o.every ?? 5000);
  }

  private send(topic: string, payload: string, retain = false) {
    if (!this.sock || !this.ready) return false;
    this.sock.write(publishPacket(topic, payload, retain));
    this.st.sent++;
    this.st.lastAt = Date.now();
    return true;
  }

  private async open() {
    if (this.stopped) return;
    const { url, prefix, machine } = this.o;
    this.set({ state: "connecting", error: null, retryIn: null });
    const tls = url.protocol === "mqtts:";
    let buf = new Uint8Array(0);
    try {
      this.sock = await Bun.connect({
        hostname: url.hostname,
        port: Number(url.port) || (tls ? 8883 : 1883),
        tls,
        socket: {
          open: (s) => {
            s.write(connectPacket(`purrbot-${machine}-${process.pid}`.slice(0, 23), 30, { topic: `${prefix}/status`, payload: "offline", retain: true }));
          },
          data: (_s, data) => {
            const next = new Uint8Array(buf.length + data.length);
            next.set(buf, 0);
            next.set(data, buf.length);
            buf = next;
            // CONNACK (0x20 0x02 <flags> <code>); PINGRESP and anything else is read and dropped
            while (buf.length >= 2) {
              let len = 0, mul = 1, i = 1;
              for (; i < buf.length; i++) {
                len += (buf[i] & 127) * mul;
                mul *= 128;
                if (!(buf[i] & 128)) break;
              }
              if (i >= buf.length || buf.length < i + 1 + len) break;
              if (buf[0] >> 4 === 2) {
                const code = buf[i + 2];
                if (code === 0) this.connected();
                else this.fail(`the broker refused the connection (code ${code})`);
              }
              buf = buf.slice(i + 1 + len);
            }
          },
          close: () => this.dropped("the broker closed the connection"),
          error: (_s, e) => this.dropped(e.message),
          connectError: (_s, e) => this.dropped(e.message),
        },
      });
    } catch (e) {
      this.dropped((e as Error).message);
    }
  }

  private connected() {
    this.ready = true;
    this.backoff = 2000;
    this.ping ??= setInterval(() => this.sock?.write(PINGREQ), 25_000);
    this.send(`${this.o.prefix}/status`, "online", true);
    this.set({ state: "on", error: null, retryIn: null });
    // the broker may be new or have lost its retained messages: say everything again
    this.last = new Map();
    this.lastSummary = "";
    void this.publishNow();
  }

  private fail(msg: string) {
    this.refused = msg;
    this.sock?.end();
  }

  private dropped(msg: string) {
    const was = this.sock;
    this.sock = null;
    this.ready = false;
    if (this.ping) clearInterval(this.ping);
    this.ping = null;
    was?.end();
    // one failure, one retry: a refused connection is reported twice (connectError, then close)
    if (this.stopped || this.retry) return;
    const error = this.refused ?? (/ECONNREFUSED|connection refused|failed to connect/i.test(msg) ? `no broker answers at ${this.st.url} (is mosquitto running?)` : msg);
    this.refused = null;
    const wait = this.backoff;
    this.retry = setTimeout(() => {
      this.retry = null;
      void this.open();
    }, wait);
    this.backoff = Math.min(this.backoff * 2, 30_000);
    this.set({ state: "error", error, retryIn: wait });
  }

  async publishNow() {
    if (!this.ready) return;
    const { prefix, machine } = this.o;
    let map: Map<string, SessionState>;
    try {
      map = await this.o.snapshot();
    } catch {
      return;
    }
    const at = Date.now();
    for (const [id, s] of map) {
      const body = JSON.stringify(s);
      const prev = this.last.get(id);
      if (prev === body) continue;
      const before = prev ? (JSON.parse(prev) as SessionState).state : undefined;
      this.send(`${prefix}/session/${id}`, JSON.stringify({ ...s, at, machine }), true);
      const ev = eventOf(before, s.state);
      if (ev) this.send(`${prefix}/event`, JSON.stringify({ type: ev, session: id, state: s.state, from: before ?? null, title: s.title, bot: s.bot, at, machine }));
      this.last.set(id, body);
    }
    for (const [id, prev] of this.last) {
      if (map.has(id)) continue;
      // an empty retained message removes the retained one: a session that left herdr leaves the broker too
      this.send(`${prefix}/session/${id}`, "", true);
      const before = (JSON.parse(prev) as SessionState).state;
      const ev = eventOf(before, undefined);
      if (ev) this.send(`${prefix}/event`, JSON.stringify({ type: ev, session: id, state: null, from: before, at, machine }));
      this.last.delete(id);
    }
    const summary = JSON.stringify(summaryOf(map, machine));
    if (summary !== this.lastSummary) {
      this.send(`${prefix}/summary`, JSON.stringify({ ...JSON.parse(summary), at }), true);
      this.lastSummary = summary;
    }
    this.o.onChange?.(this.state());
  }

  // Settings' "Send a test message": <prefix>/test, so a mosquitto_sub on <prefix>/# shows it at once
  test(): string {
    if (!this.ready) throw new Error(this.st.error ?? "not connected to the broker yet");
    const topic = `${this.o.prefix}/test`;
    this.send(topic, JSON.stringify({ hello: "from purrbot", machine: this.o.machine, at: Date.now() }));
    return `sent to ${topic}`;
  }

  // let go: "offline" on the status topic, a clean DISCONNECT (so the last will is not published), and no retries
  stop() {
    this.stopped = true;
    if (this.retry) clearTimeout(this.retry);
    if (this.tick) clearInterval(this.tick);
    if (this.ping) clearInterval(this.ping);
    this.retry = this.tick = this.ping = null;
    if (this.sock && this.ready) {
      this.sock.write(publishPacket(`${this.o.prefix}/status`, "offline", true));
      this.sock.write(DISCONNECT);
    }
    this.sock?.end();
    this.sock = null;
    this.ready = false;
    this.st = { ...this.st, state: "off", error: null, retryIn: null };
  }
}
