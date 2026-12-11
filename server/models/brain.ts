// A folder's brain (server/core/brain.ts, maw brain): status, overview, graph, one memory, search hits, a build's result.
// Most values come from maw brain's own files (.brain/*.json), so the shapes are generous: Optional and Nullable
// wherever maw brain may leave a value out or write null.
import { t, type UnwrapSchema } from "elysia";

const num = (description?: string) => t.Optional(t.Nullable(t.Number(description ? { description } : {})));

export const BrainStatus = t.Object(
  {
    here: t.Optional(t.Boolean({ description: "the folder exists on this machine" })),
    project: t.Boolean({ description: ".brain/brain.json is there" }),
    built: t.Boolean(),
    on: t.Boolean({ description: "built, and recall not turned off in .purrbot/bot.json" }),
    points: t.Optional(t.Number({ description: "memories in the last build", examples: [412] })),
    builtAt: t.Optional(t.String({ description: "maw brain's own time text of the last build", examples: ["2026-12-01T09:30:00+0700"] })),
    seconds: t.Optional(t.Number({ description: "the last build's total seconds" })),
    port: t.Optional(t.Number({ description: "maw brain serve's port" })),
  },
  { description: "Is this folder's ψ/ searchable by meaning, and is recall on for chat." },
);
export type BrainStatus = UnwrapSchema<typeof BrainStatus>;

export const BrainInfo = t.Object(
  {
    ...BrainStatus.properties,
    pending: t.Optional(t.Number({ description: "notes written or changed since the last build" })),
    newest: t.Optional(t.String({ description: "the newest such note, <input>/<path>.md", examples: ["ψ/memory/learnings/today.md"] })),
  },
  { description: "A brain's status, plus the notes a rebuild would add (only when it was built)." },
);
export type BrainInfo = UnwrapSchema<typeof BrainInfo>;

export const BrainBuilt = t.Object(
  { ...BrainStatus.properties, log: t.Array(t.String(), { description: "the build's summary lines" }) },
  { description: "The brain after a build." },
);
export type BrainBuilt = UnwrapSchema<typeof BrainBuilt>;

// .brain/insight.json counts, as maw brain writes them (embed_rate is null when nothing was embedded this build)
const BrainCounts = t.Object({
  points: num(),
  rooms: num(),
  servers: num(),
  messages: num(),
  links_unique: num("links by meaning, each counted once"),
  embedded_now: num(),
  embed_seconds: num(),
  embed_rate: num(),
  umap_seconds: num(),
  total_seconds: num(),
});
export const BrainOverview = t.Object(
  {
    inputs: t.Optional(t.Array(t.String(), { examples: [["ψ"]] })),
    model: t.Optional(t.Nullable(t.String({ description: "the embedding model" }))),
    counts: t.Optional(t.Nullable(BrainCounts)),
    firstDay: t.Optional(t.Nullable(t.String())),
    lastDay: t.Optional(t.Nullable(t.String())),
    activeDays: num(),
    sameRoom: num("share of links that stay inside one room"),
    randomSameRoom: num("the same share for random pairs"),
    rooms: t.Optional(t.Array(t.Tuple([t.String(), t.Number()]), { description: "the biggest rooms: [room, chunks]" })),
    topics: t.Optional(t.Array(t.Object({ label: t.String(), keywords: t.Array(t.String()), chunks: t.Number() }))),
    noise: num("chunks in no topic"),
    pending: t.Optional(t.Number()),
    newest: t.Optional(t.String()),
  },
  { description: "What the brain holds (empty when it was never built), plus the notes a rebuild would add." },
);
export type BrainOverview = UnwrapSchema<typeof BrainOverview>;

export const BrainGraph = t.Object(
  {
    n: t.Number({ description: "points drawn (at most 500)" }),
    total: t.Number({ description: "points in the brain" }),
    points: t.Array(t.Array(t.Number()), { description: "[x, y, z] of each drawn point, about ±100" }),
    links: t.Array(t.Array(t.Number()), { description: "[a, b, cosine] between drawn points" }),
    ids: t.Array(t.Number(), { description: "each drawn point's index in the brain (for /api/brain/node)" }),
    grp: t.Array(t.Number(), { description: "each drawn point's room index into rooms" }),
    rooms: t.Array(t.String()),
  },
  { description: "The brain's real shape, for drawing it: an even sample of points and their nearest neighbours." },
);
export type BrainGraph = UnwrapSchema<typeof BrainGraph>;

export const BrainNode = t.Object(
  {
    i: t.Number(),
    room: t.Optional(t.String()),
    title: t.Optional(t.String()),
    text: t.String({ description: "the memory's text, at most 600 chars" }),
    at: t.Optional(t.String({ description: "YYYY-MM-DD" })),
  },
  { description: "One memory of the map." },
);
export type BrainNode = UnwrapSchema<typeof BrainNode>;

export const Recall = t.Object(
  {
    brain: t.Optional(t.String()),
    where: t.String({ description: "the note and section", examples: ["ψ/memory/learnings/deploy.md#rollback"] }),
    score: t.Number({ description: "cosine, hits under 0.25 are dropped", examples: [0.61] }),
    text: t.String(),
  },
  { description: "One search hit from the brain." },
);
export type Recall = UnwrapSchema<typeof Recall>;

export const BrainSearch = t.Object({ hits: t.Array(Recall), ms: t.Number() }, { description: "What the brain remembers for a question." });
export type BrainSearch = UnwrapSchema<typeof BrainSearch>;

// one line of POST /api/brain/build?stream=1 (application/x-ndjson): every line maw brain prints, then done or error
export const BrainBuildEvent = t.Union(
  [
    t.Object({ type: t.Literal("log"), line: t.String({ description: "one line maw brain printed, at most 300 chars", examples: ["scan: 42 markdown files"] }) }),
    t.Object({ type: t.Literal("done"), status: BrainBuilt }),
    t.Object({ type: t.Literal("error"), message: t.String({ examples: ["maw brain build failed (exit 1)"] }) }),
  ],
  { description: "One NDJSON line of a streamed brain build." },
);
export type BrainBuildEvent = UnwrapSchema<typeof BrainBuildEvent>;

export const brainModels = { BrainStatus, BrainInfo, BrainBuilt, BrainBuildEvent, BrainOverview, BrainGraph, BrainNode, Recall, BrainSearch };
