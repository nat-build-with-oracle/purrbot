import { afterAll, describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hostUrl, quickUrl, redact, Tunnel, type TunnelState } from "./tunnel";

describe("reading cloudflared", () => {
  test("the quick tunnel's address out of its banner", () => {
    const banner = "2026-12-07T09:00:00Z INF |  https://brave-cat-hat-moon.trycloudflare.com                                |";
    expect(quickUrl(banner)).toBe("https://brave-cat-hat-moon.trycloudflare.com");
    expect(quickUrl("INF Requesting new quick Tunnel on trycloudflare.com...")).toBeNull();
  });

  test("hostnames as typed", () => {
    expect(hostUrl("purr.example.com")).toBe("https://purr.example.com");
    expect(hostUrl("https://Purr.Example.com/x")).toBe("https://purr.example.com");
    expect(hostUrl("localhost")).toBeNull();
    expect(hostUrl("")).toBeNull();
  });

  test("a token never reaches the log", () => {
    expect(redact("token eyJhIjoiYmMiLCJ0IjoiZGVmZ2hpamtsbW5vcCJ9 here")).toBe("token <token> here");
  });
});

// A stand-in for cloudflared that opens nothing: it prints what the real one prints and waits to be stopped.
const dir = mkdtempSync(join(tmpdir(), "purr-tunnel-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const fake = (name: string, body: string) => {
  const p = join(dir, name);
  writeFileSync(p, `#!/bin/sh\n${body}\nexec sleep 600\n`);
  chmodSync(p, 0o755);
  return p;
};
const until = async (t: Tunnel, state: TunnelState["state"]) => {
  for (let i = 0; i < 60 && t.state().state !== state; i++) await Bun.sleep(50);
  return t.state();
};

describe("running cloudflared", () => {
  test("quick: on with its address, a new one on renew, off when stopped", async () => {
    const bin = fake("quick", `echo "INF |  https://first-try-$$.trycloudflare.com  |" >&2`);
    const t = new Tunnel({ port: 4791, bin });
    t.start();
    const on = await until(t, "on");
    expect(on.mode).toBe("quick");
    expect(on.url).toMatch(/^https:\/\/first-try-\d+\.trycloudflare\.com$/);
    expect(await t.renew()).toContain("new address");
    const again = await until(t, "on");
    expect(again.url).not.toBe(on.url); // a new process, so a new address
    await t.stop();
    expect(t.state()).toMatchObject({ state: "off", url: null });
  });

  test("your own tunnel: the token goes in the environment, never on the command line or in the log", async () => {
    const lines: string[] = [];
    const bin = fake("token", `echo "args: $*" >&2\necho "token-length=\${#TUNNEL_TOKEN}" >&2\necho "INF Registered tunnel connection connIndex=0" >&2`);
    const token = "eyJhIjoiYWNjb3VudCIsInQiOiJ0dW5uZWwiLCJzIjoic2VjcmV0In0";
    const t = new Tunnel({ port: 4791, bin, token, hostname: "purr.example.com", log: (l) => lines.push(l) });
    t.start();
    const on = await until(t, "on");
    await t.stop();
    expect(on).toMatchObject({ state: "on", mode: "token", url: "https://purr.example.com" });
    expect(lines).toContain("args: tunnel --no-autoupdate run");
    expect(lines).toContain(`token-length=${token.length}`);
    expect(lines.join("\n")).not.toContain(token);
    await expect(t.renew()).rejects.toThrow(/quick tunnels/);
  });

  test("errors say what to do", async () => {
    const none = new Tunnel({ port: 4791, bin: null });
    none.start();
    expect(none.state().error).toContain("brew install cloudflared");
    const nohost = new Tunnel({ port: 4791, bin: fake("x", ""), token: "t" });
    nohost.start();
    expect(nohost.state().error).toContain("needs its hostname");
    // cloudflared quits on its own (a bad token, say): the last thing it said is the error
    const quits = join(dir, "quits");
    writeFileSync(quits, `#!/bin/sh\necho "ERR Provided Tunnel token is not valid" >&2\nexit 1\n`);
    chmodSync(quits, 0o755);
    const bad = new Tunnel({ port: 4791, bin: quits, token: "t", hostname: "purr.example.com" });
    bad.start();
    const s = await until(bad, "error");
    expect(s.error).toBe("cloudflared stopped (exit 1): ERR Provided Tunnel token is not valid");
  });
});
