---
version: 1
slug: "web-src-app-tsx"
primary_target: "web/src/App.tsx"
related_targets: []
---

# purrbot web app (Operate)

Scope: the whole purrbot web app: session list, chat view, terminal view switch. Mode: Operate. Build path: code-led.
Audience and job: people who run Claude Code on their own computer; find a session, read it, start or continue one.
Constraints: keep the v0.1 API (`/api/sessions`, `/api/sessions/:id`, `/api/turn` NDJSON). English UI; Thai chat text must render well. Desktop first. 127.0.0.1 only.

## Direction contract

THESIS: purrbot is a sibling of OpenBot and Grok Bot: the familiar agent-messenger shell (list of conversations, bubbles, pill composer), refusing the developer-tool look (no terminal costume in chat view, no IDE chrome).
OWN-WORLD: charcoal ground (#141414 shell, #1c1c1c list, #262626 agent bubble), warm ginger accent (#e8892b) for primary action, focus and the user bubble; each project folder gets its own cat colour from a fixed set of eight, used only on its cat avatar and its selection tint. System sans, one family; mono only for code, paths, ids, tool payloads.
STORY: the visitor sees every session as a cat in a list, picks one, reads it as a conversation, keeps typing; one header switch moves the same session to Terminal view, where the exact resume command waits (live terminal comes later).
FIRST VIEWPORT: left 320 px list: search field, round + New session button, folder filter chips, sessions newest first (cat avatar, title, folder, time, one-line preview). Centre: header pill with the session cat and title, a Chat | Terminal segmented switch in the middle, model and Claude Code version on the right; conversation column max 760 px; pill composer pinned at the bottom with a round ginger send button that becomes Stop while a turn runs.
FORM: the standing exit, the category standard of agent messengers, pinned by the owner; seed: none (pinned) "ui idea based on / openbot / grokbot pleae".
FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
