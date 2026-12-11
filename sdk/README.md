# purr SDK

A typed client for purrbot's HTTP API. The `purrbot` CLI (`bin/purrbot.ts`) and `maw purr` (`maw/purr.ts`) reach the
server only through it, so any program that uses it talks to purrbot the way the CLI does.

Its one dependency is `@elysia/eden` (the treaty client; otherwise `fetch`, streams and `TextDecoder`: Bun, Node 18+, a
browser), and it knows nothing about the machine it runs on. Finding which folder a name means (maw, herdr panes, the ghq tree) stays in the CLI; the SDK carries
calls to a server and back.

## Use it

```ts
import { Purr, PurrError } from "./sdk"; // from another package that depends on this repo: "purrbot/sdk"

const purr = new Purr(); // $PURRBOT_URL, else http://127.0.0.1:4747

const info = await purr.info();
console.log(info.machine, info.version);

// the Claude Code agents open in herdr panes
for (const a of await purr.herdr.agents()) console.log(a.pane, a.status, a.cwd);

// every agent on this machine, whatever holds it (herdr panes of any kind, background sessions, headless turns), flagged
const { rows } = await purr.agents.list({ minutes: 15 });
for (const r of rows.filter((r) => r.flag)) console.log(r.flag, r.kind, r.pane ?? "", r.sessionId, r.title);

// one turn: its events as they come
for await (const e of purr.turn({ prompt: "summarise the README", cwd: "/path/to/repo" })) {
  if (e.type === "delta") process.stdout.write(e.text);
  if (e.type === "result") console.log(`\n${e.subtype} · ${e.turns} turns`);
}
```

A purrbot on another device needs its pairing token (`purrbot pair` prints it):

```ts
const phone = new Purr({ url: "https://<machine>.<tailnet>.ts.net", token: process.env.PURRBOT_PAIR_TOKEN });
```

## Errors

Every failed call throws a `PurrError`:

| `kind` | when | what it carries |
|---|---|---|
| `http` | the server answered with an error | `status`, `error` (the server's own words, else `HTTP <status>`), `body` |
| `unreachable` | nothing answered | `cause` (fetch's error, e.g. `ECONNREFUSED`) |
| `timeout` | no answer within `timeout` ms | `error`: `no answer in N s` |
| `aborted` | your `signal` stopped it | |

Each one also has `method`, `path`, `url` and `stage` (`request`: before the answer came; `stream`: while a turn's events
or a build's log were read). `missingRoute` is true for the server's catch-all 404 `not found`: that server is older
than this SDK and has no such route.

```ts
try {
  await purr.workspaces.get("nope");
} catch (e) {
  if (e instanceof PurrError && e.kind === "http") console.log(e.status, e.error); // 404 no such workspace
}
```

`onError` sees each `PurrError` before it is thrown. The CLI ends there with its own message and exit code.

## Options

| option | default | |
|---|---|---|
| `url` | `$PURRBOT_URL`, else `http://127.0.0.1:4747` | the server; a trailing slash is dropped |
| `token` | none | sent as `Authorization: Bearer <token>` (server/http/pair.ts) |
| `headers` | none | extra headers on every call |
| `timeout` | none | milliseconds before a call gives up; a call's own `timeout` wins |
| `onError` | none | `(e: PurrError) => unknown`, called before the throw |
| `fetch` | global `fetch` | another fetch, for tests or a proxy |

Every method takes a last `{ signal, timeout }`. `purr.with({ url })` is the same client for another server (a peer's
purrbot); `purr.with({ onError: undefined })` the same client without the hook.

## Calls

| group | methods | routes |
|---|---|---|
| server | `info` `working` `peer` `peers` `machines` `sessionStates` `pair` `pairLink` `data` `exportData` `proof` `startedFor` `upload` | `/api/info`, `/api/working`, `/api/peer`, `/api/peers`, `/api/machines`, `/api/session-states`, `/api/pair`, `/api/data`, `/api/data/export`, `/api/proof`, `/api/proof/started`, `/api/upload` |
| turns | `turn` (NDJSON events) `stop` `debug` (Server-Sent Events) `approvals.list` `approvals.answer` | `/api/turn`, `/api/turn/stop`, `/api/debug`, `/api/approvals` |
| herdr | `herdr.agents` `herdr.move` | `/api/herdr`, `/api/herdr/move` |
| sessions | `sessions.list` `history` `writer` `send` `keepView` `keep` `keeps` `fork` `file` `summon` `release` | `/api/sessions/...`, `/api/keep` |
| workspaces | `workspaces.list` `get` `create` `add` | `/api/workspaces/...` |
| rooms, tasks | `rooms.list` `get` `create` `say` · `tasks.list` `create` | `/api/rooms/...`, `/api/tasks` |
| plugins | `plugins.list` `update` `run` | `/api/plugin-library/...` |
| brain | `brain.status` `build` (NDJSON log) `search` | `/api/brain/...` |
| orchestra | `orchestra.tree` `sync` `syncState` `report` `send` `reply` | `/api/orchestra/...` |

Anything else: `purr.request(method, path, body?)`, `purr.stream(path, body)` (NDJSON) and `purr.events(path)` (SSE).

Every request and answer type comes from the server (issue #110): the calls go through an Eden treaty over
`import type { App } from "../server/app"`, so each route's TypeBox schemas are its types. `sdk/types.ts` only re-exports
the server's models (and types read off the client) under the names the SDK has always used.

## Good to know

- Leaving a turn's stream only leaves: the turn runs to its end on the server. `purr.stop(sessionId)` ends it.
- `plugins.update(id, { settings })` replaces all the settings: keys you leave out are dropped.
- `startedFor(dir)` compares real paths and does not expand `~`: send an absolute path.
- A turn's `auth` is `server`, `folder`, `token:<name>` or `provider:<id>`; the key itself never goes over the API.

## Tests

```bash
bun test sdk/
```

`sdk/sdk.test.ts` runs the client against a stand-in server: requests, every error kind, timeouts, the NDJSON and SSE
streams, `onError` and `with()`.
