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
open "https://village.buildwithoracle.com/?host=https://agentbox.<tailnet>:3457"   # a fleet dashboard (below)
ssh -p 2222 nat@<host>                       # fallback while the box's own tailnet machine is down
```

## Tailnet (Nat, 2026-12-07: "and vpn?")

- tailscaled runs inside the box in kernel mode (`/dev/net/tun` and `NET_ADMIN` in `compose.yaml`), so the box has its
  own `tailscale0`, its own tailnet address and its own name, like agent-os. Its outgoing tailnet traffic is its own
  too, not the host's.
- purrbot is served with `tailscale serve --https=4748` (the fleet's purrbot port) from inside the box. purrbot
  trusts requests whose `Tailscale-User-Login` is the login that owns this machine; anyone else pairs. Nothing else
  can reach it: the server listens on the box's loopback only.
- The box logs in as the tailnet's owner, so trust goes both ways, as with agent-os: the owner's machines use the box's
  purrbot without pairing, and every other purrbot on the tailnet trusts the box (and any agent in it) as the owner.
  To make it a lesser machine, give it a tag in the tailnet policy and log it in with that tag (not tried here). Then
  there is no owner's login on it, so every purrbot, its own included, asks for pairing.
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

## Dashboards: god, village, bridge (Nat, 2026-12-07)

Nat: "relic5 find you have maw plugin cli then can you make support to our https://god.buildwithoracle.com/ to agent
box ts https!", then "fix and deploy all".

god.buildwithoracle.com (maw-ui), village.buildwithoracle.com (maw-village) and bridge.buildwithoracle.com (maw-bridge)
are static pages. The browser itself fetches the backend you give it; nothing passes through Cloudflare. All three
were redeployed on 2026-12-07 (village and bridge had lost their domains in the 2026-11-28 Worker cleanup). On the box
that backend is maw-herdr-plugin's `maw herdr serve`, which reads the box's herdr:

```
browser (any tailnet machine)
  god: Change host -> https://agentbox.<tailnet>:3457   village / bridge: ?host=https://agentbox.<tailnet>:3457
      │ fetch + WebSocket, Authorization: Bearer <operator token>
      ▼
tailscale serve --https=3457  (tailnet only, in the box)
      ▼
caddy 127.0.0.1:3458  (god.Caddyfile: Host set back to 127.0.0.1:3457)
      ▼
maw herdr serve 127.0.0.1:3457  (token required, Origin allowlist, loopback Host only)
      ▼
herdr in the box
```

- `maw herdr serve` refuses any Host header that is not loopback (`403 host_not_allowed`, its guard against DNS
  rebinding), and `tailscale serve` passes the tailnet name on. The Caddy hop keeps the guard and fixes the header,
  as on agent-os (2026-11-15). The hop's site address is `http://:3458` (any Host, bound to loopback): a site named
  `127.0.0.1:3458` matches only that Host and answers the tailnet name with an empty 200.
- Origins: god is allowed built in, village and bridge by `--allow-origin`. Any other site gets `403
  origin_not_allowed`. An allowed site can read every pane, so there are no wildcards.
