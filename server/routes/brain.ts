// The brain: a folder's memory index (brain.ts). Status, on/off, search, overview, a node, the graph, and a build
// (plain, or streamed as NDJSON: every line maw brain prints, then the result).
import { Elysia, t, type UnwrapSchema } from "elysia";
import { existsSync } from "node:fs";
import { brainBuild, brainGraph, brainNode, brainOverview, brainPending, brainSearch, brainStatus, setBrainOn } from "../core/brain";
import { traced } from "../core/debug";
import { Fail, or, parsers } from "../http/http";
import { expandDir } from "../core/paths";
import { getWorkspace } from "../workspaces/workspaces";
import { commonModels } from "../models/common";
import { BrainNode, brainModels, type BrainBuildEvent } from "../models/brain";

const CWD = t.String({ description: "the bot's folder; \"~\" is expanded, empty is the home folder", examples: ["/home/you/Code/demo-app"] });
const CwdQuery = t.Object({ cwd: t.Optional(CWD) });

const BuildBody = t.Object({
  cwd: t.Optional(CWD),
  name: t.Optional(t.String({ description: "the bot's name; default: the folder name", examples: ["alpha"] })),
  title: t.Optional(t.String({ examples: ["Release manager"] })),
  model: t.Optional(t.String({ examples: ["sonnet"] })),
  workspace: t.Optional(t.String({ description: "its team: the team name and up to 12 teammates go into the seed note", examples: ["demo-team"] })),
});
type Build = UnwrapSchema<typeof BuildBody>;
// what a build is told about the bot and its team
const buildOf = (b: Build) => {
  const folder = expandDir(b.cwd ?? "");
  const ws = b.workspace ? getWorkspace(b.workspace) : null;
  return { name: b.name || folder.split("/").pop() || "bot", title: b.title, folder, model: b.model, team: ws?.name, mates: ws?.bots.filter((x) => x.cwd !== folder).slice(0, 12).map((x) => ({ name: x.name, title: x.title })) };
};

// a streamed build stays a Response: NDJSON, one line per event as it happens
function buildStream(b: ReturnType<typeof buildOf>) {
  const enc = new TextEncoder();
  return new Response(
    new ReadableStream({
      async start(ctrl) {
        const send = (o: BrainBuildEvent) => ctrl.enqueue(enc.encode(JSON.stringify(o) + "\n"));
        try {
          const r = await brainBuild(b, (line) => send({ type: "log", line: line.slice(0, 300) }));
          send({ type: "done", status: r });
        } catch (e) {
          send({ type: "error", message: (e as Error).message });
        }
        ctrl.close();
      },
    }),
    { headers: { "content-type": "application/x-ndjson" } },
  );
}

