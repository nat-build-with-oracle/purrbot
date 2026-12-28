// GET and POST /api/sessions/:id/ask against a pane that asks (fixtures/fake-herdr.ts stands in for herdr)
import { beforeAll, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { harness, ID, type Called } from "./harness";
import type { FakeQuestion } from "../../fixtures/fake-ask";

setDefaultTimeout(20_000);
const dir = realpathSync(mkdtempSync(join(tmpdir(), "purr-ask-routes-")));
const FRUIT: FakeQuestion = { text: "Which fruits do you like?", options: ["Apple", "Mango", "Durian"], several: true };
const COLOUR: FakeQuestion = { text: "Which colour do you like?", options: ["Red", "Green"] };
const ask = `/api/sessions/${ID}/ask`;
const optionsOf = (r: Called) => (r.body as { ask: { options: unknown[] } | null }).ask?.options;
const questionOf = (r: Called) => (r.body as { ask: { question: string[] } | null }).ask?.question.at(-1);

let h: Awaited<ReturnType<typeof harness>>;
let herdr: typeof import("../../../server/herdr/herdr");
/** what the pane shows, and what herdr calls it; the transcript ends with the model's question, or without one */
function pane(questions: FakeQuestion[], status = "done", open = true) {
  writeFileSync(join(dir, "ask.json"), JSON.stringify({ questions, status, session: ID, cwd: dir }));
  rmSync(join(dir, "log.jsonl"), { force: true });
  const projects = join(process.env.CLAUDE_CONFIG_DIR!, "projects", dir.replace(/[^A-Za-z0-9]/g, "-"));
  mkdirSync(projects, { recursive: true });
  const block = open ? { type: "tool_use", id: "t1", name: "AskUserQuestion" } : { type: "text", text: "thank you" };
  writeFileSync(join(projects, `${ID}.jsonl`), `${JSON.stringify({ type: "assistant", message: { id: "m1", content: [block] } })}\n`);
  herdr.invalidateHerdrCache();
}
const keys = () => readFileSync(join(dir, "log.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as { press?: string[]; type?: string });

beforeAll(async () => {
  writeFileSync(join(dir, "herdr"), `#!/bin/sh\nexec "${process.execPath}" "${join(import.meta.dir, "../../fixtures/fake-herdr.ts")}" "$@"\n`);
  chmodSync(join(dir, "herdr"), 0o755);
  process.env.FAKE_HERDR = dir;
  process.env.PATH = `${dir}:${process.env.PATH}`;
  const { sessionRoutes } = await import("../../../server/routes/sessions");
  h = await harness((purr) => sessionRoutes(purr));
  herdr = await import("../../../server/herdr/herdr");
});
beforeEach(() => pane([FRUIT, COLOUR]));

describe("/api/sessions/:id/ask", () => {
  test("a question with boxes is seen, though herdr calls its pane done", async () => {
    const r = await h.call("GET", ask);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      pane: "w1:p1",
      hsession: "demo",
      ask: {
        question: ["Ask · Test", "Which fruits do you like?"],
        options: [
          { n: 1, label: "Apple", sub: "about Apple", on: false },
          { n: 2, label: "Mango", sub: "about Mango", on: false },
          { n: 3, label: "Durian", sub: "about Durian", on: false },
          { n: 4, label: "Type something else", text: true, on: false },
        ],
        cursor: 1,
        sends: true,
      },
    });
    expect((await herdr.herdrAgentsAsync())[0]!.status).toBe("blocked");
    expect(herdr.herdrAgents(true)[0]!.status).toBe("blocked");
  });

  test("several answers and words of one's own go out in one call, and the next question comes", async () => {
    const r = await h.call("POST", ask, { several: [3, 1, 4], text: "Rambutan ครับ" });
    expect(r).toMatchObject({ status: 200, body: { did: "choose 1, 3, 4", label: "Apple, Durian, Type something else", pane: "w1:p1" } });
    expect(keys().some((k) => k.type === "Rambutan ครับ")).toBe(true);
    const next = await h.call("GET", ask);
    expect(questionOf(next)).toBe("Which colour do you like?");
    expect(optionsOf(next)).toEqual([{ n: 1, label: "Red", sub: "about Red" }, { n: 2, label: "Green", sub: "about Green" }, { n: 3, label: "Type something else", text: true }]);
  });

  test("an answer that does not fit is refused with the reason, and no key is pressed", async () => {
    expect(await h.call("POST", ask, { several: [7] })).toMatchObject({ status: 400, body: { error: "no choice 7 on this menu" } });
    expect(await h.call("POST", ask, {})).toMatchObject({ status: 400, body: { error: "no choice (none) on this menu" } });
    expect((await h.call("POST", ask, { several: [] })).status).toBe(422);
    expect(() => keys()).toThrow(); // no log: nothing was sent to the pane
  });

  test("a second answer at the same time is refused: it would be for the next question", async () => {
    const first = h.call("POST", ask, { several: [1] });
    while (!existsSync(join(dir, "log.jsonl"))) await Bun.sleep(5); // its first key is in the pane
    const [second, look] = await Promise.all([h.call("POST", ask, { several: [1] }), h.call("GET", ask)]);
    expect((await first).status).toBe(200);
    expect(second).toMatchObject({ status: 409, body: { error: "another answer to this menu is on its way" } });
    // who looks meanwhile sees what comes after it, not the menu half answered
    expect(questionOf(look)).toBe("Which colour do you like?");
    expect(keys().flatMap((k) => k.press ?? []).filter((k) => k === "Enter")).toHaveLength(1);
  });

  test("nothing waits: no menu, 409 for an answer, and herdr's own word for the pane", async () => {
    pane([], "idle", false);
    expect((await h.call("GET", ask)).body).toEqual({ ask: null });
    expect(await h.call("POST", ask, { choose: 1 })).toMatchObject({ status: 409, body: { error: "the pane is not waiting at a menu (anymore)" } });
    expect((await herdr.herdrAgentsAsync())[0]!.status).toBe("idle");
    // the transcript still ends with a question, but it is gone from the screen (the session was closed over it)
    pane([], "idle", true);
    expect((await herdr.herdrAgentsAsync())[0]!.status).toBe("idle");
  });

  test("Esc", async () => {
    expect((await h.call("POST", ask, { cancel: true })).body).toEqual({ did: "cancel", pane: "w1:p1" });
    expect(keys()).toEqual([{ press: ["esc"] }]);
  });
});
