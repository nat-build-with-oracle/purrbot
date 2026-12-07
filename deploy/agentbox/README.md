# agentbox: agent-os in Docker Compose

Nat, 2026-12-07: "can we survive living in docker compose (docker) try to make it on white machine very same
agent-os / terminal / claude code / cli ? possible?"

agent-os is a KVM box (Ubuntu 24.04, 4 vCPU, 7.8 GiB) with herdr, Claude Code, maw-cli and bun, reached over the
tailnet (repo `nat-build-with-oracle/agent-os`, cloud-init `agent-os.yaml`). agentbox is the same set in one
container:

| agent-os | agentbox |
|---|---|
| Ubuntu 24.04 VM, cloud-init | `ubuntu:24.04` image, `Dockerfile` |
| user `nat`, sudo, ssh key | the same; sshd on the published port, keys from `authorized_keys` (mounted, not baked) |
| herdr, Claude Code, maw-cli, bun (installers) | the same installers, at build time |
| Claude token in `~/.envrc` (0600) + direnv, Sonnet | the same; the token comes from the host's pass at `up` time |
| purrbot from `~/purrbot.bundle` | the same layout; the bundle is made from `main` by `deploy.sh` |
| the disk | the named volume `agentbox_home` on `/home/nat` (plus `agentbox_hostkeys`) |
| `tailscale up`, ufw | none: the host is on the tailnet, and the one port is bound to the host's tailnet address |

## Run it

```bash
deploy/agentbox/deploy.sh          # from m5: bundle main, copy this folder to white:~/agentbox, build, start
```

Then, from any tailnet machine that has a key in `authorized_keys`, with the host's port (`AGENTBOX_SSH_PORT`,
default 2222):

```bash
ssh -p 2222 nat@<host>                       # a shell in the box; herdr, claude, maw, purrbot on PATH
ssh -t -p 2222 nat@<host> herdr              # herdr's terminal UI inside the box
herdr machine add 'ssh://nat@<host>:2222' --label agentbox   # see it from herdr like agent-os
```

## What lives where

- Everything an agent keeps is in `/home/nat` (the `home` volume): `~/.claude` (sessions, settings), `~/.claude.json`,
  herdr's state, `~/Code/*`, purrbot's data, `~/.envrc`. `docker compose restart`, `down` + `up`, a rebuild and a
  reboot of the host keep it. `docker compose down -v` would delete it.
- Tools installed into the home at build time (Claude Code, herdr, bun, maw, the purrbot checkout) are copied into the
  volume the first time only. Later, update them inside the box (as on agent-os) or start from a new volume.
- purrbot's server runs inside on 127.0.0.1:4747 and restarts if it stops (log: `~/purrbot.log`). It is not
  published: a plain port forward would make every request look local, and purrbot lets local requests in without
  pairing. Reaching it from a phone needs an HTTPS route that adds the forwarding headers (like `tailscale serve`).

## Checked on white, 2026-12-07

| check | result |
|---|---|
| tools in the box | herdr 0.9.5 (same as m5, so `herdr --machine` works), Claude Code 2.1.337, bun 1.4.5, maw (`maw dev`), purrbot CLI at `main` b32ac39 |
| limits | cgroup `cpu.max 400000 100000` (4 CPUs), `memory.max` 8 GiB, `pids.max` 4096 (`nproc` and `free` inside show the host's numbers) |
| Claude | `claude -p` over ssh answers with the token from white's pass |
| purrbot | the server answers on the box's loopback (`/api/working` = `[]`), and the healthcheck waits for it |
| `docker compose restart` | marker file, Claude's conversation (`claude -p --continue` recalls the earlier answer), purrbot, the ssh host key: all kept |
| `down`, rebuild, `up --wait`, no token passed | the same, and the token file (`~/.envrc`, 600) is still there |
| herdr from m5 | `herdr machine add agentbox --label white-agentbox`, then `herdr --machine white-agentbox pane run w1:p1 claude` and `agent prompt`: the agent in the container answered and shows as `claude idle` |

On m5, `agentbox` is an ssh alias (white's tailnet name, port 2222, the m5 key) in `~/.ssh/config`.

Traps met on the way:

- zsh reads `"$H:agentbox/"` as `$H` with the `:a` modifier, so rsync copied into a local folder; write `"${H}:…"`.
- A bundle of `main` alone has no HEAD: Ubuntu's git 2.43 clones it without a checkout ("remote HEAD refers to
  nonexistent ref"), a newer git checks out the only branch. Clone with `-b main`.
- maw-cli's package names its command `maw-js`; white has its own `maw` link, so the image adds one.

## Limits

- One host port, ssh. Nothing else is published.
- A container is not a VM: no systemd, no swap of its own, no kernel of its own. `cpus: 4` and `mem_limit: 8g` copy
  agent-os's size.
