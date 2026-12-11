# maw-purr-plugin

purrbot from maw: `maw purr` is the purrbot CLI as a maw plugin, calling the purrbot server through the purr SDK.

## Install

```
maw plugin install nat-build-with-oracle/purrbot
maw purr --help
```

Update: `maw plugin update purr`

## Quick start

A purrbot server runs on this machine (`bun server.ts` in a purrbot checkout, port 4747), or set the one to use once:

```bash
export PURRBOT_URL=http://127.0.0.1:4747
```

Then:

```bash
maw purr doctor                                    # is everything wired up?
maw purr herdr                                     # the Claude Code panes open in herdr
maw purr ask ./my-repo "summarise the README"      # one turn, the reply streams
maw purr talk neo "what are you on?" --wait        # message the open agent, print its answer
maw purr sessions                                  # sessions, newest first
```

| command | what it does |
|---|---|
| `ask`, `talk`, `chat` | a turn with a bot, folder or oracle; talk keeps one session; chat is a terminal chat |
| `sessions`, `peek`, `online`, `active` | sessions, one transcript, what is live, a board of panes |
| `herdr`, `summon`, `release`, `move` | Claude Code panes: open a session in one, close it, hand idle ones to purrbot |
| `keep`, `wake`, `sleep` | how a session lives between messages (ad hoc, short, long run) |
| `ws`, `bots`, `add`, `tasks`, `rooms` | team workspaces, their bots, tasks and rooms |
| `brain`, `recall`, `plugins`, `pair`, `data` | a folder's brain, the plugin library, phone pairing, purrbot's data |
| `doctor`, `help` | check the setup; every command with its flags (`maw purr help <command>`) |

## Configuration

| variable | default | |
|---|---|---|
| `PURRBOT_URL` | `http://127.0.0.1:4747` | the purrbot server |
| `PURRBOT_CLI_CONFIG` | `~/.config/purrbot/cli.json` | the CLI's own file: default workspace, the sessions `talk` continues |
| `PURRBOT_CLI_NAME` | `maw purr` | the name in help and hints (`purrbot` when run as `purrbot`) |

## Notes

- The same CLI as `purrbot` (`bin/purrbot.ts`): the same commands, flags, `--json` answers and exit codes
  (0 ok, 1 error, 2 usage, 3 a turn that gave up on an API error). Only the name in its help and hints changes.
- It only calls the server's HTTP API, through the purr SDK (`sdk/`); no server code runs inside maw.
- maw answers `maw purr version` itself, from `plugin.json` and the plugin's commit.
- Ctrl-C: maw ends the plugin process, so in `maw purr chat` it ends the chat. `purrbot chat` stops only the running reply.
- `maw purr pair` draws its QR code with `qrencode` when it is installed; otherwise with `uqr`, which needs `bun install`
  in the plugin folder (`~/.maw/plugins/purr`). Every other command runs without installing anything.

## Development

```bash
git clone https://github.com/nat-build-with-oracle/purrbot && cd purrbot && bun install
bun maw/purr.ts help                 # the plugin, without maw
bun test test/maw/ test/sdk/
```
