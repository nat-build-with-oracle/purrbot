// Timings (#146): every timed turn of the proof log, newest first, with wait / wake / work / cost each. The role rule
// (roles.ts) cuts a user's answer to their own sessions' turns; `purrbot timings` and the Proof page sum them up per
// oracle (sessions/timings.ts timingStats).
import { Elysia, t } from "elysia";
import { parsers } from "../http/http";
import { readTimings } from "../sessions/timings";
import { commonModels } from "../models/common";
import { chatModels, Timing } from "../models/chat";

export const timingRoutes = new Elysia({ name: "purr/timings", prefix: "/api", tags: ["Chat"] })
  .use(parsers)
  .model({ ...commonModels, ...chatModels })
  .get(
    "/timings",
    {
      query: t.Object({
        since: t.Optional(t.Number({ description: "only turns that ended at or after this time (ms since epoch)", examples: [1765800000000] })),
        oracle: t.Optional(t.String({ description: "only folders whose name holds this text", examples: ["lisa"] })),
        limit: t.Optional(t.Number({ description: "newest turns to answer (default 500)", examples: [100] })),
      }),
      response: { 200: t.Array(Timing) },
      detail: {
        summary: "Read every turn's timings",
        description:
          "The turns the proof log has an end row for (#146), newest first: when each was queued (the caller's queuedAt), started, first answered and ended, so wait, wake, work and total in ms, and cost, tokens, ok and the error kind. Joined across hops by trace. Read by `purrbot timings` and the Proof page.",
      },
    },
    ({ query }) => readTimings({ since: query.since, oracle: query.oracle, limit: query.limit ?? 500 }),
  );
