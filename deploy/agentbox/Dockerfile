# agentbox: agent-os in one container (Nat 2026-12-07: "can we survive living in docker compose … very same agent-os /
# terminal / claude code / cli"). Ubuntu 24.04 + herdr + Claude Code + maw-cli + bun + purrbot, user nat, ssh by key
# only, its own tailnet machine. The home folder is a named volume, so Claude's history, herdr's state, repos and
# purrbot's data outlive the container, a rebuild and a reboot of the host.
FROM ubuntu:24.04
ARG MAW_REF=v26.9.28-alpha.359
ENV DEBIAN_FRONTEND=noninteractive LANG=C.UTF-8 LC_ALL=C.UTF-8 TZ=Asia/Bangkok

# agent-os's packages (agent-os.yaml), plus sshd for `herdr --machine`, tini as PID 1 and the fleet's search tools
RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates curl git jq tmux direnv pass build-essential unzip xz-utils sudo openssh-server tini \
      ripgrep fd-find zsh less nano procps iproute2 iputils-ping python3 tzdata \
 && ln -s /usr/bin/fdfind /usr/local/bin/fd \
 && rm -rf /var/lib/apt/lists/*

# user nat, uid 1000 like agent-os (the image's own "ubuntu" user holds 1000 first)
RUN userdel -r ubuntu 2>/dev/null || true \
 && useradd -m -u 1000 -s /bin/bash nat \
 && echo 'nat ALL=(ALL) NOPASSWD:ALL' > /etc/sudoers.d/nat && chmod 440 /etc/sudoers.d/nat

# sshd: keys only, user nat only. The host key lives in its own volume, so its fingerprint survives a rebuild.
RUN mkdir -p /run/sshd /etc/ssh/hostkeys \
 && printf '%s\n' 'HostKey /etc/ssh/hostkeys/ssh_host_ed25519_key' 'PasswordAuthentication no' \
      'KbdInteractiveAuthentication no' 'PermitRootLogin no' 'AllowUsers nat' > /etc/ssh/sshd_config.d/agentbox.conf

USER nat
WORKDIR /home/nat
ENV PATH=/home/nat/.local/bin:/home/nat/.bun/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
RUN curl -fsSL https://bun.sh/install | bash
RUN curl -fsSL https://herdr.dev/install.sh | sh
RUN curl -fsSL https://claude.ai/install.sh | bash
RUN bun add -g "git+https://github.com/Soul-Brews-Studio/maw-cli.git#${MAW_REF}" && ln -s maw-js ~/.bun/bin/maw   # its bin is named maw-js

# purrbot from a git bundle: the repo is private and the box has no GitHub login. agent-os updates the same way
# (~/purrbot.bundle is origin): copy a new bundle over it, then `git pull` in ~/Code/purrbot.
COPY --chown=nat:nat purrbot.bundle /home/nat/purrbot.bundle
RUN git clone -q -b main ~/purrbot.bundle ~/Code/purrbot \
 && cd ~/Code/purrbot && bun install --frozen-lockfile && bun run build

# shell and Claude defaults like agent-os: direnv loads ~/.envrc (the token, 0600), Sonnet, no first-run prompts in
# the box's own folders (agent-os's pane waited at "trust this folder?" after its reboot)
COPY --chown=nat:nat home/ /home/nat/
RUN cat ~/.bashrc.agentbox >> ~/.bashrc && rm ~/.bashrc.agentbox && chmod 755 ~/.local/bin/purrbot ~/.local/bin/claude-glm \
 && f=$HOME/.claude.json && { [ -f $f ] || echo '{}' > $f; } \
 && jq '.hasCompletedOnboarding = true | .projects["/home/nat"].hasTrustDialogAccepted = true | .projects["/home/nat/Code/purrbot"].hasTrustDialogAccepted = true' $f > $f.new \
 && mv $f.new $f

USER root
# tailscale (Nat 2026-12-07: "and vpn?"): the box joins the tailnet as its own machine, as agent-os does. Installed late
# so the layers above stay cached.
RUN curl -fsSL https://pkgs.tailscale.com/stable/ubuntu/noble.noarmor.gpg -o /usr/share/keyrings/tailscale-archive-keyring.gpg \
 && curl -fsSL https://pkgs.tailscale.com/stable/ubuntu/noble.tailscale-keyring.list -o /etc/apt/sources.list.d/tailscale.list \
 && apt-get update && apt-get install -y --no-install-recommends tailscale caddy \
 && rm -rf /var/lib/apt/lists/*
# caddy: only the Host hop in front of the dashboards' API (god.Caddyfile, see entrypoint.sh), run by the entrypoint
COPY god.Caddyfile /etc/agentbox/god.Caddyfile
# ssh sessions start with a fresh environment (pam_env reads this), so `ssh box herdr …` finds the tools too
RUN echo 'PATH="/home/nat/.local/bin:/home/nat/.bun/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"' > /etc/environment
# the other agent CLIs: gh + GitHub's MCP server (gh-mcp), codex, omx, omp (tools.sh), and thclaws built outside by
# deploy.sh (bin/: the binaries, or empty when skipped)
COPY tools.sh /etc/agentbox/tools.sh
RUN bash /etc/agentbox/tools.sh
COPY bin/ /usr/local/bin/
COPY entrypoint.sh /usr/local/bin/agentbox-entrypoint
ENTRYPOINT ["/usr/bin/tini", "--", "/usr/local/bin/agentbox-entrypoint"]
