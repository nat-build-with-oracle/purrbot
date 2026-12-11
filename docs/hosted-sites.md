# Hosted sites: ginger, lilac and flame on buildwithoracle.com

purrbot's page can also run as a static site on its own subdomain and talk to any purrbot you name with `?host=`.

| site | look | status |
|---|---|---|
| ginger.buildwithoracle.com | Classic (the page purrbot serves itself) | live |
| lilac.buildwithoracle.com | Purple (cc-chat-ui look), Siamese cats | live: colours, font, cats, the new sidebar |
| flame.buildwithoracle.com | Claude look, Siamese cats | live: colours, fonts, dark default, cats, the new sidebar, no top bar |

Each site is named for the cat its look wears (Nat 2026-12-06: "make cool name not a b c"): purrbot's own ginger cat
for Classic, the lilac point Siamese for Purple, the flame point (coral on cream) for the Claude look. The first names,
a, b and c, are deleted.

## Use

```
https://ginger.buildwithoracle.com/?host=localhost:<port>        # purrbot on this computer
https://ginger.buildwithoracle.com/?host=https://<machine>       # another machine, through tailscale serve
```

The page stores the choice in localStorage and removes `?host=` from the address bar. Without a stored machine, it
opens a Connect screen. "Change machine" in the sidebar footer forgets the choice.

### Finding a machine without typing

The Connect screen looks by itself (`discover.ts`):

1. purrbot's default port on this computer, and every machine this browser used, with how each answers now. One on
   this computer is tried as `localhost` and as `127.0.0.1` (a server on 127.0.0.1 does not answer when localhost
   means ::1).
2. The first purrbot that answers is asked for its tailnet: `GET /api/peers` (`server/http/tailnet.ts`). That server reads
   `tailscale status` and tries every online machine's https address itself (tailscale serve: port 443, its own
   PORT+1, and the default 4748), plus `PURRBOT_PEERS`, with the page's Origin. Each row says what a click would do:
   usable, asks for pairing, or does not allow this site yet (an older purrbot, or the site missing from PURRBOT_SITES).
3. When exactly one of those answers (this computer, or a machine this browser used), the page connects to it. Not
   after "Change machine": then it only lists.

The page holds one port: purrbot's default on this computer (Nat 2026-12-06, "auto detect?", asked again after being
told it needs this). It reaches only the visitor's own machine, since purrbot listens on 127.0.0.1. The tailnet port,
IPs and tailnet names are never in the page; they come from `/api/peers` at runtime. A purrbot on another port is found
once it was used, or from purrbot's own page: **Settings → Open on a site** links to the three sites with this purrbot
already picked (`?host=` carries the address).

There is no login. The tailnet is the gate: a remote machine must be reachable over https (tailscale serve), and the
browser allows plain http only for this computer. Chrome asks once to allow local network access.

## Server side

`server.ts` accepts these exact origins (preflight, CORS headers, and the WebSocket origin check):

```
PURRBOT_SITES="https://ginger.buildwithoracle.com,https://lilac.buildwithoracle.com,https://flame.buildwithoracle.com"   # default
PURRBOT_SITES=""                                                                                                         # none
```

There is never a wildcard, and credentials stay off: pairing still decides by address and tailnet login. A page on a
listed site can drive this purrbot the way its own page can, including turns that run with Skip all. Only list sites
you deploy yourself.

## Build and deploy

`scripts/build-site.ts` builds one site into `site-dist/<site>` with `VITE_SITE` set. It never touches `dist/`, which
the running server serves. lilac and flame get the Siamese icons from `web/site-icons/siamese/`. The bundle is public,
so the script fails if it finds an IP, a tailnet name, a port or a home path. The one port it lets through is the
default on this computer (`localhost` / `127.0.0.1`), for the Connect screen.

```
bun scripts/build-site.ts ginger && bunx wrangler deploy -c deploy/wrangler.ginger.json
bun scripts/build-site.ts lilac  && bunx wrangler deploy -c deploy/wrangler.lilac.json
bun scripts/build-site.ts flame  && bunx wrangler deploy -c deploy/wrangler.flame.json
```

`deploy/wrangler.<site>.json` holds a Workers static-assets site with SPA fallback on its custom domain.

## Looks

Every look is in this repo, so every site can wear any of them. A site only sets the default:

| look | default on | colours |
|---|---|---|
| Classic | ginger, and the page purrbot serves itself | warm paper, ginger |
| Purple | lilac | cc-chat-ui's Pop colours, Avenir Next |
| Claude look | flame | claude.ai's colours, Inter and Source Serif 4, dark |
| Build with Oracle | (no site yet) | buildwithoracle.com: night navy, slate borders, oracle green, purr green, bot blue wordmark |

