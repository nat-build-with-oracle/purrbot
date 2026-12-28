# purrbot API and CLI

The server listens on `http://127.0.0.1:4747` (loopback only). The `purrbot` command (`bin/purrbot.ts`,
linked as `~/.local/bin/purrbot`) wraps the same API; `PURRBOT_URL` points it elsewhere. `maw purr` is the same CLI as a
maw plugin (`maw/README.md`).

## SDK (sdk/)

Programs call this API through the purr SDK, and the CLI and `maw purr` call it through nothing else:

```ts
import { Purr } from "./sdk"; // "purrbot/sdk" from a package that depends on this repo
const purr = new Purr(); // PURRBOT_URL, else http://127.0.0.1:4747
for await (const e of purr.turn({ prompt: "hi", cwd: "/path/to/repo" })) if (e.type === "delta") process.stdout.write(e.text);
```

A typed method for every route in the HTTP table below, turns and brain builds as NDJSON async iterators, the debug log
as Server-Sent Events, and one error type, `PurrError` (`http` with the server's own words, `unreachable`, `timeout`,
`aborted`). `sdk/README.md` lists the calls; `sdk/types.ts` has every request and answer.

## CLI

`purrbot help` prints every command, grouped, one line each, with examples; `purrbot help <command>` (or
`purrbot <command> --help`, `-h`) prints its usage, notes, flags and examples; `purrbot help --json` prints all of it
for scripts and agents. The list lives in `bin/cli/commands.ts`, and the argument parser reads the same list.

Outside commands work the way git's do (`bin/cli/outside.ts`): an executable named `purrbot-<name>` on PATH runs as
`purrbot <name> ...`, with every word after the name passed as typed and its exit code returned; `purrbot help <name>`
runs it with `--help`, and `purrbot help` lists them under "From PATH". purrbot's own commands always win. Oracle
Chat's CLI is one: `ln -s <oracle-chat>/bin/oc.ts ~/.local/bin/purrbot-oc`, then `purrbot oc ls`.

```
Chat & sessions   ask · talk · chat · sessions · peek · active · stop · open
Bots & teams      ws · bots · add · send · hey · reply · tree · sync · report · move · file · brain · recall
Rooms & tasks     rooms · room · tasks · task
Wake & sleep      wake · sleep · keep · summon · release
Machines & peers  herdr · discord · channel · pair
Data              data
Server            plugins · status (serve) · doctor · help · version
```

- `--ws` defaults to `purrbot ws use <id>` (stored in `~/.config/purrbot/cli.json`; `PURRBOT_CLI_CONFIG` moves that
  file), else `local`. `ws use` refuses a workspace the server does not have.
- `--json` prints raw JSON, for scripts and other agents: the list commands, `status`, `doctor`, `help`, `version`,
  `open`, and the one object of `ask` / `talk` described below.
- Flags are checked against the command: an unknown flag, a missing value or a number that is not one is a usage
  error (`purrbot: unknown flag --dyr for ask (did you mean --dry?)`), never ignored. A yes/no flag never takes the next
  word (`ask neo --json "hi"` keeps its message); `--` ends the flags.
- Exit codes: `0` ok, `1` runtime error (no server, refused, not found), `2` usage error. Errors go to stderr, with
  the next step on the line below; an empty list says so on stderr, so stdout stays clean.
- `ask` exits `3` when the turn gave up on an API error: Claude Code used up its retries on a 429 (or met a limit),
  wrote its own error line as the reply, and still ended with `result` subtype `success`. The CLI reads it from the
  turn's transcript (`isApiErrorMessage` on its last assistant message) and reports `ok: false`, subtype `error_api`.
- Colour and symbols only on a terminal: `NO_COLOR=1` or `--no-color` turns them off, `FORCE_COLOR=1` on for a pipe.
  Tables are aligned by display width (Thai and wide characters included) and cut to the terminal's width.
- `sessions` prints local time (it printed UTC).