export const brainRoutes = new Elysia({ name: "purr/brain", prefix: "/api/brain", tags: ["Brain"] })
  .use(parsers)
  .model({ ...commonModels, ...brainModels })
  .get(
    "",
    {
      query: CwdQuery,
      response: { 200: "BrainInfo", 400: "ErrorBody" },
      detail: { summary: "Read a folder's brain status", description: "Whether the folder's ψ/ is built into a brain, whether recall is on, and how many notes a rebuild would add. The bot page's brain card calls it." },
    },
    ({ query }) =>
      or(400, () => {
        const dir = expandDir(query.cwd ?? "");
        return { ...brainStatus(dir), ...(brainPending(dir) ?? {}) };
      }),
  )
  .put(
    "",
    {
      parse: "strict400",
      body: t.Object({ cwd: t.Optional(CWD), on: t.Optional(t.Boolean({ description: "recall on for chat; absent is off", examples: [true] })) }),
      response: { 200: "BrainStatus", 400: "ErrorBody" },
      detail: { summary: "Turn a brain's recall on or off", description: "Writes { brain: on } into the folder's .purrbot/bot.json and answers the new status." },
    },
    ({ body }) => or(400, () => setBrainOn(expandDir(body.cwd ?? ""), Boolean(body.on))),
  )
  .post(
    "/search",
    {
      parse: "strict400",
      body: t.Object({
        cwd: t.Optional(CWD),
        q: t.Optional(t.String({ description: "the question, cut to 1000 chars", examples: ["how do we roll back a release?"] })),
        k: t.Optional(t.Number({ description: "hits wanted, clamped to 1..20; default 5", examples: [8] })),
      }),
      response: { 200: "BrainSearch", 400: "ErrorBody" },
      detail: { summary: "Search a brain by meaning", description: "Runs maw brain search in the folder and answers the hits scoring 0.25 or more. A failed search is a 400." },
    },
    ({ body }) => or(400, () => brainSearch(expandDir(body.cwd ?? ""), String(body.q ?? ""), Math.min(20, Math.max(1, Number(body.k ?? 5))))),
  )
  .get(
    "/overview",
    {
      query: CwdQuery,
      response: { 200: "BrainOverview" },
      detail: { summary: "Read what a brain holds", description: "Counts, model, days, rooms and topics from maw brain's own files, plus the notes a rebuild would add. Empty when the brain was never built. The brain scene's view mode plays it." },
    },
    ({ query }) => {
      const dir = expandDir(query.cwd ?? "");
      return { ...(brainOverview(dir) ?? {}), ...(brainPending(dir) ?? {}) };
    },
  )
  .get(
    "/node",
    {
      query: t.Object({ cwd: t.Optional(CWD), i: t.Optional(t.Number({ description: "the memory's index in the brain (BrainGraph.ids)", examples: [42] })) }),
      response: { 200: t.Nullable(BrainNode), 400: "ErrorBody" },
      detail: { summary: "Read one memory of a brain", description: "The memory's room, title, text (600 chars) and day; null when the index is past the end of its shard. The brain map shows it on hover." },
    },
    ({ query }) => or(400, () => brainNode(expandDir(query.cwd ?? ""), query.i ?? -1)),
  )
  .get(
    "/graph",
    {
      query: CwdQuery,
      response: { 200: "BrainGraph", 400: "ErrorBody" },
      detail: { summary: "Read a brain's shape for drawing", description: "An even sample of at most 500 points with their 3D position, nearest neighbours and room. A brain that was never built is a 400." },
    },
    ({ query }) => or(400, () => brainGraph(expandDir(query.cwd ?? ""))),
  )
  // a broken body is a 400 both ways (strict400); streamed, it was a 500 before the body had a schema
  .post(
    "/build",
    {
      parse: "strict400",
      query: t.Object({ stream: t.Optional(t.String({ description: "any non-empty value streams the build as NDJSON (application/x-ndjson)", examples: ["1"] })) }),
      body: BuildBody,
      // 200 is the plain answer; streamed, the answer is a Response of NDJSON lines, each a BrainBuildEvent (a model in
      // the OpenAPI document), outside this map
      response: { 200: "BrainBuilt", 400: "ErrorBody" },
      detail: {
        summary: "Build a folder's brain",
        description:
          "Writes the bot's seed note when its ψ/ is nearly empty, then runs maw brain init and build (up to 15 minutes). With ?stream=1 every line maw brain prints comes as NDJSON, then { type: \"done\", status } or { type: \"error\", message }: one BrainBuildEvent a line. Called at the end of an awakening and by the brain card's rebuild.",
      },
    },
    // two answers: a Response for a stream, else the plain value (not one async function: Elysia types a Promise of
    // either as neither)
    ({ body, query }) =>
      query.stream
        ? buildStream(buildOf(body))
        : or(400, async () => {
            const b = buildOf(body);
            if (!existsSync(b.folder)) throw new Fail(400, `no such folder: ${b.folder}`);
            return await traced("brainBuild()", { folder: b.folder }, () => brainBuild(b));
          }),
  );
