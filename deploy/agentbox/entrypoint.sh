#!/bin/bash
# agentbox start (runs as root under tini): the ssh host key (made once), who may ssh in, the Claude token into
# ~/.envrc when `docker compose up` passed one, the box's own tailnet machine with purrbot served on it, purrbot's
# server (restarted if it stops), then sshd in the foreground. Output goes to `docker logs agentbox`.
set -euo pipefail

K=/etc/ssh/hostkeys/ssh_host_ed25519_key
[ -f "$K" ] || ssh-keygen -q -t ed25519 -N '' -f "$K"

# public keys come from the compose file's mount, never from the image
if [ -f /run/agentbox/authorized_keys ]; then
  install -d -m 700 -o nat -g nat /home/nat/.ssh
  install -m 600 -o nat -g nat /run/agentbox/authorized_keys /home/nat/.ssh/authorized_keys
fi

# the token comes as a compose secret file (deploy.sh reads it from the host's own pass), never as an environment
# variable, and is kept the agent-os way: ~/.envrc, 0600, loaded by direnv. Empty: the token saved before stays.
tok=$(head -n1 /run/secrets/claude_token 2>/dev/null || true)
if [ -n "$tok" ]; then
  (umask 077 && printf 'export CLAUDE_CODE_OAUTH_TOKEN=%q\n' "$tok" > /home/nat/.envrc)
  chown nat:nat /home/nat/.envrc
  su nat -c 'direnv allow /home/nat' >/dev/null 2>&1 || true
fi
unset tok
rm -f /run/secrets/claude_token 2>/dev/null || true

# The box's own tailnet machine (Nat 2026-12-07: "and vpn?"), as agent-os is one: tailscaled in kernel mode, its login
# kept in the tsstate volume. The first start logs in with the ts_authkey secret, or prints a login link and waits for
# a person to open it (`docker exec agentbox tailscale status` shows it too). Then purrbot is served to the tailnet over
# HTTPS on :4748, the fleet's purrbot port. DNS stays Docker's, which already resolves tailnet names; no firewall rules
# (netfilter off): they would drop the fallback ssh below, which arrives from a tailnet address on eth0.
( set +e   # a loop under set -e ends at the first failure, and nothing would restart it again
  while :; do
    tailscaled --state=/var/lib/tailscale/tailscaled.state --statedir=/var/lib/tailscale 2>&1 | sed -u 's/^/tailscaled: /'
    sleep 3
  done ) &
# Replies to connections that came in through the host's published port leave the way they came (eth0), not through
# tailscale0, whose routes would otherwise catch them (the fallback ssh comes from a tailnet address).
ip rule add from "$(ip -4 -o addr show dev eth0 | awk '{print $4}' | cut -d/ -f1)" lookup main priority 5200 2>/dev/null || true
( set +e
  ts_state() { tailscale status --json 2>/dev/null | jq -r '.BackendState // empty'; }
  until s=$(ts_state); [ -n "$s" ] && [ "$s" != NoState ]; do sleep 1; done
  if [ "$s" = NeedsLogin ]; then
    key=(); [ -s /run/secrets/ts_authkey ] && key=(--auth-key=file:/run/secrets/ts_authkey)
    until tailscale up --hostname="$HOSTNAME" --operator=nat --accept-dns=false --netfilter-mode=off "${key[@]}"; do
      key=(); sleep 10   # a key that failed is not tried again: the next round prints a login link
    done
  fi
  rm -f /run/secrets/ts_authkey 2>/dev/null
  until [ "$(ts_state)" = Running ]; do sleep 2; done
  tailscale serve --bg --https=4748 http://127.0.0.1:4747
  tailscale serve --bg --https=3457 http://127.0.0.1:3458   # the dashboards' API, through the Host hop below
) 2>&1 | sed -u 's/^/tailscale: /' &

# purrbot's server on the box's own loopback (127.0.0.1:4747, as everywhere). Only `tailscale serve` reaches it from
# outside: it adds the Tailscale-User-Login header purrbot trusts, where a plain port forward would look local.
( set +e
  while :; do
    su - nat -c 'set -a; [ -f ~/.envrc ] && . ~/.envrc; set +a; cd ~/Code/purrbot && exec bun server.ts >> ~/purrbot.log 2>&1'
    sleep 3
  done ) &

# The fleet dashboards' backend (Nat 2026-12-07: "make support to our https://god.buildwithoracle.com/ to agent box ts
# https"): maw-herdr-plugin's `maw herdr serve`, the API that god.buildwithoracle.com, village and bridge read, over this
# box's herdr. A page opens it as https://god.buildwithoracle.com/?host=https://agentbox.<tailnet>:3457. The serve
# listens on 127.0.0.1:3457 and answers only a loopback Host header (its guard against DNS rebinding), so the Caddy hop
# on 127.0.0.1:3458 sets Host back to 127.0.0.1:3457 and `tailscale serve --https=3457` above points at the hop, as on
# agent-os (2026-11-15). Every request needs the operator token in ~/.maw-herdr-token (0600, made here once, never
# printed); god is allowed built in, village and bridge by name. A wake from a dashboard starts Claude (the model in
# ~/.claude/settings.json), not the plugin's default codex. The plugin goes into the home volume at the first start.
( set +e
  while :; do
    su - nat -c 'exec >> ~/maw-herdr-serve.log 2>&1
      test -s ~/.maw-herdr-token || (umask 077 && openssl rand -hex 32 > ~/.maw-herdr-token)
      maw plugin info herdr >/dev/null 2>&1 || maw plugin install Soul-Brews-Studio/maw-herdr-plugin || exit 1
      exec maw herdr serve --token-file ~/.maw-herdr-token --listen 127.0.0.1:3457 --wake-engine claude \
        --allow-origin https://village.buildwithoracle.com --allow-origin https://bridge.buildwithoracle.com' || sleep 55
    sleep 5
  done ) &
( set +e
  while :; do
    su - nat -c 'exec caddy run --adapter caddyfile --config /etc/agentbox/god.Caddyfile >> ~/caddy-god.log 2>&1'
    sleep 5
  done ) &

exec /usr/sbin/sshd -D -e
