# thClaws engine plugin

Runs purrbot turns on **thClaws** (the `thclaws` CLI) instead of Claude Code. Pick it per folder in the composer's
engine picker, for every folder in Settings → Engine, or per turn with `--engine thclaws`. The answer streams in,
each tool call shows as it runs, and a thClaws chat stays on thClaws: its next message continues the same thClaws
session.

```bash
thclaws --version                                     # thClaws on the PATH (or set its path in the plugin's settings)
purrbot plugins on thclaws
purrbot engines                                       # thclaws: ready
purrbot ask . --engine thclaws --zai "what is in this folder?"
```

## Credentials and models

thClaws reads its keys from the environment. purrbot passes the turn's own:

- a **Z.ai provider** in purrbot (Settings → Providers, or `--zai`) arrives as Claude Code's `ANTHROPIC_BASE_URL` +
  `ANTHROPIC_AUTH_TOKEN`; the plugin hands that key to thClaws as `ZAI_API_KEY` and runs `zai/<the provider's model>`
  (`zai/glm-5.4` when it names none). Only an address on `z.ai` hands its key over;
- a folder's `.envrc` with thClaws's own variables (`ZAI_API_KEY`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` ...) works as
  it does for thClaws in a terminal;
- the **Model** setting (`provider/id`, e.g. `zai/glm-5.3-flash`) is used when a turn names none; a model picked in
  the composer wins over it. The picker lists the Z.ai models of thClaws's own catalogue
  (`~/.config/thclaws/model_catalogue.json`).

Nothing is written anywhere: the key lives only in the environment of the one `thclaws -p` it is for.

## Permission modes

`thclaws -p` cannot stop and ask before a tool, so the turn's permission mode decides which tools it gets
(`--allowed-tools`, a real fence: the model is offered only those):

| purrbot mode | thClaws gets |
|---|---|
| Ask (default), Plan | `Read`, `Ls`, `Glob`, `Grep`, `TodoWrite`: it reads, it does not change anything |
| Accept edits | the same, plus `Write` and `Edit` |
| Skip all | every tool (`--accept-all`): shell, web, documents and the rest |

So approval cards never appear for a thClaws turn: what it may do is set before it starts.

## How it works

```
purrbot turn ──ACP──► acp.ts (one per folder + credentials, warm 5 min) ──► thclaws -p --prompt-file - [--resume <id>]
                 ◄── session/update: answer chunks, tool calls ◄── stdout (answer), stderr ([tool] / [session] / [tokens])
```

- `acp.ts` is an ACP agent: purrbot's generic client (`server/engines/acp.ts`) talks to it exactly as it talks to omp.
- Each prompt is one `thclaws -p` in the folder. thClaws keeps its own history in `<folder>/.thclaws/`; the plugin
  remembers which thClaws session belongs to which purrbot session in `~/.config/purrbot/plugin-data/thclaws/sessions/`.
- purrbot keeps the chat's transcript itself (`~/.purrbot/projects/<folder>/<session>.jsonl`), so the session is in
  the sessions list and its history opens. It has no Claude Code transcript, so Fork, Run in herdr and the terminal
  are not offered for it.
- Stop cancels the running `thclaws` (SIGTERM).
- Admins only: a person with role user always runs on `claude -p`, in its sandbox.

## Settings

| Field | |
|---|---|
| Model | `provider/id` for turns that name none |
| thclaws binary | a path, when `thclaws` is not on purrbot's PATH |

## Development

```bash
bun test plugins/thclaws                               # the ACP agent against a stand-in thclaws
bun test test/server/http/engine-plugin-e2e.test.ts    # through a whole test server
```

The stand-in is `test/fixtures/fake-thclaws.ts`; `THCLAWS_BIN` points the plugin at it.
