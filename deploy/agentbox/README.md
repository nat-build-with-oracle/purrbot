# agentbox: agent-os in Docker Compose

Nat, 2026-12-07: "can we survive living in docker compose (docker) try to make it on white machine very same
agent-os / terminal / claude code / cli ? possible?"

agent-os is a KVM box (Ubuntu 24.04, 4 vCPU, 7.8 GiB) with herdr, Claude Code, maw-cli and bun, reached over the
tailnet (repo `nat-build-with-oracle/agent-os`, cloud-init `agent-os.yaml`). agentbox is the same set in one
container:

| agent-os | agentbox |
|---|---|
| Ubuntu 24.04 VM, cloud-init | `ubuntu:24.04` image, `Dockerfile` |
| user `nat`, sudo, ssh key | the same; sshd on the box's own tailnet address, keys from `authorized_keys` (mounted, not baked) |
| herdr, Claude Code, maw-cli, bun (installers) | the same installers, at build time |
| Claude token in `~/.envrc` (0600) + direnv, Sonnet | the same; the token comes from the host's pass at `up` time, as a compose secret |
| purrbot from `~/purrbot.bundle` | the same layout; the bundle is made from `main` by `deploy.sh` |
| the disk | the named volume `agentbox_home` on `/home/nat` (plus `agentbox_hostkeys`) |
| `tailscale up`, its own tailnet machine | the same: tailscaled runs in the box (kernel mode) as the machine `agentbox`; its login is kept in the `agentbox_tsstate` volume |
| ufw | none: the box has its own network namespace; the host publishes one fallback ssh port, on its tailnet address only |

## Run it

```bash
deploy/agentbox/deploy.sh          # from m5: bundle main, copy this folder to white:~/agentbox, build, start
```

The first start joins the tailnet: `deploy.sh` ends with `tailscale status` from inside the box, which shows a login
link. Open it once, signed in as the tailnet's owner, and the box becomes the machine `agentbox` (the login is kept in
the `tsstate` volume, so later starts need nothing). To skip the link, put an auth key in the host's pass as
`tailscale/agentbox` before deploying.

Then, from any tailnet machine that has a key in `authorized_keys`:

```bash
ssh nat@agentbox.<tailnet>                   # a shell in the box; herdr, claude, maw, purrbot on PATH
ssh -t nat@agentbox.<tailnet> herdr          # herdr's terminal UI inside the box
herdr machine add 'ssh://nat@agentbox.<tailnet>' --label agentbox   # see it from herdr like agent-os
open https://agentbox.<tailnet>:4748/        # purrbot's web UI, HTTPS, tailnet only
ssh -p 2222 nat@<host>                       # fallback while the box's own tailnet machine is down
```

## Tailnet (Nat, 2026-12-07: "and vpn?")

- tailscaled runs inside the box in kernel mode (`/dev/net/tun` and `NET_ADMIN` in `compose.yaml`), so the box has its
  own `tailscale0`, its own tailnet address and its own name, like agent-os. Its outgoing tailnet traffic is its own
  too, not the host's.
- purrbot is served with `tailscale serve --https=4748` (the fleet's purrbot port) from inside the box. purrbot
  trusts requests whose `Tailscale-User-Login` is the login that owns this machine; anyone else pairs. Nothing else
  can reach it: the server listens on the box's loopback only.
- Settings given at the first `tailscale up`: `--accept-dns=false` (Docker's DNS already resolves tailnet names) and
  `--netfilter-mode=off` (tailscaled's rule that drops tailnet addresses arriving on another interface would drop the
  fallback ssh, which comes in on `eth0` from a tailnet address). Change them later with `tailscale set` in the box.
- The fallback ssh port: replies to connections that came in through it must leave through `eth0`, not `tailscale0`,
  whose routes cover every tailnet address. The entrypoint adds `ip rule from <eth0 address> lookup main` (priority
  5200, before tailscale's own rules) for that.
- The machine key expires like any tailnet machine's (180 days by default). Turn expiry off for `agentbox` in the admin
  console, or log in again through the fallback ssh (`sudo tailscale up`).
- Deleting the `tsstate` volume makes a new machine; the old one, still named `agentbox`, pushes the new one to
  `agentbox-1` until it is removed in the admin console.

## What lives where

- Everything an agent keeps is in `/home/nat` (the `home` volume): `~/.claude` (sessions, settings), `~/.claude.json`,
  herdr's state, `~/Code/*`, purrbot's data, `~/.envrc`. `docker compose restart`, `down` + `up`, a rebuild and a
  reboot of the host keep it. `docker compose down -v` would delete it.
- Tools installed into the home at build time (Claude Code, herdr, bun, maw, the purrbot checkout) are copied into the
  volume the first time only. Later, update them inside the box (as on agent-os) or start from a new volume.
- purrbot's server runs inside on 127.0.0.1:4747 and restarts if it stops (log: `~/purrbot.log`). It is never
  published as a port: a plain port forward would make every request look local, and purrbot lets local requests in
  without pairing. `tailscale serve` adds the headers that make it a remote request.
- The Claude token and the auth key reach the box as compose secrets: files under `/run/secrets/`, which the entrypoint
  deletes after use, never environment variables, so `docker inspect agentbox` does not show them. `~/agentbox/.env`
  on the host keeps them empty, so `docker compose up` without `deploy.sh` keeps what the box saved.
- Logs: `docker logs agentbox` (sshd, tailscaled, the login link; 3 files of 10 MB at most).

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

Tailnet version, the same day:

| check | result |
|---|---|
| secrets | `docker inspect agentbox` lists only `TZ PATH DEBIAN_FRONTEND LANG LC_ALL`; `~/.envrc` (600) was written from the secret file, which is gone; `direnv exec ~ claude -p` answers |
| tailscaled | 1.106.4 in the box, `tailscale0` up; prefs after `up`: hostname `agentbox`, accept-dns off, netfilter off, operator `nat` |
| routing | `ip rule`: `5200 from <eth0 address> lookup main` ahead of tailscale's 5210-5270; the fallback ssh still answers |
| restart loop | `pkill -f "bun server.ts"`: purrbot is back under a new pid and `/api/working` answers (before this change, a loop under `set -e` ended at the first failed exit) |

On m5, `agentbox` is an ssh alias (white's tailnet name, port 2222, the m5 key) in `~/.ssh/config`.

Traps met on the way:

- zsh reads `"$H:agentbox/"` as `$H` with the `:a` modifier, so rsync copied into a local folder; write `"${H}:…"`.
- A bundle of `main` alone has no HEAD: Ubuntu's git 2.43 clones it without a checkout ("remote HEAD refers to
  nonexistent ref"), a newer git checks out the only branch. Clone with `-b main`.
- maw-cli's package names its command `maw-js`; white has its own `maw` link, so the image adds one.

## Limits

- One host port, the fallback ssh. The box's own tailnet machine answers ssh (22) and purrbot (4748, HTTPS).
- A container is not a VM: no systemd, no swap of its own, no kernel of its own. `cpus: 4` and `mem_limit: 8g` copy
  agent-os's size.
