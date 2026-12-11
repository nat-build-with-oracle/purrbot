// Eden treaty against purrbot's shell + a real route plugin (server/routes/system.ts), no port: the typed client the
// web and sdk use gets the server's answer and its type. The 403 from the shell is a typed `{ error }` too.
import { beforeAll, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { treaty } from "@elysia/eden";
import type { Purr } from "../../../server/app";

const make = async () => {
  const { shell } = await import("../../../server/http/http");
  const { systemRoutes } = await import("../../../server/routes/system");
  // only what /api/working reads; the rest of Purr is never touched by this route
  const purr = { working: () => ["11111111-2222-3333-4444-555555555555"] } as unknown as Purr;
  return shell({ machine: "test", websocket: {} }).use(systemRoutes(purr));
};
let client: ReturnType<typeof treaty<Awaited<ReturnType<typeof make>>>>;
let token = "";
beforeAll(async () => {
  process.env.PURRBOT_DATA_DIR = mkdtempSync(join(tmpdir(), "purr-eden-"));
  token = (await import("../../../server/http/pair")).pairToken();
  client = treaty(await make(), { headers: { authorization: `Bearer ${token}` } });
});

test("a typed call: /api/working answers string[]", async () => {
  const { data, error } = await client.api.working.get();
  expect(error).toBeNull();
  const ids: string[] = data!;
  expect(ids).toEqual(["11111111-2222-3333-4444-555555555555"]);
});

test("a page from another site gets the shell's typed 403 { error }", async () => {
  const { data, error } = await client.api.working.get({ headers: { origin: "https://evil.example" } });
  expect(data).toBeNull();
  expect(error?.status).toBe(403);
  expect(error?.value).toEqual({ error: "origin not allowed" });
});