`doctor` checks, and only reads: the server answers (and how fast), its version against the CLI's (`/api/info`
`version`), the routes this CLI calls (an older server has no `keep`: restart it), the data folder, the CLI's config,
the workspace, Claude Code (the server's and the one on PATH), herdr, maw, the tailnet serve entry for phone pairing,
and the purrbots on the tailnet (`/api/peers`). It exits 1 when a check fails; warnings do not.

`discord --dry` prints the access rules and where the bot key would come from (whether that `pass` entry exists),
then stops: it never decrypts the key and never connects.

`active` lists every transcript written in the last N minutes (default 15), newest first: when, who writes it (a
herdr pane and its state, a running purrbot turn, or no pane) and its newest line. It reads only the last 64 KB of each
file. `--watch` redraws every 5 s: run it in a herdr pane as a live board. Empty transcripts are hidden (`--all`). `--cols 3` draws block cards in 3 columns with shared borders (session,
folder, writer, then the newest events one per line: `->` tool, `<-` result, `SY` said, `U` prompt); a card whose transcript
moved since the last redraw is marked `*` in amber. The grid is fluid: it fills the pane's width and height, re-measured on
every redraw, so fewer sessions give taller cards with more events (no TTY: `LINES` / `COLUMNS`).
`--tab` draws nothing itself: it opens a new herdr tab "active" in the current workspace, splits it into a grid
(`--cols`, default 3; at most `--max` panes, default 6) and runs `purrbot peek <session> --follow` in each pane, named
after the session's folder. Close the tab to stop them all.

`peek` reads a session's transcript (read only) and prints it as a timeline in local time: USER prompts (who wrote
them: `cli` = a pane, `sdk-cli` = a headless purrbot turn), `->` tool calls, `<-` results, SAY text. The header gives
now, the timezone and how long ago the file was last written, so a stuck or finished session is plain. A bot or folder
peeks the session its live herdr pane holds, else its newest. `--follow` keeps printing new lines.

`ask` and `talk` have three output modes:

| mode | stdout | stderr |
|---|---|---|
| normal | the reply, streamed | plan, session, timing, file |
| `--json` | one object when the turn ends | nothing (`--verbose` keeps it) |
| `--ndjson` | every server event as it streams (the old `ask --json`) | plan lines |

The `--json` object of an ad-hoc turn:

```json
{
  "ok": true, "mode": "adhoc",
  "target": { "ref": "neo", "kind": "oracle", "name": "neo", "cwd": "/opt/Code/github.com/laris-co/neo-oracle", "machine": "m5" },
  "how": "continue talk session", "session": "5159fa75-...", "engine": "pool", "model": null, "auth": null, "on": "this machine",
  "reply": "...", "subtype": "success", "turns": 1, "ms": 2745, "denied": [],
  "ran": { "engine": "pool", "dest": "api.anthropic.com (Claude, default)", "model": "claude-opus-5-5", "creds": ["CLAUDE_CODE_OAUTH_TOKEN"] },
  "file": "~/.claude/projects/.../5159fa75-....jsonl",
  "where": { "checked": { "machine": "m5", "folder": "...", "worktree": "main checkout", "branch": "main" }, "reported": { "machine": "m5", "session": "..." } },
  "dry": false
}
```

