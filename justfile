# the next version by the /calver stable scheme (v{yy}.{m}.{d}, Bangkok): `just calver` shows it,
# `just calver --apply` writes package.json + plugin.json and stops (no commit, no tag)
calver *args:
    bin/purrbot-calver {{args}}

# The test set proven not to touch this machine's purrbot data (~/.config/purrbot, ~/.purrbot): run this one.
test-safe:
    bun test test/bin/ test/server/herdr/spaces.test.ts test/server/engines/pool-stale.test.ts test/server/engines/pool-approval.test.ts test/sdk/ test/maw/ test/e2e/

# Every test (test/ mirrors the source tree). test/preload.ts gives each run a temp data folder, but not every
# test has been audited against real user data yet: prefer `just test-safe`.
test:
    bun test test/
