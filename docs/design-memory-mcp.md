# Memory over MCP: design (draft, not built)

Status: proposal, 2026-11-28. Nothing here is implemented yet except what "Today" lists.

## Today

- A bot's brain is its ψ/ notes made searchable with maw brain (local EmbeddingGemma via Chippy).
- Before every chat turn purrbot searches the brain with the user's message and appends the top hits to the
  system prompt ("recall"). The model never decides to look anything up; it gets what purrbot found.
- purrbot shells out to the `maw brain` CLI. It does not embed the engine.

## The question

Should the model query memory itself, through MCP, and should memory be a server we attach?

## Proposal: one memory MCP server per purrbot host, attached to every turn

```
purrbot server (Bun, :4747)
  ├─ /api/turn  ── Agent SDK query({ mcpServers: { memory: { type: "http", url: "http://127.0.0.1:4747/mcp/memory?bot=<key>" } } })
  └─ /mcp/memory   (Streamable HTTP MCP, served by purrbot itself)
        tools:
          memory_search(query, k=8, scope="bot"|"team"|"all")   → hits with where/score/text
          memory_recent(days=7)                                  → what this bot did lately (sessions, notes)
          memory_note(text, topic)                               → append a note to ψ/memory/learnings (then rebuild later)
          memory_sources()                                       → which brains this bot can read, with sizes
        backend: maw brain search --json on the bot's .brain (and the team's brains for scope=team)
```

Why one server inside purrbot rather than a separate process:
- purrbot already knows each bot's folder, its brain, its workspace and teammates. The MCP endpoint only needs a
  `bot` parameter to scope.
- It is dynamic: the list of brains and bots changes when a workspace is imported or a bot is awakened, and the
  same endpoint serves the new state with no reconfiguration.
- Nothing new to install or keep running; the Agent SDK supports HTTP MCP servers per query.

Recall stays, as the cheap default: the first turn of a session (or every turn, configurable) still gets the
top 3-5 hits appended, so the bot knows something before it asks. MCP adds depth on demand: the model can search
again with better words, look at a teammate's memory, or write a note.

## Attaching other memory servers ("attach a server for memory")

A workspace (or a single bot) can list extra MCP servers, merged into the turn's `mcpServers`:

```json
"memory": {
  "brain": true,                                  // purrbot's own /mcp/memory (default on)
  "servers": [
    { "name": "relic5", "type": "http", "url": "https://<relic5 host on the tailnet>/mcp" },
    { "name": "arra",   "type": "http", "url": "http://127.0.0.1:47778/mcp" }
  ]
}
```

- Stored in the workspace file (team-wide) or `.purrbot/bot.json` (one bot).
- Tokens never go in these files: a server's credentials come from `pass` by name at spawn time, like maw tokens.
- The Bot settings drawer gets a "Memory" section: brain on/off, attached servers with a test button
  (calls the server's tools/list and shows the tools).

## What Codync does (for comparison)

- `host/crates/memory`: MEMORY.md + topic notes in SQLite, compaction, and "dreaming" between turns, where a model
  proposes edits and deterministic rules keep only those that cite the user's own words.
- `host/src/agent/gear`: reads the MCP servers an agent already has (Claude's ~/.claude.json etc.) and shows them;
  it does not add its own memory MCP server.
- Takeaway worth borrowing: write-back with evidence (a note must quote the conversation it came from).

## Suggested order

1. `/mcp/memory` with `memory_search` + `memory_sources` (read-only), attached to every turn; keep recall.
2. Bot settings → Memory section (brain on/off, attached servers, test).
3. `memory_note` with evidence (quote + session id), and a "rebuild brain" after N new notes.
4. Team scope: search teammates' brains (workspace bots), with the hit labelled by bot.

Open questions for Nat: should notes the model writes go straight into ψ/ (committed by the bot later) or into a
review queue first? Should relic5 be attached to every bot by default, or only to chosen ones?
