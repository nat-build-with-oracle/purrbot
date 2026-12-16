// GET /api/events: the bus as Server-Sent Events, behind the real shell (harness.ts). A user hears only their own sessions.
import { describe, expect, test } from "bun:test";
import { harness, ID } from "./harness";
import { eventFor, eventRoutes } from "../../../server/routes/events";
import { emit } from "../../../server/core/bus";
import type { Who } from "../../../server/http/users";

const user = (login: string): Who => ({ id: login, login, name: login, role: "user", how: "session" });
const admin: Who = { id: "local", login: "local", name: "This computer", role: "admin", how: "local" };

describe("/api/events", () => {
  test("streams hello, then each bus event as one data line", async () => {
    const h = await harness(() => eventRoutes());
    const ac = new AbortController();
    const res = await h.app.handle(new Request("http://127.0.0.1:4799/api/events", { headers: { authorization: `Bearer ${h.token}` }, signal: ac.signal }));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const reader = res.body!.getReader();
    const dec = new TextDecoder();
    let text = dec.decode((await reader.read()).value);
    expect(text).toContain('data: {"type":"hello"}');
    emit({ type: "sessions.changed", ids: [ID] });
    text = dec.decode((await reader.read()).value);
    expect(text).toBe(`data: ${JSON.stringify({ type: "sessions.changed", ids: [ID] })}\n\n`);
    ac.abort();
    await reader.cancel().catch(() => {});
  });

  test("a user hears their own sessions only, and no admin page's events", async () => {
    const { noteOwner } = await import("../../../server/sessions/origin");
    const MINE = "aaaaaaaa-2222-3333-4444-555555555555";
    noteOwner(MINE, "mai");
    const mai = user("mai");
    expect(eventFor({ type: "sessions.changed", ids: [MINE, ID] }, mai)).toEqual({ type: "sessions.changed", ids: [MINE] });
    expect(eventFor({ type: "sessions.changed", ids: [ID] }, mai)).toBeNull();
    expect(eventFor({ type: "working.changed", ids: [ID, MINE] }, mai)).toEqual({ type: "working.changed", ids: [MINE] });
    expect(eventFor({ type: "turn.ended", id: MINE }, mai)).toEqual({ type: "turn.ended", id: MINE });
    expect(eventFor({ type: "turn.started", id: ID }, mai)).toBeNull();
    for (const type of ["tasks.changed", "plugins.changed", "audit.changed"] as const) expect(eventFor({ type }, mai)).toBeNull();
    expect(eventFor({ type: "agents.changed", ids: [MINE] }, mai)).toBeNull();
    expect(eventFor({ type: "rooms.changed", room: "r1" }, mai)).toBeNull();
    // an admin hears everything as it is
    expect(eventFor({ type: "agents.changed", ids: [ID] }, admin)).toEqual({ type: "agents.changed", ids: [ID] });
  });
});
