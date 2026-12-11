// A route plugin from server/routes behind purrbot's real shell (pair gate, parsers, onError 422), called with
// app.handle(): no port, a throwaway data folder, the pair token as Bearer. Not a test file itself.
//
//   const h = await harness((purr) => sessionRoutes(purr), { sessionWriter: () => null })
//   const r = await h.call("POST", "/api/sessions/<uuid>/rename", { title: "x" })   // -> { status, body }
//
// `purr` is a stand-in for server/app.ts's object: give only what the routes under test read. Anything else throws
// when touched, so a test never reaches real state by accident.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Elysia } from "elysia";
import type { Purr } from "../../../server/app";

export type Called = { status: number; body: unknown; headers: Headers };

export async function harness(make: (purr: Purr) => Elysia<any, any, any, any, any, any, any>, fake: Partial<Record<keyof Purr, unknown>> = {}) {
  if (!process.env.PURRBOT_HARNESS_DIR) {
    process.env.PURRBOT_HARNESS_DIR = mkdtempSync(join(tmpdir(), "purr-routes-"));
    process.env.PURRBOT_DATA_DIR = join(process.env.PURRBOT_HARNESS_DIR, "config");
    // Claude Code's own store (sessions, transcripts) for the SDK calls a route makes: empty, never ~/.claude
    process.env.CLAUDE_CONFIG_DIR = join(process.env.PURRBOT_HARNESS_DIR, "claude");
  }
  const { shell } = await import("../../../server/http/http");
  const { pairToken } = await import("../../../server/http/pair");
  const token = pairToken();
  const purr = new Proxy(fake, {
    get(target, k) {
      if (k in target) return (target as Record<string | symbol, unknown>)[k];
      if (typeof k === "symbol" || k === "then") return undefined;
      throw new Error(`harness: the route touched purr.${String(k)}, which this test did not give`);
    },
  }) as unknown as Purr;
  const app = shell({ machine: "test", websocket: {} }).use(make(purr));
  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Called> => {
    const init: RequestInit = { method, headers: { authorization: `Bearer ${token}`, ...headers } };
    if (body !== undefined) {
      init.body = typeof body === "string" ? body : JSON.stringify(body);
      (init.headers as Record<string, string>)["content-type"] ??= "application/json";
    }
    const res = await app.handle(new Request(`http://127.0.0.1:4799${path}`, init));
    const text = await res.text();
    let parsed: unknown = text;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      /* not JSON: the text itself */
    }
    return { status: res.status, body: parsed, headers: res.headers };
  };
  return { app, call, token };
}

export const ID = "11111111-2222-3333-4444-555555555555";
