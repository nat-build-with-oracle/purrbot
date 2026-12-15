#!/usr/bin/env bun
// purrbot-lite: a server that only runs turns (server/lite/server.ts). For when the full purrbot server is down and an
// oracle must still be asked:  bun bin/purrbot-lite.ts  then  PURRBOT_URL=http://127.0.0.1:4749 purrbot ask neo "..."
// Port: --port <n>, else PURRBOT_LITE_PORT, else 4749 (0 picks a free one). Always on 127.0.0.1: it runs claude as
// this user with no sign-in, so it is never served on another address.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { liteHandler } from "../server/lite/server";

const argv = process.argv.slice(2);
if (argv.includes("--help") || argv.includes("-h")) {
  console.log(`purrbot-lite: only GET /api/info and POST /api/turn, each turn a direct claude -p --resume in the folder

usage: purrbot-lite [--port <n>]      (default PURRBOT_LITE_PORT, else 4749; 0 = a free port)
then:  PURRBOT_URL=http://127.0.0.1:4749 purrbot ask <oracle|folder> "..."`);
  process.exit(0);
}
const i = argv.indexOf("--port");
const port = Number(i >= 0 ? argv[i + 1] : (process.env.PURRBOT_LITE_PORT ?? 4749));
if (!Number.isInteger(port) || port < 0 || port > 65535) {
  console.error(`purrbot-lite: bad port ${i >= 0 ? argv[i + 1] : process.env.PURRBOT_LITE_PORT}`);
  process.exit(2);
}
const version = (() => {
  try {
    return (JSON.parse(readFileSync(join(import.meta.dir, "..", "package.json"), "utf8")) as { version?: string }).version ?? "?";
  } catch {
    return "?";
  }
})();
// idleTimeout 0: a quiet turn (a long tool) must not be cut after Bun's default 10 s
const server = Bun.serve({ hostname: "127.0.0.1", port, idleTimeout: 0, fetch: liteHandler(version) });
console.log(`purrbot-lite ${version} on ${server.url.origin} (GET /api/info, POST /api/turn)`);
