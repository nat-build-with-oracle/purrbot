#!/usr/bin/env bash
# The box's other agent CLIs (Nat 2026-12-07: "about the agent box go install gh cli and gh mcp ! codex omx and ....
# omp ... and thclaws too build outside bring binary"). Run as root: by the Dockerfile at build time, and by hand on a
# running box (`docker exec agentbox bash /etc/agentbox/tools.sh`), since a rebuild is not needed to add them.
#   node 22   codex and omx are Node CLIs (the box had bun only)
#   gh        GitHub CLI, from GitHub's apt repo
#   github-mcp-server   GitHub's MCP server; Claude Code runs it through gh-mcp (below), which hands it `gh auth token`,
#             so no GitHub token is written into any config: `gh auth login` once on the box is the whole setup
#   codex, omx (oh-my-codex)   npm globals in /usr/local
#   omp (oh-my-pi)   a bun global of user nat (~/.bun, in the home volume): see the end
#   thclaws   not built here: built outside (deploy.sh, a Rust container on the host) and copied in as a binary
set -euo pipefail
NODE_MAJOR=22
CODEX_VERSION=${CODEX_VERSION:-0.173.0}
OMX_VERSION=${OMX_VERSION:-latest}
OMP_VERSION=${OMP_VERSION:-19.2.1}
GITHUB_MCP_VERSION=${GITHUB_MCP_VERSION:-latest}
export DEBIAN_FRONTEND=noninteractive

install -d -m 0755 /etc/apt/keyrings
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt "$NODE_MAJOR" ]; then
  curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key | gpg --dearmor --yes -o /etc/apt/keyrings/nodesource.gpg
  echo "deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_${NODE_MAJOR}.x nodistro main" > /etc/apt/sources.list.d/nodesource.list
fi
if ! command -v gh >/dev/null; then
  curl -fsSL https://cli.github.com/packages/githubcli-archive-keyring.gpg -o /etc/apt/keyrings/githubcli-archive-keyring.gpg
  chmod go+r /etc/apt/keyrings/githubcli-archive-keyring.gpg
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/githubcli-archive-keyring.gpg] https://cli.github.com/packages stable main" > /etc/apt/sources.list.d/github-cli.list
fi
apt-get update -q && apt-get install -y -q --no-install-recommends nodejs gh libdbus-1-3 && rm -rf /var/lib/apt/lists/*

# github-mcp-server: the release binary for this machine
arch=$(uname -m); case $arch in x86_64) a=x86_64 ;; aarch64|arm64) a=arm64 ;; *) echo "no github-mcp-server for $arch" >&2; exit 1 ;; esac
url=$(curl -fsSL "https://api.github.com/repos/github/github-mcp-server/releases/$([ "$GITHUB_MCP_VERSION" = latest ] && echo latest || echo "tags/$GITHUB_MCP_VERSION")" | jq -r --arg a "$a" '.assets[] | select(.name == "github-mcp-server_Linux_\($a).tar.gz") | .browser_download_url')
[ -n "$url" ] || { echo "github-mcp-server: no Linux_$a asset" >&2; exit 1; }
curl -fsSL "$url" | tar -xz -C /usr/local/bin github-mcp-server
chmod 755 /usr/local/bin/github-mcp-server
cat > /usr/local/bin/gh-mcp <<'EOF'
#!/bin/sh
# GitHub's MCP server with the token of `gh auth login` (nothing stored for it): claude mcp add github -- gh-mcp
t=$(gh auth token 2>/dev/null) || { echo "gh-mcp: not logged in; run: gh auth login" >&2; exit 1; }
GITHUB_PERSONAL_ACCESS_TOKEN=$t exec github-mcp-server stdio "$@"
EOF
chmod 755 /usr/local/bin/gh-mcp

npm install -g --no-fund --no-audit "@openai/codex@${CODEX_VERSION}" "oh-my-codex@${OMX_VERSION}"

# omp lives in nat's ~/.bun (the home volume), so it is installed as nat, and kept across rebuilds by that volume
su - nat -c "bun add -g @oh-my-pi/pi-coding-agent@${OMP_VERSION} >/dev/null && command -v omp"

for c in node gh github-mcp-server codex omx; do printf '%-18s %s\n' "$c" "$($c --version 2>&1 | head -1)"; done
su - nat -c 'printf "%-18s %s\n" omp "$(omp --version 2>&1 | head -1)"'
