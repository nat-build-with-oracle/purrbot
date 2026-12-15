# purrbot

A web chat for Claude Code, built on the Claude Agent SDK. Web first; a desktop shell can come later.

purrbot drives the full `query()` loop of `@anthropic-ai/claude-agent-sdk`, the same way OpenBot does: one long-lived
query per session fed by a streaming input queue, host tools as in-process MCP servers, and tool approvals that wait
for a click in the browser. The older cc-chat-ui ran each turn through `claude -p`; purrbot does not.

## Run (v0.1, plain)

```bash
bun install
bun server.ts                 # http://127.0.0.1:4747, uses the SDK's bundled claude and its login
scripts/start-glm.sh          # same, with Claude Code pointed at Z.ai glm-5.4 (key from pass)
PURRBOT_CLAUDE=$(command -v claude) bun server.ts   # use another claude binary
```

v0.1 is plain on purpose: one `query()` per turn, no background sessions.
- **List**: `GET /api/sessions?dir=&limit=` -> `listSessions()`
- **Load**: `GET /api/sessions/<id>` -> `getSessionMessages()`
- **Start / continue**: `POST /api/turn {prompt, cwd, sessionId?}` -> `query()` with `resume` when `sessionId` is set;
  the answer streams back as NDJSON (`init`, `delta`, `assistant`, `user`, `result`, `error`)
- Tools that need a permission prompt are denied for now (no `canUseTool` yet); the result line names them.

## CLI

The `purrbot` command (`bin/purrbot.ts`, the package's bin) drives a running server from a terminal or from another
agent (`PURRBOT_URL`, default `http://127.0.0.1:4747`):

```bash
purrbot help              # every command, grouped; purrbot help <cmd> for one
purrbot doctor            # read-only check: server, version, data, claude, herdr, peers
purrbot ask ./repo "what changed today?" --dry
purrbot oc ls             # any purrbot-<name> on PATH runs as purrbot <name> (here Oracle Chat's oc)
```

`--json` gives machine output; exits are 0 ok, 1 error, 2 usage, 3 a turn that gave up on an API error (`ask`). The CLI section of `docs/api.md` has the rest.

With no server, `ask` and `talk` still reach a sleeping oracle: `--direct` (or the automatic fallback when the server
does not answer; `--no-direct` turns it off) runs `claude -p --resume <id>` in the folder from the CLI itself, on the
folder's newest session that no herdr pane holds, with the folder's `.envrc` through direnv. `purrbot-lite`
(`bin/purrbot-lite.ts`, 127.0.0.1:4749 or `PURRBOT_LITE_PORT`) is the same turn as a tiny server with only
`GET /api/info` and `POST /api/turn`: `PURRBOT_URL=http://127.0.0.1:4749 purrbot ask neo "..."`.

`maw purr` is the same CLI as a maw plugin (`maw plugin install nat-build-with-oracle/purrbot`; `maw/README.md`). Both
reach the server only through the purr SDK (`sdk/`), a typed client of the HTTP API that any program can use
(`sdk/README.md`).

## Plugins

Extra pieces run beside purrbot, each in its own process, on and off in Settings → Plugins or with `purrbot plugins`:
[`mqtt`](plugins/mqtt/README.md) publishes what every session is doing to a broker, and
[`cloudflare-tunnel`](plugins/cloudflare-tunnel/README.md) gives this purrbot a public https address. A plugin is a
folder with a `plugin.json`; [`plugins/README.md`](plugins/README.md) says how to write one.

## Bot icons

A bot's face comes from, in order:

1. `<bot folder>/.purrbot/bot.json` in the repo itself, e.g. `{"name": "Nexus", "icon": "icon.png"}` with
   `.purrbot/icon.png` beside it. It travels with git, so every computer sees it after a commit, and an agent can
   set its own icon by writing these two files. The icon path must stay inside `.purrbot/`.
2. This computer only: `~/.config/purrbot/prefs.json` (`bots[<key>].icon`, file under `~/.config/purrbot/icons/`).
3. Otherwise the automatic cat, coloured per bot.

The bot page's **Icon** button sets or removes either one.

## Planned screens

| screen | what it does | SDK call |
|---|---|---|
| Cats (session list) | every Claude Code session on this machine, newest first: title, folder, last message, live or asleep | `listSessions()`, `getSessionInfo()` |
| New kitten | pick a folder and a model, start a session | `query({ prompt: queue, options: { cwd, model, sessionId } })` |
| Chat | streamed text and thinking, tool calls, results, cost | `includePartialMessages: true`, `SDKMessage` stream |
| Approve | Allow once / Always / Deny when a tool needs a yes | `canUseTool` resolves when the browser answers |
| Resume | open an asleep session and keep talking | `options.resume = sessionId`, `getSessionMessages()` for history |
| Stop | stop the turn in flight | `query.interrupt()` |

## Shape

```
 browser (React)  <-- WebSocket -->  purrbot server (Bun)  <-- stdio stream-json -->  claude (Claude Code CLI)
   Cats / Chat / Approve               one Query per open session                       spawned by the Agent SDK
                                       AsyncQueue<SDKUserMessage> in
                                       SDKMessage out -> ws events
                                       canUseTool -> ws "approve?" -> wait
                                       createSdkMcpServer("purrbot") host tools
```

## Rules

- Serve on 127.0.0.1 (or a tailscale address). No public listener.
- Pin the SDK version (`0.3.309` today) and the `claude` binary it runs; show both in the UI.
- `env` passed to `query()` replaces the child environment; build it on purpose, never pass secrets to the browser.
- Model access: your own Claude Code login on your own machine, an API key, or a gateway such as Z.ai GLM
  (`ANTHROPIC_BASE_URL` + `ANTHROPIC_AUTH_TOKEN`).
- purrbot's own files live in `~/.config/purrbot`, and every path to them comes from `server/core/datadir.ts`
  (`PURRBOT_DATA_DIR` moves them). `bun test` points that at a fresh temp folder before any test loads
  (`bunfig.toml` → `test/preload.ts`), so tests never touch this machine's settings. A second server for testing
  still gets its own `HOME` (`HOME=/tmp/purr-test-home bun server.ts`), so it also has its own `~/.claude`: the
  session locks are in the data folder, and two servers that share transcripts must share them.

## Study notes

The design follows a read of OpenBot 0.80.0 `src/backend/claude-client.ts` and the SDK 0.3.309 type declarations.
The notes live in the nexus-oracle vault (`ψ/learn/anthropics/claude-agent-sdk-typescript/2026-11-28/`).

## License

The Claude Agent SDK is proprietary (© Anthropic PBC, used under Anthropic's legal agreements); purrbot depends on it
and does not copy its code.
