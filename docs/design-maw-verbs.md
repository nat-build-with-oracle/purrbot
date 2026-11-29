# purrbot x maw: hey / wake / stop / serve / god

Measured 2026-11-29 on m5. Option A is built (CLI aliases, commit d2a0561); B and C are not.

```
╔══════════════════════════════════════════════════════════════════════════════════╗
║  PURRBOT x MAW — CAN WE SUPPORT hey / wake / stop / serve / god?      2026-11-29 ║
║  3 of 4 verbs exist today (as maw herdr ...) · stop does not · god site is gone  ║
╚══════════════════════════════════════════════════════════════════════════════════╝

 1 ─ WHAT "maw <verb>" IS TODAY  (maw dev v26.10.3, measured on m5)

   maw hey   ──┐                              herdr plugin (maw-herdr-plugin 15896f2)
   maw wake  ──┼── "default" plugin ────────► maw herdr hey  <target> <msg>
   maw serve ──┘   routes unmatched verbs     maw herdr wake <oracle> [--engine]
   maw stop  ──X   no such verb                maw herdr serve --token-file  :3457
                   nearest: kill (ctrl+c) / close (space)

 2 ─ WHAT PURRBOT ALREADY DOES                 the same jobs, by another road

   maw hey   =  ⌘J SendBar · purrbot send · purrbot ask        (own hub, no herdr)
   maw wake  =  Awaken / New session · Run in herdr            (herdr pane run)
   maw stop  =  Stop button · purrbot stop <session>           (SDK abort)
   maw serve =  purrbot server itself  127.0.0.1:4747           (own API, not maw's)

 3 ─ THE GOD UI  (god.buildwithoracle.com)

   ┌──────────────────────────┐  /api/sessions /api/send  ┌──────────────────────┐
   │ maw-ui  "ARRA Office"    │  /api/feed /ws /api/config│ maw herdr serve      │
   │ Soul-Brews-Studio/maw-ui │ ─────────────────────────►│ :3457 + token        │
   │ federation.tsx = three.js│  same API names, served   │ /api/wake /api/send  │
   │ wrangler "maw-ui-god"    │  by the herdr plugin      │ /ws /ws/pty /mcp     │
   └──────────────────────────┘                           └──────────────────────┘
   site: DOWN (curl 000) · listed "Gone for good" 2026-11-28 · source still in ghq
   maw-ui calls 25 routes; serve has 11 of them. Missing: proxy/*, peer/*, loops/*,
   projects, plugins, ping, pin-info, fleet-config, file, action, oracle/search

 4 ─ THREE WAYS IN  (best first)

   A  purrbot speaks maw     add /api/maw/{hey,wake,stop}: hey = turn to a bot's main,
                             wake = awaken + open in herdr, stop = abort turn / herdr kill.
                             Small. No new server. CLI: purrbot hey|wake|stop aliases.
   B  purrbot calls serve    point purrbot at a running maw herdr serve (token file)
                             for other machines' panes. Medium. Needs the token.
   C  god UI on purrbot      purrbot answers maw-ui's 11 shared routes + /ws, then build
                             maw-ui (local, 127.0.0.1, never Cloudflare) on top.
                             Big. Gets the 3D federation view back.
 ┌ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ┐
   named, not built: maw stop · purrbot /api/maw/* · god UI against purrbot
 └ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ┘
 Sources: maw herdr help · maw-herdr-plugin src/serve · maw-ui src · relic5 2026-11-28

```
