// /openapi (the Scalar page) and /openapi/json (the OpenAPI 3.1 document) for purrbot's HTTP API.
//
// Where the document comes from: the route schemas themselves (params, query, body, response on each route, the
// shared models in server/models). @elysia/openapi's fromTypes() is NOT used: on elysia 2.0.0-rc.9 with
// @elysia/openapi 2.0.0-rc.2 it runs `tsc` with spawnSync on the first /openapi/json request (blocking Bun.serve),
// expects `app: Elysia<` where tsc emits `import("elysia").Elysia<`, and even patched reads 4 of the ~140 routes
// (the app's route map is an intersection of one type per plugin). Measured 2026-12-11, issue #106.
//
// Who may open it: the pair gate (http.ts onRequest) already answers every path for an unpaired remote device, so
// a phone must be paired like for /api/*. A page from a hosted site (ginger / lilac / flame) is refused (http.ts
// onBeforeHandle): the document describes this machine's API and stays with this machine.
import { openapi } from "@elysia/openapi";

// one tag per route plugin (server/routes/*.ts set `tags` on their instance), in the order a reader meets them
const TAGS = [
  { name: "System", description: "This server: info, health, models, peers, machines, what is working now." },
  { name: "Sessions", description: "Claude Code sessions: list, history, rename, fork, file, wake and sleep in herdr." },
  { name: "Chat", description: "Turns: send a prompt to a session (streamed), stop it, answer its permission asks." },
  { name: "Herdr", description: "herdr panes and spaces: agents, focus, move sessions in and out of herdr." },
  { name: "Team", description: "Workspaces, bots and teams: who is on a team, how its members sleep and wake." },
  { name: "Rooms", description: "Rooms and tasks: several bots talking in one place." },
  { name: "Orchestra", description: "The send bar: a tree of who can talk to whom, send, reply, report." },
  { name: "Config", description: "Settings: providers, auth, preferences, identities." },
  { name: "Plugins", description: "purrbot plugins: the library, install, enable." },
  { name: "Brain", description: "Recall from past sessions for a new turn." },
  { name: "Debug", description: "The server's own telemetry: request times, the debug stream." },
  { name: "Terminal", description: "The Terminal view's WebSocket." },
];

// Scalar's page script comes from jsDelivr at a pinned version (the page needs the internet once, like the fonts)
const SCALAR = "1.88.0";

export const docs = (version: string | null) =>
  openapi({
    documentation: {
      info: {
        title: "purrbot API",
        version: version ?? "dev",
        description:
          "The HTTP API of one purrbot server: the web page, the purrbot CLI, the SDK and the iOS app all use it. " +
          "Requests and answers are JSON; an error answer is `{ error }` with its status, and a request that does not " +
          "fit its schema is a 422 problem document naming the field. A phone or another computer must be paired first " +
          "(`purrbot pair`).",
      },
      tags: TAGS,
    },
    // the web app's files and the JSON 404 for unknown /api paths are not API operations; HEAD is GET without a body
    exclude: { paths: ["/*", "/api/*"], methods: ["options", "head"] },
    scalar: { version: SCALAR, layout: "modern", theme: "kepler", hideClientButton: true, defaultOpenAllTags: false, metaData: { title: "purrbot API" } },
  });
