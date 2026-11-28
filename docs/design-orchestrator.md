# Orchestrator: one main agent per bot, many worktree agents (design, not built)

Status: proposal, 2026-11-28. Based on what the fleet already does in herdr (relic5 trace 6f22288a04).

## What already exists in herdr

- **⌘J** (Neo, 2026-09-20): WezTerm sends F11, herdr opens a popup (`herdr-ask --layout`). A mini map of the tab
  picks one pane, or all; the line goes out with `herdr agent prompt <pane> "<line>"`.
- **⌘L** (LarisCo, 2026-10-31): first host-only (it finds the host by its folder, because pane ids change), then
  `herdr-wtcast`: one line to every agent of the focused repo, meaning the main checkout and every worktree space
  nested under it. Default is all; left/right picks one. Agents receive `[⌘L from <pane> → all <repo>] …`.
- **Remote** (arraxccdc, 2026-11-04): pressing ⌘J / ⌘L again inside the box adds the same folder on other machines.
- Nat, 2026-09-13: "each herdr session should be an oracle session".

## The concept in purrbot

```
Bot (oracle)                     e.g. Viral Oracle
 ├─ Main      one session, the host. Default target. Knows the team, owns the plan.
 ├─ wt: thai-quote-cards    worktree session(s)
 ├─ wt: storyboard-tool
 └─ wt: meta-video-recap
```

- **Main session per bot.** One session is marked main (pinned in bot.json / the workspace file as
  `mainSession`). If none is set, the newest session in the bot's main checkout is main. A "Make main" menu item
  moves it.
- **Send bar (the ⌘J / ⌘L of purrbot).** A key (⌘J in the web app) opens a popup over any page:
  `→ Main` (default), `→ all of <bot>` (main + every worktree), or one picked worktree; ⌘J again adds
  remote machines later. Enter sends.
- **Delivery.** A purrbot session gets a chat turn (queued if busy); a session live in herdr gets
  `herdr agent prompt` (purrbot already does this for live panes). The line is tagged
  `[from purrbot → all <bot>]` or `[from purrbot]`, so the agent knows who sent it and to whom.
- **Main orchestrates.** Main's system prompt (soul append) lists its worktree sessions with their branch and
  last line, and purrbot gives it one tool (or CLI: `purrbot send --bot <id> --to <worktree|all> "…"`) to hand work
  down. Worktree agents report back to main the same way, never to each other.
- **Sidebar.** Main shows a crown on the bot row; worktrees stay under it as today.

## Suggested order

1. `mainSession` per bot + "Make main" + crown in the sidebar.
2. Send popup (⌘J): Main / all / one, for purrbot sessions and herdr-live panes. Tagged lines.
3. `purrbot send` CLI + `/api/send` so main (and Nat's other agents) can fan out work.
4. Main's prompt lists its worktrees; report-back convention.
5. Remote machines (same folder on other machines), via the agent on that machine.
