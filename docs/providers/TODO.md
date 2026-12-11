# providers — todo

Status as of 2026-11-29. `[x]` means verified by running it, not by assuming.
Tracking: TODO.md only.

## Done — verified

- [x] Baseline. Verified: `/api/models` → 4747 `opus=Opus, sonnet=Sonnet…`; demo :4795 (start.sh with Z.ai env) `opus=glm-5.4, sonnet=glm-5.4, haiku=glm-5.3-flash`.
- [x] `provider:<id>` in server/core/env.ts + providers[] in server/workspaces/config.ts (validated: https door, id, pass ref). Verified: `bunx tsc --noEmit` clean; `/api/models?auth=provider:zai` → `opus=glm-5.4 … haiku=glm-5.3-flash`, `auth=server` → `Opus, Sonnet, Fable, Haiku`.
- [x] `/api/auth` lists providers, names only. Verified: `{"providers":[{"id":"zai","name":"Z.ai (GLM)","host":"api.z.ai"}]}`.
- [x] Composer picker + model list follow the provider. Verified: screenshots P03/P04 (Z.ai → glm list), P08 (Claude list).
- [x] Settings → Providers, "Add Z.ai (GLM)" preset, Save. Verified: P01/P02, config.json holds `keyRef: glm/zai-2` (no key).
- [x] Demo starts plainly (no model env). Verified: `/api/auth` `server.gateway: null`; turn on Z.ai → proof `pool | api.z.ai | glm-5.4`.
      Surprise: plain Claude Code in a purrbot with its own HOME is "Not logged in · Please run /login" (no login in that HOME);
      the demo uses `defaultAuth: token:t2` (pass entry copied encrypted into its own store).
- [x] Default engine = claude -p (Nat: "default to claude -p"). Verified: proof `cli | api.anthropic.com | claude-sonnet-5-5 | CLAUDE_CODE_OAUTH_TOKEN`
      ("ฉันรันบน Claude Sonnet 5.5"), and `cli | api.z.ai | glm-5.4 | ANTHROPIC_AUTH_TOKEN` for `provider:zai`.
- [x] `scripts/start-glm.sh` retired: prints the Settings path and exits 1.
      Surprise: the model label said "Default (glm-5.4)" from the session's LAST answer, not the current default; now "Default model".

- [x] Real purrbot 4747 restarted on this code (same t2 token, peers, plugins). Verified: `/api/pool` → `engine: cli`;
      turn → proof `cli | api.anthropic.com | claude-opus-5-5 | CLAUDE_CODE_OAUTH_TOKEN`.
      Surprise: one folder (fah-fun-oracle) still said "SDK pool": an old per-folder choice in prefs.engine; cleared (backup kept).

- [x] Resumed session on another provider: no more "issue with the selected model (glm-5.4)". With no model chosen, a turn whose
      session last answered on a non-Claude model runs on Claude's default (and the other way, the provider's default); panes that
      resume a session get `--model default` the same way. Verified (demo + 4747, cli and pool): `provider:zai glm-5.4 'one' -> token:t2 claude-sonnet-5-5 'two'`,
      `token:t2 claude-sonnet-5-5 -> provider:zai glm-5.4`, `provider:zai -> server claude-sonnet-5-5`. The live fah-fun pane was switched with `/model default`.
- [x] Full matrix, real turns, read back from /api/proof by session id. Demo: token:t2 × {cli,pool,oneshot} → api.anthropic.com claude-sonnet-5-5;
      provider:zai × {cli,pool,oneshot} → api.z.ai glm-5.4. 4747: server × 3 engines → Claude; provider:zai × 3 → Z.ai. All 12 "ok".
      Surprise: the two server panes were closed from outside mid-test (pane_not_found); both servers restarted in new panes.

## Retro

| # | hypothesis | matched |
|---|---|---|
| 1 | plain 4747 lists Claude, GLM-started demo lists glm | yes |
| 2 | one `provider:` branch beside `token:` is enough | yes |
| 3 | names only reach the browser | yes |
| 4 | model list follows the provider | yes |
| 5 | Settings add shows without restart | yes |
| 6 | demo works plain | partly: plain Claude needs a login in that HOME (token by name) |

Lesson: a choice that lives in a launcher's env is invisible in the app; give it a name the app can list and pick.

## Deferred — decided, not scheduled

- [ ] Provider env for herdr panes (Open / Watch). Blocked on: `pass show` for ANTHROPIC_AUTH_TOKEN inside a pane.
      Revisit when a charter member needs GLM in herdr.

## Open questions

- Per-bot default provider: bot settings already store `auth`; `provider:zai` should just be another value there. Provisionally yes, no new field.
