// The Cloudflare tunnel plugin's cloudflared side. cloudflared runs as this plugin's child and dies with it.
//
//  - Quick (no Cloudflare account): `cloudflared tunnel --url http://127.0.0.1:<port>`, a new random
//    https://<words>.trycloudflare.com address each time it starts.
//  - Your own tunnel: a tunnel token (from the Cloudflare dashboard, kept in pass) and the hostname routed to it there.
//    The token reaches cloudflared as TUNNEL_TOKEN in its environment, never on its command line, and never in the log.
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export type TunnelState = {
  state: "starting" | "on" | "error" | "off";
  mode: "quick" | "token";
  url: string | null; // the public address, once there is one
  since: number | null; // when it went on (ms)
  error: string | null;
};

// CLOUDFLARED_BIN: another cloudflared (the tests use a stand-in that opens nothing)
export function cloudflaredBin(env: Record<string, string | undefined> = process.env): string | null {
  if (env.CLOUDFLARED_BIN) return existsSync(env.CLOUDFLARED_BIN) ? env.CLOUDFLARED_BIN : null;
  return Bun.which("cloudflared") ?? ["/opt/homebrew/bin/cloudflared", "/usr/local/bin/cloudflared", join(homedir(), ".local", "bin", "cloudflared")].find((p) => existsSync(p)) ?? null;
}

// the address in cloudflared's output: a quick tunnel prints it in a box on stderr
export function quickUrl(text: string): string | null {
  return text.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com\b/)?.[0] ?? null;
}

// a hostname as typed (with or without https://) -> "https://host", or null when it is not one
export function hostUrl(h: string | undefined): string | null {
  const host = (h ?? "").trim().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  return /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i.test(host) ? `https://${host.toLowerCase()}` : null;
}

// anything shaped like a tunnel token is cut from what is logged (cloudflared does not print it; this is the belt)
export const redact = (line: string) => line.replace(/eyJ[A-Za-z0-9_-]{20,}/g, "<token>");

export type TunnelOptions = {
  port: number; // purrbot's port on 127.0.0.1
  token?: string; // your own tunnel; none = a quick tunnel
  hostname?: string; // your own tunnel's public hostname
  bin?: string | null;
  onChange?: (s: TunnelState) => void;
  log?: (line: string) => void;
};

export class Tunnel {
  private child: ReturnType<typeof Bun.spawn> | null = null;
  private stopping = false;
  private st: TunnelState;
  private tail: string[] = [];

  constructor(private o: TunnelOptions) {
    this.st = { state: "off", mode: o.token ? "token" : "quick", url: null, since: null, error: null };
  }

  state = (): TunnelState => ({ ...this.st });

  private set(patch: Partial<TunnelState>) {
    this.st = { ...this.st, ...patch };
    this.o.onChange?.(this.state());
  }

  start() {
    if (this.child) return;
    const mode = this.o.token ? "token" : "quick";
    const bin = this.o.bin === undefined ? cloudflaredBin() : this.o.bin;
    if (!bin) return this.set({ state: "error", mode, error: "cloudflared is not installed on this machine (brew install cloudflared)" });
    if (mode === "token" && !hostUrl(this.o.hostname)) return this.set({ state: "error", mode, error: "your own tunnel needs its hostname (the one routed to it in Cloudflare)" });
    const env: Record<string, string> = {};
    for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !k.startsWith("PURRBOT_SECRET_")) env[k] = v;
    const args = mode === "token" ? ["tunnel", "--no-autoupdate", "run"] : ["tunnel", "--no-autoupdate", "--url", `http://127.0.0.1:${this.o.port}`];
    if (mode === "token") env.TUNNEL_TOKEN = this.o.token!;
    this.stopping = false;
    this.tail = [];
    this.set({ state: "starting", mode, url: mode === "token" ? hostUrl(this.o.hostname) : null, since: null, error: null });
    const p = Bun.spawn([bin, ...args], { env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
    this.child = p;
    const onText = (t: string) => {
      for (const raw of t.split("\n")) {
        const line = redact(raw).trim();
        if (!line) continue;
        this.tail.push(line.slice(0, 300));
        if (this.tail.length > 20) this.tail.shift();
        this.o.log?.(line);
      }
      const u = mode === "quick" ? quickUrl(t) : null;
      // a quick tunnel is up once it has its address; your own tunnel once cloudflared says a connection is registered
      if (this.st.state === "starting" && (u || /Registered tunnel connection/i.test(t))) this.set({ state: "on", url: u ?? this.st.url, since: Date.now() });
    };
    void pump(p.stderr as ReadableStream<Uint8Array>, onText);
    void pump(p.stdout as ReadableStream<Uint8Array>, onText);
    void p.exited.then((code) => {
      if (this.child !== p) return;
      this.child = null;
      if (this.stopping) this.set({ state: "off", url: null, since: null, error: null });
      else this.set({ state: "error", url: null, since: null, error: `cloudflared stopped (exit ${code}): ${this.tail.at(-1) ?? "no output"}` });
    });
  }

  async stop() {
    const p = this.child;
    if (!p) return this.set({ state: "off", url: null, since: null, error: null });
    this.stopping = true;
    p.kill("SIGTERM");
    const hard = setTimeout(() => p.kill("SIGKILL"), 3000);
    await p.exited;
    clearTimeout(hard);
  }

  // a quick tunnel's address is new each start: a new one, and the old one stops working
  async renew(): Promise<string> {
    if (this.st.mode !== "quick") throw new Error("your own tunnel keeps its hostname; a new address is for quick tunnels");
    await this.stop();
    this.start();
    return "asked Cloudflare for a new address";
  }
}

async function pump(stream: ReadableStream<Uint8Array> | null, onText: (t: string) => void) {
  if (!stream) return;
  const dec = new TextDecoder();
  for await (const chunk of stream) onText(dec.decode(chunk, { stream: true }));
}