`where` is `null` unless the WHERE line was asked for (`--where`, or any oracle found through maw). `checked` is
measured by the CLI; `reported` is parsed from the AI's own WHERE line. A `talk` that went into an open herdr pane
prints `{ "ok": true, "mode": "live", "sent": true, "herdr": "...", "pane": "...", "session": "...", "replyTo": "..." }`.
Any failure prints `{ "ok": false, "error": "..." }` and exits 1; a usage error adds `"usage": true` and exits 2.
A turn that gave up on an API error prints the turn's object with `"ok": false, "subtype": "error_api", "error": "..."`
and exits 3. `retries` and `lastError` (`"429 1302"`: HTTP status and the provider's code) are on every turn whose
transcript is on this machine, so a slow turn that did answer (exit `0`, `"retries": 10`) can be told from one that
gave up. They come from the transcript, read once when the turn ends: a turn on a peer has none here.

`steps` lists what happened under the hood, in order: `thinking` (its text, when the model shows it), `recall`, and
each `tool` with `name`, `input`, `ok`, `result` (first 2000 characters) and `ms`. `costUsd` is the turn's cost.

To watch it live instead: `--trace` prints, as they happen and timed from the send, `init` (session, model, Claude Code
version), `thinking`, `-> Tool <input>`, `<- Tool <time, first lines of the result>`, `writing` and `result` (turns,
ms, cost). In `ask` they go to stderr, so stdout stays the reply. `--debug` adds the server's own log of the turn:
SessionStart hooks, tools and MCP servers at init (a failed MCP server shows here), the exact `claude` command,
rate-limit status, and tokens in / cache read / cache write / out. `--debug raw` prints every server line whole.

`chat` is a terminal chat on the same session `talk` continues, on the warm pool engine. Commands: `/trace`, `/debug` (toggle the views above), `/new`, `/where`,
`/hey <text>` (types into the agent open in herdr), `/session`, `/json` (the last turn), `/quit`. Ctrl-C stops a
running reply, clears a half-typed line, or leaves on an empty one. Piped input works: every line gets its answer.

## HTTP

| Method | Path | Body / query | Returns |
|---|---|---|---|
| GET | /api/info | | machine, version (package.json), sites (PURRBOT_SITES), claude and its version, config file, gateway, running terminals |
| GET | /api/peers | | `tailnet`: machines online, and the purrbots this server found on them over https, each `ok`, `pair` or `site` for the asking page (null without tailscale) |
| GET | /api/sessions | `limit`, `dir` | sessions (id, title, cwd, tag, times) |
| GET | /api/sessions/:id | | messages |
| POST | /api/sessions/:id/file | `{workspace}` | files the session under its team bot (tag) |
| POST | /api/sessions/:id/fork | `{title?}` | copies the session to a new id (same tag); works while the original is locked |
| GET | /api/sessions/:id/ask | | the menu its herdr pane waits at, or `ask: null`: `{pane, hsession, ask: {question, options: [{n, label, sub?, text?, on?}], cursor, sends?, left?}}`. `on` on every option: a question with several answers, and whether the box is ticked. `left`: seconds until Claude Code says no by itself (admins) |
| POST | /api/sessions/:id/ask | `{choose, text?}`, `{several, text?}` or `{cancel}` | presses the answer into the pane. `several`: the numbers of all boxes that shall be ticked when it is sent. 400: it does not fit the menu; 409: the pane asks something else, or another answer is on its way. Nothing is sent then (admins) |
| GET | /api/orchestra/tree?ws=&bot= | | main + worktree sessions: branch, git, writer, last words; `report` text |
| POST | /api/orchestra/send | `{ws, bot, to: main\|all\|<session>, text}` | ⌘J: idle sessions get a one-shot turn, live ones are typed into |
| POST | /api/orchestra/sync | `{ws, bot, ask?, minutes?}` | ask every worktree, collect, hand to main; poll /api/orchestra/sync/:id |
| POST | /api/orchestra/sync/:id/report | `{session, text}` | a live worktree answers a sync |
| POST | /api/turn | `{prompt, cwd, sessionId?, model?, auth?, args?, workspace?, bot?, permissionMode?, turnId?}` | NDJSON: init, recall, phase, thinking_delta, delta, assistant, user, result, error |
| POST | /api/turn/stop | `{turnId?, sessionId?}` | `{stopped}`; leaving a stream only detaches |
| GET | /api/workspaces | | workspaces |
| GET | /api/workspaces/:id | | one workspace with bots |
| POST | /api/workspaces/new | `{name}` | new empty workspace |
| POST | /api/workspaces/:id/add | `{cwd, name?, title?, soul?, model?, token?}` | adds an existing folder as a bot |
| POST | /api/workspaces/import | `{type: fleet\|charter\|openbot, path, name?, save}` | imported workspace |
| PUT | /api/workspaces/:id/bots/:bot | bot fields | updated bot |
| POST | /api/bots | `{name, id?, title?, soul?, model?, token?, cwd?, workspace?}` | new bot (folder made) |
| GET | /api/herdr | | live Claude Code panes in every running herdr session |
| POST | /api/herdr/move | `{sessionIds, workspace?}` | `{moved, skipped, filed}` (working panes never closed) |
| GET | /api/brain | `cwd` | brain status |
| PUT | /api/brain | `{cwd, on}` | recall on/off |
| POST | /api/brain/build?stream=1 | `{cwd, name, title?, model?, workspace?}` | NDJSON: log lines, done / error |
| POST | /api/brain/search | `{cwd, q, k?}` | `{hits, ms}` |
| GET | /api/brain/graph | `cwd` | real layout (points, links) |
| GET | /api/models, /api/auth | `cwd`, `auth` | model and credential options |
| GET | /api/engines | | the engines a turn can run on: `cli`, `pool`, `oneshot`, `omp`, then every engine plugin (on or off) with `ready`, `ownModel`, `status` (admins) |
| GET | /api/engines/:id/models | | an engine plugin's own models (`provider/id`), from its `engine/models` call; 409 when it is off (admins) |
| GET/PUT | /api/config, /api/prefs | | settings |
| GET | /api/plugin-library | | `{plugins, dirs, machine}`: every plugin found, its switch, settings, status and log |
| PUT | /api/plugin-library/:id | `{on?, settings?}` | turns it on or off and/or saves its settings (checked against its plugin.json), at once; 409 when it is the sign-in you came in by (tailnet sign-in, for a tailnet login) |
| POST | /api/plugin-library/:id/action/:action | | `{ok, message}`: one of its buttons, answered by the running plugin (409 when off) |
| GET | /api/auth/signin/:id | | public: a sign-in plugin's way out (302 to its provider, with a one-time state in a cookie) |
| GET | /api/auth/signin/:id/callback | `code`, `state` | public: the way back; signs the person in (302 to /), or a page: waiting for approval, blocked, expired |
| GET | /api/users/signin | | admins: `{mode, from, admins, ways, plugins}`: the sign-in mode, the e-mails a sign-in plugin makes admin, each sign-in plugin (`kind` redirect: Google, with its redirect URIs; `kind` proxy: tailnet logins) |
| PUT | /api/users/signin | `{mode?, admins?}` | admins: 409 when PURRBOT_SIGNIN fixes the mode or the new mode would close the way the caller came in |
| GET | /api/session-states | | every live session: `{session, state: need\|work\|idle, title, bot, cwd, pane, hsession}` |
| WS | /api/term | `session`, `cwd`, `model`, `args`, `auth`, `pane` | the Terminal view (PTY) |

## Plugins (server/host/plugin-manager.ts)

The plugin library: folders with a `plugin.json` in purrbot's `plugins/` and in `~/.config/purrbot/plugins`
(`PURRBOT_PLUGIN_DIRS` replaces both). Each plugin that is on runs as its own process and speaks JSON lines with
purrbot; MQTT and the Cloudflare tunnel ship with purrbot this way. Switches and settings live in config.json under
`"plugins"`, written only through `PUT /api/plugin-library/:id` (Settings' own Save leaves them alone). A `pass` field
holds the name of a pass entry; purrbot reads it at start and hands the value to the plugin in its environment.
How to write one: [`plugins/README.md`](../plugins/README.md).

An engine plugin (`"provides": ["engine"]`) adds an engine under its id: `POST /api/turn` with `engine: "<id>"` (or a
folder, a session or Settings set to it) runs the turn on its ACP agent, and answers 409 when the plugin is off or not
ready. purrbot keeps those sessions' transcripts, so `GET /api/sessions` lists them (`engine: "<id>"`) and
`GET /api/sessions/:id` opens them; fork, summon and the terminal answer 409 for them.

Not the same as `GET /api/plugins` / `POST /api/plugins/:name`: those call maw plugins (CLI handlers) on demand,
allowed by `PURRBOT_PLUGINS`.

## Rooms and tasks (server/workspaces/rooms.ts)

Plain JSON under `~/.config/purrbot`: `rooms/<id>.json`, `tasks.json`.

| method | path | body / query | does |
|---|---|---|---|
| GET | `/api/rooms` | `?workspace=` | rooms with count and last message |
| POST | `/api/rooms` | `{workspace, members: [botId], name?}` | one member = direct chat, more = group |
| GET / PUT | `/api/rooms/:id` | `{name?, members?}` | the room with every message |
| POST | `/api/rooms/:id/messages` | `{text, from?}` | you (or a bot, `from: <bot id>`) say something; @mentioned bots answer, else every member in turn; a bot's @mention hands the word on (max 6 hand-offs) |
| GET | `/api/tasks` | `?workspace=` | the task board |
| POST | `/api/tasks` | `{workspace, bot, title, detail?, by?, run?}` | a job for one bot; `run: true` starts it now |
| POST | `/api/tasks/:id/run` | | (re)run: one turn in a fresh session, report in `result` |
| GET / PUT | `/api/tasks/:id` | `{title?, detail?, bot?, status?}` | |
| GET | `/api/data` | | what purrbot keeps, where, how big |
| GET | `/api/data/export` | | workspaces, bots, rooms, tasks as one JSON download |

A bot on another machine (`machine:` in its workspace entry) answers through that machine's purrbot (`PURRBOT_PEERS`).

## Discord

`purrbot discord <oracle|folder>` runs an oracle's Discord bot on the purrbot engine instead of a
`claude --channels` session. The gateway connection lives in this process (discord.js). Each allowed message becomes
one turn in the oracle's folder on the pool engine, and each chat (thread, channel or DM) keeps one continuing
session (`~/.config/purrbot/discord/<repo>.json`).

- Proxy, like `purrbot talk` (maw hey): when the oracle is open and idle in herdr in its folder, the message is
  typed into that pane, and its answer, read from that session's transcript (matched by the Discord message id),
  goes back to Discord. Nothing open, or busy: a one-time wake, an ad-hoc turn on the pool engine. `--adhoc` always
  wakes. `--stateless` is the test path with no open Claude Code: it never types into a pane and never resumes, so
  every message is a fresh one-time turn (no session kept per chat). The status line says which (`-# live in herdr laris-co wQR:p6 · ...` or `-# one-time wake ...`), and the
  answer tags the person who wrote.
- Like the sbs channel fork (Soul-Brews-Studio/claude-discord-channel): a room with `threadOnMention: true` opens a
  thread on a tagged message and answers there; follow-ups in that thread need no tag and the thread is its own chat
  (its own session; joined threads are kept in `~/.config/purrbot/discord/<repo>.joined.json`). `@bot !here`,
  `!here 30m`, `!here 2h` unlocks a room: untagged messages are answered inline until the room is idle for the set
  time (default 10 min, `here.idleMinutes`); `!lock` locks it now (🔓 / 🔒; in memory, a restart locks every room).
  `access.local.json` beside `access.json` holds this machine's own overrides, merged room by room, key by key;
  `deny: true` silences a room here. `--dry` prints every room's merged policy.
- Who may talk: the channel plugin's own `~/.claude/channels/<repo>/access.json`, gated in the plugin's order:
  DM allowlist; a room by channel id or its thread's parent, else its guild; room `allowFrom`; `requireMention`
  (a real tag of this bot or a reply to it, never `@here`). `--state <dir>` picks another state folder.
- `--allow-all` (same as `--skip`): a one-time wake runs with Skip all (bypassPermissions), but only for a trusted
  human (top-level `allowFrom` of `access.json`). Anyone else a room lets in keeps the folder's own mode (ask = denied),
  so an open room never hands out a shell. A live herdr pane keeps its own mode.
- Claude channel first: a Claude Code session in the oracle's folder started with purrbot's channel
  (`purrbot channel <oracle>` prints the command: `claude --mcp-config ~/.config/purrbot/channel.mcp.json
  --dangerously-load-development-channels server:purrbot`) marks `<cwd>/.discord-relay/alive` every 15 s. While it
  is fresh, the bridge writes each message into `<cwd>/.discord-relay/in/` (the laris plugin's relay format), the
  session gets it as a real `<channel source="purrbot">` event and answers with its own `reply` / `react` tools
  (Discord REST as the bot, key from `pass discord/<bot>-token`, the writer tagged). The answer is noted in
  `out/<message_id>.json` for the bridge's status line. Order: channel, else live pane, else one-time wake.
  `--no-channel` skips it; `PURRBOT_CHANNEL_DRY=1` on the session writes replies to `out/` only.
- Stay / sleep (low resource by default): a chat runs as one-time wakes, so no Claude Code process stays open between
  messages. `!stay` from a trusted human (top-level `allowFrom`) moves the chat's own session into a persistent herdr
  pane (`POST /api/sessions/<id>/summon`: the same session, `claude --resume`), and later messages are typed into it
  (live route). `!sleep` closes that pane (`/release`, refused while it works) and the chat wakes per message again, on
  the same session, so nothing it learned in the pane is lost. Anyone else gets 🚫. The CLI does the same with
  `purrbot summon <session>` / `purrbot release <session>`. The folder needs its own credentials (`.envrc`), or the
  pane opens logged out.
- Bot key: `DISCORD_BOT_TOKEN`, else `pass show discord/<repo>-token` (`--token-pass <path>`). Never printed.
- In Discord: the ack reaction from `access.json`, typing while it works, one status line edited as tools run
  (`-# Bash · Read`), the answer in 2000-character chunks, the first replying to the message. `!new` starts a fresh
  session for that chat; `!where` asks where it runs.
- Only one body per bot: stop the oracle's `claude --channels` session (or its relay route) before running this,
  or both answer.
