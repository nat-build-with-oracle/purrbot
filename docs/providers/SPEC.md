# providers — spec

Which model service a purrbot turn talks to (Claude by its login, Claude by a named token, Z.ai GLM, others) becomes a
setting inside purrbot, chosen per turn / folder / bot, instead of the environment of the shell that started the server.

## Why it exists

Measured on m5, 2026-11-29:

| what | count |
|---|---|
| ways to reach GLM today | 2: start the server from `scripts/start-glm.sh` (10 lines), or a folder `.envrc` |
| auth choices in the composer (`server/core/env.ts` `Auth`) | 3: `server` · `folder` · `token:<name>` (Claude only) |
| places that build a turn's env (`envFor`) | 3 call sites in `server.ts` (turn 209, models 508, terminal 752) |

**A purrbot started from `start-glm.sh` lists only GLM** — Default / opus / sonnet / haiku all read `glm-5.4` /
`glm-5.3-flash`, because Claude Code reports the `ANTHROPIC_DEFAULT_*_MODEL` it inherited (Nat, 2026-11-29, demo on :4795:
"ถ้ามันมีแต่ GLM มันไม่มี Claude Code หรอ?"). The UI is honest; the choice lives in a script nobody sees, the Z.ai key is
read by `pass` before the server starts, and one server cannot offer Claude and GLM side by side. That is why the provider
is an `Auth` value like `token:<name>`, not a start-up mode.

## Non-goals

- **Not a key store.** Keys stay in `pass`; config holds the entry NAME (`glm/zai-2`), read at turn time like `readToken()`.
- **Not omp's models.** The omp engine keeps its own `~/.omp/agent/config.yml`.
- **Not the herdr panes of the Team page.** Charter start keeps reading token names inside the pane (see Deferred).

## Decisions

**A provider is a fourth `Auth` kind: `provider:<id>`** — same path as `token:<name>`: `envFor` drops the server's gateway
vars (`GATEWAY` regex) and sets the provider's. Consequence: a turn with `provider:zai` on a plain server still says
"glm-5.4" in the model list; that is correct, not a leak.

**Providers live in `~/.config/purrbot/config.json` `providers[]`**: `{id, name, baseUrl, keyRef, models: {default, opus,
sonnet, haiku}}`. One built-in preset (Z.ai) is offered in Settings so nobody types a URL.

**The plain server is Claude** — `bun server.ts` with no gateway env. Default auth stays `server`; the server env is just
the user's Claude Code login. Consequence: m5's 4747 keeps working unchanged.

**`scripts/start-glm.sh` is retired** (kept one release with a line pointing at Settings, then deleted — Nothing is Deleted
applies to data, not to a superseded launcher; git keeps it).

## Constraints

- **Keys never cross the wire to the browser.** `/api/auth` returns provider ids and names only, as it does for tokens.
- **`pass` needs the real store.** A purrbot with its own HOME (the demo) must set `PASSWORD_STORE_DIR` to read it.

## Deferred: providers for herdr panes (Open / Watch)

Charter start could export the provider's env in the pane. **Unverified assumption to test first**: a pane reading the
key with `pass show` inside the pane works for `ANTHROPIC_AUTH_TOKEN` the way it does for `CLAUDE_CODE_OAUTH_TOKEN`.

---
DNA lenses: none · ⚠️ DEGRADED: --quick (problem traced the same day by /find-root-cause + /oracle-prism in one context) · 2026-11-29
