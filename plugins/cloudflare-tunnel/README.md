# Cloudflare tunnel plugin

A public https address for this purrbot through `cloudflared`, switched on and off in Settings → Plugins or with
`purrbot plugins on|off cloudflare-tunnel`. cloudflared runs as the plugin's child and stops with it.

```bash
brew install cloudflared                   # once
purrbot plugins on cloudflare-tunnel       # a quick tunnel: prints https://<words>.trycloudflare.com
purrbot plugins run cloudflare-tunnel renew   # a new address; the old one stops working
purrbot plugins off cloudflare-tunnel
```

## Two kinds

| | Settings | Address |
|---|---|---|
| Quick | nothing | a new random `https://<words>.trycloudflare.com` each start; no Cloudflare account |
| Your own | Tunnel token + Hostname | the hostname you routed to the tunnel in the Cloudflare dashboard |

For your own tunnel, keep its token in `pass` (`pass insert cloudflare/tunnel-m5`) and put the entry's **name** in
the Tunnel token field. purrbot reads it when the plugin starts and cloudflared gets it as `TUNNEL_TOKEN` in its
environment: never on a command line, never in config.json, never in the log.

## Who gets in

The address is public. A visitor through it counts as remote to purrbot's pairing gate (`pair.ts`, `viaCloudflare`):
they see only the pairing page until they pair with the link from `purrbot pair`, and a tailnet login header they send
counts for nothing. That check is in purrbot's core, so it holds even for a cloudflared started by hand.

## Notes

- The tunnel points at `http://127.0.0.1:<purrbot's port>`.
- `CLOUDFLARED_BIN` picks another cloudflared; the tests use a stand-in that opens nothing:
  `bun test plugins/cloudflare-tunnel`.
