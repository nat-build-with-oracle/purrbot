// The pairing gate: who reaches purrbot without pairing. Uses a throwaway pair token (its own PURRBOT_DATA_DIR), never the machine's.
import { beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

let gate: typeof import("../../../server/http/pair");
beforeAll(async () => {
  process.env.PURRBOT_DATA_DIR = mkdtempSync(join(tmpdir(), "purr-pair-"));
  process.env.PURRBOT_TAILNET_USERS = "owner@example.com";
  gate = await import("../../../server/http/pair");
});

const req = (path: string, headers: Record<string, string> = {}) => new Request(`http://127.0.0.1:4747${path}`, { headers });
const run = (r: Request, ip = "127.0.0.1") => gate.pairGate(r, new URL(r.url), ip);
const tunnel = { "cf-ray": "8f00000000000000-SIN", "cf-connecting-ip": "203.0.113.9", "x-forwarded-for": "203.0.113.9" };

describe("pairing gate", () => {
  test("this computer goes straight in", () => {
    expect(run(req("/api/sessions"))).toBeNull();
  });

  test("the tailnet owner through tailscale serve goes in without pairing", () => {
    expect(run(req("/api/sessions", { "x-forwarded-for": "198.51.100.5", "tailscale-user-login": "owner@example.com" }))).toBeNull();
  });

  test("a Cloudflare tunnel visitor is remote, even though cloudflared connects from 127.0.0.1", () => {
    expect(gate.viaCloudflare(req("/", tunnel))).toBe(true);
    expect(gate.isRemote(req("/", { "cf-ray": "x" }), "127.0.0.1")).toBe(true);
    expect(run(req("/api/sessions", tunnel))?.status).toBe(401);
  });

  test("a tunnel visitor claiming the owner's tailnet login still has to pair", () => {
    const r = run(req("/api/sessions", { ...tunnel, "tailscale-user-login": "owner@example.com" }));
    expect(r?.status).toBe(401);
  });

  test("a paired device goes in through the tunnel", () => {
    const token = gate.pairToken();
    expect(run(req("/api/sessions", { ...tunnel, cookie: `purrbot_pair=${encodeURIComponent(token)}` }))).toBeNull();
    expect(run(req("/api/sessions", { ...tunnel, authorization: `Bearer ${token}` }))).toBeNull();
    expect(run(req("/api/sessions", { ...tunnel, authorization: "Bearer wrong" }))?.status).toBe(401);
  });
});
