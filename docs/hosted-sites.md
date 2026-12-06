# Hosted sites: a, b and c on buildwithoracle.com

purrbot's page can also run as a static site on its own subdomain and talk to any purrbot you name with `?host=`.

| site | look | status |
|---|---|---|
| a.buildwithoracle.com | Classic (the page purrbot serves itself) | live |
| b.buildwithoracle.com | Purple (cc-chat-ui look) | designed in Paper, not built yet |
| c.buildwithoracle.com | Claude look | designed in Paper, not built yet |

## Use

```
https://a.buildwithoracle.com/?host=localhost:<port>        # purrbot on this computer
https://a.buildwithoracle.com/?host=https://<machine>       # another machine, through tailscale serve
```

The page stores the choice in localStorage and removes `?host=` from the address bar. Without a stored machine, it
opens a Connect screen. "Change machine" in the sidebar footer forgets the choice.

There is no login. The tailnet is the gate: a remote machine must be reachable over https (tailscale serve), and the
browser allows plain http only for this computer. Chrome asks once to allow local network access.

## Server side

`server.ts` accepts these exact origins (preflight, CORS headers, and the WebSocket origin check):

```
PURRBOT_SITES="https://a.buildwithoracle.com,https://b.buildwithoracle.com,https://c.buildwithoracle.com"   # default
PURRBOT_SITES=""                                                                                          # none
```

There is never a wildcard, and credentials stay off: pairing still decides by address and tailnet login. A page on a
listed site can drive this purrbot the way its own page can, including turns that run with Skip all. Only list sites
you deploy yourself.

## Build and deploy

The build sets `VITE_SITE` and writes to `site-dist/<site>`. It never touches `dist/`, which the running server
serves.

```
VITE_SITE=a bunx vite build --outDir ../site-dist/a --emptyOutDir
rg -o '100\.[0-9]+\.[0-9]+\.[0-9]+|192\.168\.[0-9.]+|ts\.net|/opt/|/Users/' site-dist/a    # must print nothing
bunx wrangler deploy -c deploy/wrangler.a.json
```

The bundle is public, so run the grep before every deploy: no IPs, tailnet names, ports or home paths. Placeholders
in forms use demo names.

`deploy/wrangler.<site>.json` holds a Workers static-assets site with SPA fallback on its custom domain.
