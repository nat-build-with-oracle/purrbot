# Hosted sites: a, b and c on buildwithoracle.com

purrbot's page can also run as a static site on its own subdomain and talk to any purrbot you name with `?host=`.

| site | look | status |
|---|---|---|
| a.buildwithoracle.com | Classic (the page purrbot serves itself) | live |
| b.buildwithoracle.com | Purple (cc-chat-ui look), Siamese cats | live: colours, font, cats, the new sidebar |
| c.buildwithoracle.com | Claude look, Siamese cats | live: colours, fonts, dark default, cats, the new sidebar, no top bar |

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

`scripts/build-site.ts` builds one site into `site-dist/<site>` with `VITE_SITE` set. It never touches `dist/`, which
the running server serves. Sites b and c get the Siamese icons from `web/site-icons/siamese/`. The bundle is public,
so the script fails if it finds an IP, a tailnet name, a port or a home path.

```
bun scripts/build-site.ts a && bunx wrangler deploy -c deploy/wrangler.a.json
bun scripts/build-site.ts b && bunx wrangler deploy -c deploy/wrangler.b.json
bun scripts/build-site.ts c && bunx wrangler deploy -c deploy/wrangler.c.json
```

`deploy/wrangler.<site>.json` holds a Workers static-assets site with SPA fallback on its custom domain.

## Looks

- **b, Purple:** `[data-skin="purple"]` in `styles.css` swaps the colour tokens for cc-chat-ui's exact Pop colours,
  light and dark, and sets the Avenir Next font.
- **b and c, Siamese cats:** `cat.tsx` swaps the flat coats for six Siamese cats that Codex drew (seal, chocolate,
  blue, lilac, flame, cream; one per bot, chosen from its folder name). The blue point is the brand mark.
- **c, Claude look:** `[data-skin="claude"]` sets claude.ai's colours, dark by default with a calm light one, and
  claude.ai's light button with black text as the primary fill. Inter is the UI font. Source Serif 4 sets the page
  headings, the wordmark and the assistant's reading text. Both fonts are self-hosted (`skin-claude.css`, loaded on c
  only).
- **b and c, the sidebar:** `SiteSidebar.tsx`, drawn from the Paper designs: New chat (⇧⌘O), Search (⌘K, the
  command palette), Live board, Bots, Team / Rooms / Tasks (in a workspace), Workspaces, then History (pinned first,
  then the newest) and a footer with the machine (`/api/info` `machine`) and Settings. The bell and the Debug switch
  sit in the brand row; a click on the wordmark switches workspace. Media, Artifacts and Scheduled are designed as
  planned features and get their rows when they exist. Classic keeps `Sidebar.tsx`, since it is also the page
  purrbot serves itself.
- **c, the page frame:** content pages have no top bar; their heading is in the page (Rooms and Tasks get one from
  `App.tsx`, the Live board shows its count). Chat pages keep a slim bar: the title and the Chat / Terminal switch.
  New chat puts the greeting and the box in the middle of the page. The theme switch lives in Settings.
- **b and c, Connect:** the blue point cat on a card, the address box and recent machines (Paper design c · 04).
- **Hooks:** the big page headings carry `page-title`, and the wordmark carries `brand-name`, so a look can restyle
  them. Classic gives them no style. `--ginger-hover` is the hover colour of the primary fill in every look.
