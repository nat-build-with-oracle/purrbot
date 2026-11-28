# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

React + Tailwind CSS on Vite, served by the existing Bun server (`server.ts`) on 127.0.0.1. Chosen by the owner
(2026-11-28: "react tailwind / impeccable").

## Users

People who already use Claude Code on their own computer and install purrbot themselves. They run several Claude Code
sessions across many project folders and want one place to see them, read them, and keep talking to them. Desktop
browser first; mobile is later.

## Product Purpose

A web interface for Claude Code built on the Claude Agent SDK. It lists every Claude Code session on the machine,
loads any one of them, and lets the user start a new session or continue an old one. Success: a user finds the
session they want in seconds, reads what happened without squinting at a terminal, and keeps working from the browser.

## Positioning

- Every session on the machine in one place (the SDK's `listSessions()`), not one terminal per session.
- Easier to read than a terminal: messages, thinking, and tool calls laid out for reading.
- Two views of the same session, switched from the header: **Chat view** (purrbot's own UI over the SDK) and
  **Terminal view** (the real Claude Code terminal for that session). The owner pointed at Heeler
  (github.com/ZingerLittleBee/Heeler, an iOS agent console for herdr: console list, live terminal, composer) and the
  older ARRA Claude Code chat UI (nat-build-with-oracle/idea-11sep-fri2026-cc-chat-ui) as the references.
- Choose the brain: Claude Code first, with gateways such as Z.ai GLM as an option, not tied to one account.

## Operating Context

The user runs purrbot locally next to their terminal and editor. Sessions live in `~/.claude/projects/*/<id>.jsonl`;
purrbot reads them through the SDK and writes new turns through `query()` (with `resume` for an existing session).
Claude Code itself must be installed and signed in (or pointed at a gateway) on the same machine.

## Capabilities and Constraints

- v0.1 API (keep): `GET /api/sessions?dir=&limit=`, `GET /api/sessions/:id`, `POST /api/turn` streaming NDJSON events
  `init`, `delta`, `assistant`, `user`, `result`, `error`.
- Plain by design for now: one `query()` per turn; no background sessions.
- Bots: a repo with all its worktrees (`<repo>/wt/<slug>`, `~/.herdr/worktrees/<repo>/<slug>`, `.claude/worktrees/<slug>`).
  A path with a `<name>-oracle` segment is an Oracle ("Nexus Oracle") and gets its own section.
- One Claude Code for both views: the installed `claude` (or `PURRBOT_CLAUDE`). Model picker from
  `supportedModels()` plus a Claude Code arguments field (Heeler's "Arguments"); both go to `query()` and `claude`.
- Credentials per folder: server env, the folder's `.envrc` (direnv), or a `maw token` name.
- Tool approvals are not built yet: tools that need permission are denied and the result names them.
- Terminal view: the real `claude` in a Bun PTY over a WebSocket, rendered by ghostty-web; sessions live in herdr attach with `herdr agent attach`.
- Serve on 127.0.0.1 (or a tailnet address); never a public listener.
- UI language: English first. Chat content can be any language (Thai is common), so Thai text must render well.

## Brand Commitments

- Name: **purrbot**, part of the Cat Lab Bot family (cat theme).
- Not an official Anthropic product; say so where the app describes itself.

## Evidence on Hand

- Real sessions on the owner's machine (not for screenshots that leave the machine).
- Test sessions in `/opt/tmp/purrbot-test` (glm-5.4 runs on 2026-11-28).
- No users, testimonials, or benchmarks yet; do not invent any.

## Product Principles

1. Find the session first: the list is the home screen, newest first, filterable by folder.
2. Reading beats raw output: the same transcript, laid out to be read.
3. The terminal is always one click away: chat and terminal are two views of one session.
4. Honest state: show which model and Claude Code version answered, what was denied, and when a turn failed.
5. Local and private by default.