- The operator token is `~/.maw-herdr-token` in the box (0600, made by the entrypoint once). Every request needs it,
  reads too. Copy it to the clipboard without printing it, then paste it in the dashboard's operator gate (village and
  bridge: press `t`):

  ```bash
  ssh agentbox 'cat ~/.maw-herdr-token' | tr -d '\n' | pbcopy
  ```

  A link with `#token=…` (maw-ui's one-click link) carries the token itself: treat it like the token.
- How each page learns the backend:
  - **god (maw-ui)** ignores `?host=` since 2026-08-19 (maw-ui #111: a link must not choose where the operator
    token goes). Open the page, press **Change host**, type `https://agentbox.<tailnet>:3457`. It is kept in this
    browser's localStorage (`maw-host`, recents in `maw-host-recent`). A `#token=` one-click link (maw-ui #119) carries
    only the token, never the host, and is offered only to the host already chosen.
  - **village, bridge** still read `?host=` once, keep it, and strip it from the address bar (`h` changes it later).
  - Always write the scheme: a bare `host:port` means `https://` in maw-ui but `http://` in ui-oracle's apps. An
    `https://` page may not fetch an `http://` backend unless it is loopback (mixed content): that is why the box
    serves HTTPS.
  - The first fetch from an https page to a tailnet address makes Chrome ask once for local network access
    (Private Network Access); allow it. The serve answers the preflight with `Access-Control-Allow-Private-Network`.
- Dashboard wakes start `claude` (`--wake-engine claude`; the model comes from `~/.claude/settings.json`, Sonnet), not
  the plugin's default codex.
- Logs: `~/maw-herdr-serve.log`, `~/caddy-god.log`. Both restart if they stop. The plugin is installed into the home
  volume at the first start (`maw plugin install Soul-Brews-Studio/maw-herdr-plugin`); update it in the box with
  `maw plugin update herdr`.

## Other agent CLIs: gh, GitHub MCP, codex, omx, omp, thclaws (Nat, 2026-12-07)

`tools.sh` installs them, at image build and on a running box (`docker exec agentbox bash /etc/agentbox/tools.sh`):

| Tool | From | Notes |
|---|---|---|
| node 22 | NodeSource apt | codex and omx are Node CLIs |
| `gh` | GitHub's apt repo | log in once: `gh auth login --web` (device code) |
| `github-mcp-server` + `gh-mcp` | GitHub release | Claude: `claude mcp add --scope user github -- gh-mcp`. `gh-mcp` hands the server `gh auth token`, so no GitHub token is written to any config |
| `codex` | npm `@openai/codex` | log in once: `codex login --device-auth` |
| `omx` | npm `oh-my-codex` | |
| `omp` | `bun add -g @oh-my-pi/pi-coding-agent` | user nat, in the home volume |
| `thclaws`, `thclaws-cli` | built outside | `deploy.sh` builds them on the host in a `rust:1-bookworm` container from a `git archive` of the thClaws checkout (CLI features, no GUI libraries; needs `libdbus-1-3` at run time), puts them in `bin/`, and the image copies `bin/` to `/usr/local/bin`. `AGENTBOX_THCLAWS_REF` picks the tag, `AGENTBOX_THCLAWS=0` skips it |

The logins (gh, codex) live in the home volume, so they outlive a rebuild.

### GLM for thclaws and Claude Code (Nat, 2026-12-07: "thclaws set for glm nat-wrw ... both thclaws and claude code?")

- The Z.ai key (m5 `pass glm/nat-wrw`) goes into the box's `~/.config/thclaws/.env` as `ZAI_API_KEY` (0600), piped over ssh and never printed:
  `pass show glm/nat-wrw | head -1 | ssh agentbox 'umask 077; IFS= read -r k; printf "ZAI_API_KEY=%s\n" "$k" > ~/.config/thclaws/.env'`
- thclaws: `~/.config/thclaws/secrets.json` = `{"backend":"dotenv"}` (the box has no keychain), `~/.config/thclaws/settings.json` = `{"model":"zai/glm-5.4"}`.
- Claude Code: `claude-glm` (in `~/.local/bin`) runs `claude` against Z.ai's Anthropic endpoint with that key (glm-5.4, haiku slot glm-5.3-flash). Plain `claude` stays on the Claude token.
- A test bot folder: `~/thclaws-test` (AGENTS.md / CLAUDE.md soul, `.thclaws/settings.json`). Try `thclaws-cli -p "who are you"` and `claude-glm -p "who are you"` there.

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
| login | the link was opened once; the box is the machine `agentbox`, owned by the tailnet's owner. m5 reaches it directly, not through a relay (`tailscale ping`: 1 ms) |
| purrbot over HTTPS | `tailscale serve status` in the box: `https://agentbox.<tailnet>:4748 (tailnet only)`, proxy to `127.0.0.1:4747`. From m5, `/api/working` is 200. `/api/pair` is behind the gate, yet answers m5 without pairing, and its link starts `https://agentbox.<tailnet>:4748/?pair=`. `http://agentbox.<tailnet>:4747` does not connect |
| ssh | `ssh nat@agentbox.<tailnet>` arrives on `tailscale0`; `ssh-keyscan` shows the host key made on the first deploy (same SHA256). The fallback through the host's port 2222 arrives on `eth0` and still answers while the box's tailscale is `Running` |
| herdr | `herdr --machine white-agentbox` (its target is the ssh alias `agentbox`) answers through the box's own tailnet name |
| outgoing | from the box, `https://m5.<tailnet>:4748/api/working` is 200 with no pairing: m5's purrbot trusts the box as the owner |
| Connect | m5's purrbot lists `agentbox` in `/api/peers` (`state: ok`), so the app's Connect offers it |

On m5, `~/.ssh/config` has `agentbox` (the box's own tailnet name, port 22) and `agentbox-white` (white's tailnet name,
port 2222, the fallback), both with the m5 key and `HostKeyAlias agentbox`, so one `known_hosts` line covers both.

Traps met on the way:

- zsh reads `"$H:agentbox/"` as `$H` with the `:a` modifier, so rsync copied into a local folder; write `"${H}:…"`.
- A bundle of `main` alone has no HEAD: Ubuntu's git 2.43 clones it without a checkout ("remote HEAD refers to
  nonexistent ref"), a newer git checks out the only branch. Clone with `-b main`.
- maw-cli's package names its command `maw-js`; white has its own `maw` link, so the image adds one.

## Limits

- One host port, the fallback ssh. The box's own tailnet machine answers ssh (22) and purrbot (4748, HTTPS).
- A container is not a VM: no systemd, no swap of its own, no kernel of its own. `cpus: 4` and `mem_limit: 8g` copy
  agent-os's size.

## More than one box: nsmbox (Nat, 2026-12-11)

Nat: "fresh setup docker compose and let nsm can talk to docker nsm but in docker we use purrbot and nsm on white
purrbot supported too". The same folder makes any number of boxes; `BOX` names one:

```bash
BOX=nsmbox AGENTBOX_SSH_PORT=2223 AGENTBOX_REPOS=Nonsense-Matters-Brewing/nonsense-matters-oracle deploy/agentbox/deploy.sh
```

- The host gets `~/nsmbox`, the compose project `nsmbox` (container `nsmbox`, volumes `nsmbox_home`, `nsmbox_hostkeys`,
  `nsmbox_tsstate`) and a fallback ssh port of its own. agentbox is not touched; each builds its own image (`agentbox:local`, `nsmbox:local`) from this folder.
- The box becomes the tailnet machine `nsmbox` (first start: the login link in `docker logs nsmbox`, or an auth key in
  the host's pass as `tailscale/nsmbox`), with its purrbot on `https://nsmbox.<tailnet>:4748`.
- `AGENTBOX_REPOS` puts the NSM oracle in the box as `~/Code/Nonsense-Matters-Brewing/nonsense-matters-oracle`, from a
  bundle of the checkout on the machine that deploys (the box has no GitHub login). Deploying again fast-forwards it.

Talking to it from an nsm agent, on white, m5 or anywhere on the tailnet:

```bash
PURRBOT_URL=https://nsmbox.<tailnet>:4748 purrbot ask ~/Code/Nonsense-Matters-Brewing/nonsense-matters-oracle "what are you on?"
```

The box logs in as the tailnet's owner, so purrbot on the box trusts the owner's machines without pairing, the same as
agentbox. Add it to a server's `PURRBOT_PEERS` to see its agents on that server's Live board.