**Built-in looks:** purrbot's own page wears every look too, so a box can serve all of them itself, already
connected and with no site server: `https://<box>:4748/?look=purple` (or `claude`, `oracle`, `classic`). The choice is
kept like Settings → Look and dropped from the address bar.

**Settings → This browser → Look** picks another look. The choice is kept in this browser (localStorage
`purrbot-look`), and the page reloads, because a look changes the frame (sidebar, top bar, cats), not only the colours.
A new look starts in its own default theme. `look.ts` holds the list; `LOOK`, `NEW_FRAME` (every look but Classic)
and `DARK_BY_DEFAULT` replace the old per-site checks.


- **Purple:** `[data-skin="purple"]` in `styles.css` swaps the colour tokens for cc-chat-ui's exact Pop colours,
  light and dark, and sets the Avenir Next font.
- **Siamese cats (every look but Classic):** `cat.tsx` swaps the flat coats for six Siamese cats that Codex drew (seal, chocolate,
  blue, lilac, flame, cream; one per bot, chosen from its folder name). The blue point is the brand mark.
- **Claude look:** `[data-skin="claude"]` sets claude.ai's colours, dark by default with a calm light one, and
  claude.ai's light button with black text as the primary fill. Inter is the UI font. Source Serif 4 sets the page
  headings, the wordmark and the assistant's reading text. Both fonts are self-hosted (`skin-claude.css`, loaded only
  when the Claude look is on).
- **Build with Oracle:** `[data-skin="oracle"]`, read from buildwithoracle.com's live CSS: `#22c55e` / `#4ade80` green on
  night navy, slate borders, the system font, and the wordmark in two solid colours: purr in the green, bot in the blue of "oracle". Dark by default.
- **The newer frame (every look but Classic), the sidebar:** `SiteSidebar.tsx`, drawn from the Paper designs: New chat (⇧⌘O), Search (⌘K, the
  command palette), Live board, Bots, Team / Rooms / Tasks (in a workspace), Workspaces, then History (pinned first,
  then the newest) and a footer with the machine (`/api/info` `machine`) and Settings. The bell and the Debug switch
  sit in the brand row; a click on the wordmark switches workspace. Media, Artifacts and Scheduled are designed as
  planned features and get their rows when they exist. Classic keeps `Sidebar.tsx`, since it is also the page
  purrbot serves itself.
- **Claude look, the page frame:** content pages have no top bar; each page draws its own heading (the Live board
  shows its count). Chat pages keep a slim bar: the title and the Chat / Terminal switch. New chat has only the panel
  button, puts the greeting and the box in the middle of the page, and offers "Open in a terminal" beside the hint
  line; the switch appears once a terminal is open. The theme switch lives in Settings.
- **Purple, the page frame:** the top bar carries the page title, with a "Bots ›" crumb on bot pages and New bot,
  and the Chat / Terminal tabs only on a session (or once a terminal is open). The bell shows only while something
  waits or a note is unread. Proof and Your data sit under Settings, as tabs.
- **The newer frame, Connect:** the blue point cat on a card, the address box and recent machines (Paper design c · 04).
- **Hooks:** the big page headings carry `page-title`, and the wordmark carries `brand-name`, so a look can restyle
  them. Classic gives them no style. `--ginger-hover` is the hover colour of the primary fill in every look.

## Design match (Paper)

The Purple and Claude looks follow the Paper file's pages one by one: New chat, Conversation, Terminal, Bots, the bot
page, New bot, Team, Rooms, Tasks, Workspaces, the Live board, Settings, Your data and Proof. Classic is unchanged.
Checked by screenshotting the dev server at 1280 x 800 against the design frames; layout lands within 1-2 px on
the chat pages. Some controls the designs leave out were kept and moved, not dropped: the bell (Purple: only while
something waits), the Debug switch (the brand row), Proof and Your data (Settings tabs), the herdr tree (a fold under
the Live board), and the full process command (the tooltip of the shortened line).

**Demo data for screenshots:** `scripts/seed-demo.py` fills a test purrbot (never your own HOME) with demo bots,
a team charter, sessions, rooms, tasks and proof rows: `PURR_TEST_HOME=/tmp/purr-test-home PURR_API=http://127.0.0.1:4799
python3 scripts/seed-demo.py`. It refuses port 4747 and your real HOME.

## Code layout

No source file is over 500 lines and no component over 400 (Nat, 2026-12-07). The big pages keep their entry file
and import path, and their parts live in a folder named for the area: `app/`, `chat/`, `workspace/`, `newbot/`,
`team/`, `rooms/`, `settings/`, `herdr/`, `awaken/`, `brain/`, `sidebar/`. The split was checked by screenshotting
every page in the three looks before and after; they match to the pixel noise of two runs of the same build.
