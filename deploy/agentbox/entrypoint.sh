#!/bin/bash
# agentbox start (runs as root under tini): the ssh host key (made once), who may ssh in, the Claude token into
# ~/.envrc when `docker compose up` passed one, purrbot's server (restarted if it stops), then sshd in the foreground.
set -euo pipefail

K=/etc/ssh/hostkeys/ssh_host_ed25519_key
[ -f "$K" ] || ssh-keygen -q -t ed25519 -N '' -f "$K"

# public keys come from the compose file's mount, never from the image
if [ -f /run/agentbox/authorized_keys ]; then
  install -d -m 700 -o nat -g nat /home/nat/.ssh
  install -m 600 -o nat -g nat /run/agentbox/authorized_keys /home/nat/.ssh/authorized_keys
fi

# the token comes from the environment of `docker compose up` (deploy.sh reads it from the host's own pass) and is kept
# the agent-os way: ~/.envrc, 0600, loaded by direnv. Without one, the token saved before stays.
if [ -n "${CLAUDE_CODE_OAUTH_TOKEN:-}" ]; then
  (umask 077 && printf 'export CLAUDE_CODE_OAUTH_TOKEN=%q\n' "$CLAUDE_CODE_OAUTH_TOKEN" > /home/nat/.envrc)
  chown nat:nat /home/nat/.envrc
  su nat -c 'direnv allow /home/nat' >/dev/null 2>&1 || true
fi
unset CLAUDE_CODE_OAUTH_TOKEN

# purrbot's server on the box's own loopback (127.0.0.1:4747, as everywhere). Nothing outside the box reaches it:
# a plain port forward would make every request look local, and local requests skip pairing.
( while :; do
    su - nat -c 'set -a; [ -f ~/.envrc ] && . ~/.envrc; set +a; cd ~/Code/purrbot && exec bun server.ts >> ~/purrbot.log 2>&1'
    sleep 3
  done ) &

exec /usr/sbin/sshd -D -e
