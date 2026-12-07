#!/bin/zsh
# Put agentbox on a Docker host (default: white) and start it. Run from the purrbot repo (m5).
#   deploy/agentbox/deploy.sh                                   # nat@white.local, Claude token "gamma" from white's pass
#   AGENTBOX_HOST=nat@white.local AGENTBOX_TOKEN=gamma deploy/agentbox/deploy.sh
# Writes only ~/agentbox on the host. The token is read from the HOST's own pass by the remote shell: it never crosses
# the network from here and is never printed. So is a tailscale auth key, if the host's pass has `tailscale/agentbox`;
# without one, the first start prints a login link for the box's own tailnet machine (shown at the end). Both go into
# the box as compose secrets. The fallback ssh port binds to the host's own tailnet IPv4 (.env, made once there).
set -euo pipefail
cd "${0:A:h}"
H=${AGENTBOX_HOST:-nat@white.local}
T=${AGENTBOX_TOKEN:-gamma}
KEY=${AGENTBOX_KEY:-$HOME/.ssh/id_ed25519_beta_oracle.pub}

git -C ../.. bundle create "$PWD/purrbot.bundle" main
ssh "$H" 'mkdir -p ~/agentbox'
rsync -a --exclude .env --exclude authorized_keys --exclude .gitignore ./ "${H}:agentbox/"
# who may ssh in: this machine's key and the host's own (public keys only)
{ cat "$KEY"; ssh "$H" 'cat ~/.ssh/id_ed25519.pub'; } | ssh "$H" 'cat > ~/agentbox/authorized_keys'
# .env: the host's tailnet address for the fallback port, and empty secrets so a plain `docker compose up` works there
ssh "$H" 'cd ~/agentbox && touch .env && { grep -q "^AGENTBOX_BIND=" .env || printf "AGENTBOX_BIND=%s\n" "$(tailscale ip -4)" >> .env; } \
  && for v in CLAUDE_CODE_OAUTH_TOKEN TS_AUTHKEY; do grep -q "^$v=" .env || echo "$v=" >> .env; done'
ssh "$H" "cd ~/agentbox && CLAUDE_CODE_OAUTH_TOKEN=\"\$(pass show claude/token-$T | head -1)\" \
  TS_AUTHKEY=\"\$(pass show tailscale/agentbox 2>/dev/null | head -1)\" docker compose up -d --build --wait --wait-timeout 180"
ssh "$H" 'docker ps --filter name=agentbox --format "{{.Names}} {{.Status}} {{.Ports}}"; docker exec agentbox tailscale status 2>&1 | head -4'
