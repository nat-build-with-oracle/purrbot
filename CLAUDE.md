# purrbot: notes for coding agents

## Code search: Serena first, then rg to compare (Nat, 2026-12-12)

Serena (MCP, language-server symbols for the TypeScript in `server/`, `web/src/`, `bin/`, `sdk/`, `test/`) answers
"where is X defined, and who calls it" exactly. rg answers "where does this text appear". Neither is the whole
answer, so ask both, in this order:

1. **Serena first.** `get_symbols_overview` for a file, `find_symbol` (`include_body` only for the symbols you need),
   `find_referencing_symbols` for callers. Serena's line numbers are 0-based.
2. **Then rg the same question, and compare.** What one found and the other did not is usually the finding:
   - only rg sees string literals inside function bodies (`engine === "omp"`), JSON, markdown, Swift and i18n keys;
   - only Serena sees the call chain and every caller of a symbol, renamed imports included.
3. **Say which tool found what** when you report, and analyse the difference instead of keeping one list.

Example, 2026-12-12, "where are engine names hard-coded?":
- Serena found the label maps (`ENGINE_LABEL` in `web/src/chat/ComposerClassic.tsx`, `ENGINES` and `CLAUDE_CHIP` in
  `web/src/components/ProofPage.tsx`) and the order an engine is chosen in: `engineFor` → `engineOfSleep` →
  `readPrefs().engine` inside `turn()` (`server/app.ts`).
- rg found 15 string compares Serena cannot see: `server/app.ts` (the engine line and the dispatch), `AppRoutes.tsx`,
  `useTurnSettings.ts`, `ComposerClassic.tsx`, `ProofPage.tsx`, `server/sessions/proof.ts`.
- Same day, "is there Google sign-in already?": Serena 0 symbols; rg found only `CLAUDE_CODE_OAUTH_TOKEN`, a Claude
  credential. So "oauth" in this repo means Claude's login: name sign-in code "google sign-in", not "oauth".

### Serena on a machine

- **Index** from the repo root: `serena project index .` (about 10 s). Serena reads the repo's `.gitignore` only, not
  the global git ignore, so the project's `ignored_paths` (in `~/.serena/projects/purrbot/project.yml`) must list
  `wt` and `.claude` too, or every worktree is indexed again as a copy.
- **Register it for this repo only**, never `--scope user` (that starts Serena in every agent on the machine):
  `claude mcp add --scope local serena -- serena start-mcp-server --context=claude-code --project-from-cwd`
- **No Serena tools in your session** (it started before Serena was registered, or this machine has none): run `/mcp`
  to reconnect, or search with rg alone and say so.

## Git flow: commit, push, PR, merge, pull, tell (Nat, 2026-12-21)

Agents in this repo finish their own work end to end; older "never merge, wait for Nat" lines are obsolete.

1. Commit on a branch (or a `wt/` worktree), push, open a PR (`Closes #n` when there is an issue).
2. Checks green: merge it yourself (`gh pr merge <n> --squash --delete-branch`).
3. Pull main in the main checkout, tear down the worktree.
4. Tell the others who share the repo or depend on it (the lead pane, the oracle that asked).

Never any force operation: no `git push -f` / `--force` / `--force-with-lease`, no `git reset --hard` on shared
branches, no `branch -D` / `clean -f` / `checkout -f` on work that is not yours, no `--admin` merge over red checks.
Only your own PRs. Deploying, restarting live servers and posting outside still need Nat's go.

## Addresses: tailnet names, not localhost (Nat, 2026-12-28)

Links, configs, docs and messages use the tailnet name (MagicDNS), `https://<machine>.<tailnet>.ts.net:<port>`, never `localhost`
or `127.0.0.1`: people open them from other machines, where `localhost` is a different computer. If there is no tailnet name, use
the LAN IP, but not in this repo: it is public, so no real machine names or IPs here.

The server itself stays bound to `127.0.0.1`, behind `tailscale serve --bg --https=<port> http://127.0.0.1:<port>`; never bind
`0.0.0.0` instead. `curl` the tailnet address before you give it to anybody. Older `localhost` defaults in the code change when
that code is touched, with a test.

## Fearless and trinity: prove the way back, retire in three steps (Nat, 2026-12-23)

Two skills (`/fearless`, `/trinity`) for this repo.

**Fearless: fear is a missing fact.** Before a step you are hesitant about (a delete, a deploy, a migration):

1. Write the step as one exact command.
2. Count what could be lost: `git status --porcelain | wc -l`, `git log --branches --not --remotes --oneline | wc -l`,
   `git ls-remote origin <branch>`, `du -sh <target>`. Do not guess at it.
3. Prove the way back for each item with a command you ran this session: a path alone is not proof, and a backup counts
   only if you read a file out of it today.
4. Fix the one item you cannot prove (push the branch, make a copy, write the row), then do the step.
5. If something still stops you, it is a real limit, not fear (someone else's work, Nat's decision): say so in one line
   and hand it over.

Keep doubt: every claim comes with the command that produced it. Never write "it should be fine".

**Trinity: arise, stand, cease (เกิดขึ้น · ตั้งอยู่ · ดับไป).** Keeping everything is not enough: an old copy left in
the live path with nothing naming its successor gets read as current. Retiring a branch, worktree, route, plugin,
script or data file takes three steps, all in the same change:

1. **Stop it:** nothing live points at it any more (`rg -n '<thing>'` finds no live reference).
2. **Keep a record:** move it to a tombstone (`~/.tombstones/purrbot/`, never `rm` the only copy) and print the path and
   the restore command. Something that can be rebuilt (a merged branch, a build output) may simply go; its row says so.
3. **Name the successor:** what does its job now, or `nothing` and why.

Then append one row to `docs/RETIRED.md` (when · what · stopped · restore with · succeeded by · why). Append only;
replace an old row with a new row, never edit it. No force operation, no history rewrite.
