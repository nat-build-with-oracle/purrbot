#!/usr/bin/env bun
// herdr for the ask routes' tests: one session "demo" with one Claude Code pane that asks questions (fake-ask.ts).
// $FAKE_HERDR is its folder: ask.json {questions, status, session, cwd}, and log.jsonl with every key and text it was
// sent, which it plays again at each call. A file and no server, because purrbot also calls herdr with spawnSync.
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { FakeAsk } from "./fake-ask";

const dir = process.env.FAKE_HERDR!;
const log = join(dir, "log.jsonl");
const it = JSON.parse(readFileSync(join(dir, "ask.json"), "utf8"));
const args = process.argv.slice(2).filter((a, i, all) => a !== "--session" && all[i - 1] !== "--session");
const [what, verb, pane, ...rest] = args;

if (what === "session") console.log("name status\ndemo running");
else if (what === "workspace") console.log(JSON.stringify({ result: { workspaces: [{ workspace_id: "w1", label: "demo-app" }] } }));
else if (what === "agent" && verb === "list")
  console.log(JSON.stringify({ result: { agents: [{ agent: "claude", agent_status: it.status, pane_id: "w1:p1", cwd: it.cwd, agent_session: { kind: "id", value: it.session } }] } }));
else if (what === "pane" && pane === "w1:p1") {
  if (verb === "send-keys") appendFileSync(log, JSON.stringify({ press: rest }) + "\n");
  else if (verb === "send-text") appendFileSync(log, JSON.stringify({ type: rest[0] }) + "\n");
  else if (verb === "read") {
    const ask = new FakeAsk(it.questions);
    for (const l of existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : []) {
      const done = JSON.parse(l) as { press?: string[]; type?: string };
      if (done.press) await ask.press(done.press);
      else await ask.type(done.type!);
    }
    console.log(await ask.screen());
  }
} else process.exit(1);
