# purrbot API and CLI

The server listens on `http://127.0.0.1:4747` (loopback only). The `purrbot` command (`bin/purrbot.ts`,
linked as `~/.local/bin/purrbot`) wraps the same API; `PURRBOT_URL` points it elsewhere.

## CLI

```
purrbot status
purrbot ws [ls] | ws new <name> | ws use <id> | ws show [id]
purrbot bots [--ws <id>]
purrbot add <folder> [--ws <id>] [--title "..."]
purrbot sessions [--ws <id>] [--limit 20]
purrbot ask <bot-id|folder> "<message>" [--ws <id>] [--session <id>] [--model <m>] [--edits] [--json]
purrbot stop <session-id>
purrbot herdr
purrbot move <session-id...> [--ws <id>] | move --bot <folder-or-oracle> [--ws <id>]
purrbot file <session-id> [--ws <id>]
purrbot brain <bot> | brain build <bot>
purrbot recall <bot> "<question>"
purrbot open [session-id]
```

`--ws` defaults to `purrbot ws use <id>` (stored in `~/.config/purrbot/cli.json`), else `local`.
`--json` prints raw JSON (NDJSON for streams), for scripts and other agents.

## HTTP

| Method | Path | Body / query | Returns |
|---|---|---|---|
| GET | /api/info | | gateway, running terminals |
| GET | /api/sessions | `limit`, `dir` | sessions (id, title, cwd, tag, times) |
| GET | /api/sessions/:id | | messages |
| POST | /api/sessions/:id/file | `{workspace}` | files the session under its team bot (tag) |
| POST | /api/sessions/:id/fork | `{title?}` | copies the session to a new id (same tag); works while the original is locked |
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
| GET/PUT | /api/config, /api/prefs | | settings |
| WS | /api/term | `session`, `cwd`, `model`, `args`, `auth`, `pane` | the Terminal view (PTY) |
