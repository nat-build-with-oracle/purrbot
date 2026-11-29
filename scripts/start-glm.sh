#!/bin/zsh
# Retired 2026-11-29. GLM is not a way to start purrbot any more: it is a provider.
# Start purrbot plainly (bun server.ts), then Settings → Providers → "Add Z.ai (GLM)" and pick "Z.ai (GLM)"
# in the composer's credentials (per folder or session). The key stays in pass (entry name only in config.json).
print -u2 "start-glm.sh is retired: run 'bun server.ts', then Settings → Providers → Add Z.ai (GLM)."
exit 1
