#!/bin/zsh
# Start purrbot with Claude Code pointed at Z.ai glm-5.4 (Anthropic-compatible door).
# The key comes from pass at launch and lives only in this process env. Never echo it.
unset ANTHROPIC_API_KEY CLAUDE_CODE_OAUTH_TOKEN
export ANTHROPIC_BASE_URL=https://api.z.ai/api/anthropic
export ANTHROPIC_AUTH_TOKEN="$(pass show ${PURRBOT_PASS_ENTRY:-glm/zai-2} | head -1)"
export ANTHROPIC_MODEL=glm-5.4 ANTHROPIC_DEFAULT_OPUS_MODEL=glm-5.4 ANTHROPIC_DEFAULT_SONNET_MODEL=glm-5.4 ANTHROPIC_DEFAULT_HAIKU_MODEL=glm-5.3-flash
export CLAUDE_CODE_MAX_CONTEXT_TOKENS=1000000 API_TIMEOUT_MS=3000000 CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1
cd "${0:A:h}/.."
exec bun server.ts
