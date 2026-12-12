# CLI engines: claude -p and omp -p, resume by session id (plan)

Status: plan, 2026-11-29. Both CLIs tested for real (two turns each, the second with `--resume <id>`).

```
╔══════════════════════════════════════════════════════════════════════════════╗
║  PURRBOT + CLI ENGINES - claude -p and omp -p, resume by session id    plan  ║
║  both tested 2026-11-29: 2 CLIs · 2 turns each · resume kept same id · OK    ║
╚══════════════════════════════════════════════════════════════════════════════╝

 1 ─ PROOF  (ran in /opt/tmp/nexus/ptest)
   claude -p --output-format stream-json --verbose "...remember 7777"
        first line system/init session_id e3dbba49    answer PONG2   OK
   claude -p ... --resume e3dbba49 "what number?"     answer 7777    OK
        same id, same file ~/.claude/projects/<dir>/<id>.jsonl
   omp -p --mode json "...remember 4242"
        first line {"type":"session","id":"01a224fb"} answer PONG1   OK
   omp -p --mode json --resume 01a224fb "what number?" answer 4242   OK
        same id, file ~/.omp/agent/sessions/<dir>/<time>_<id>.jsonl

 2 ─ WHERE IT PLUGS IN  (one new engine kind beside the SDK)
                         POST /api/turn {engine, sessionId, prompt}
                                        │
              ┌─────────────────────────┼─────────────────────────┐
              ▼                         ▼                         ▼
       sdk (today)               cli:claude                cli:omp
       query() pool/oneshot      spawn claude -p           spawn omp -p
       canUseTool cards          --resume <id>             --resume <id>
                                 stream-json out           --mode json out
              │                         │                         │
              └──────────► one event shape for the page ◄─────────┘
                           text · thinking · tool start/end · result · id
                           (adapter per CLI: server/engines/cli-claude.ts, cli-omp.ts)

 3 ─ EVENT MAP  (what each adapter translates)
   page event      claude -p stream-json          omp --mode json
   session id      system/init .session_id        session .id (line 1)
   text delta      stream_event (with             message_update
                   --include-partial-messages)    .assistantMessageEvent
   tool start      assistant tool_use block       tool_execution_start
   tool output     user tool_result block         tool_execution_update/end
   done            result (+cost, usage)          agent_end

 4 ─ WHAT IS DIFFERENT FROM THE SDK  (the honest gaps)
   approvals    -p cannot ask a person mid-turn.   claude: --permission-mode
                Skip all / acceptEdits only, or    omp: --approval-mode
                a permission-prompt MCP tool  - -  yolo|write
   warm pool    -p is one process per turn         omp --mode rpc stays up:
                (= oneshot). omp rpc can be warm - - like the pool, later
   stop         kill the child (SIGINT)            same for both
   sessions     claude -p: same jsonl as today,    omp: own store, NOT in
                sidebar sees it as-is              listSessions  - -  needs
                                                   an omp session lister

 5 ─ BUILD ORDER
   a  engine field per bot/folder: sdk | cli:claude | cli:omp   (prefs)
   b  server/engines/cli-claude.ts: spawn, parse stream-json, --resume, kill = Stop
   c  cli-omp.ts: same for omp (omp-zai env), session id from line 1
   d  omp sessions in the sidebar: read ~/.omp/agent/sessions/<dir>/
   e  later: omp --mode rpc as its warm pool; MCP permission prompt

 LEGEND  OK = ran today · - - = named, not built · <dir> = cwd with / -> -
 omp 19.2.1 · claude via Z.ai glm-5.4 (start-glm env) · ptest/*.jsonl
```

Both CLIs keep the conversation in a jsonl file named by the session id, and `--resume <id>` continues it with the same id. So purrbot can drive them the way it drives the SDK today: one child process per turn, events parsed from stdout, the id taken from the first line. What -p cannot do is ask a person for approval mid-turn, so these engines run with a permission mode set up front. omp keeps its sessions in its own store, which the sidebar does not read yet.

## Built (2026-11-29): a + b

- Engine `cli` in Settings (and `engine: "cli"` on a single `/api/turn`): `server/engines/cli-claude.ts` spawns
  `claude -p --input-format stream-json --output-format stream-json --verbose --include-partial-messages
  --permission-mode <mode> [--resume <id>] [--model] [--append-system-prompt]`, writes the user message
  (text or image blocks) on stdin, and yields the JSON lines into the same turn loop as the SDK.
- Tested through purrbot: turn 1 `CLI-PONG.` (new id d13b8628), turn 2 with `--resume d13b8628` answered
  `banana`, Stop killed the child (1 process before, 0 after, result `error_during_execution`).


## Built (2026-11-29): c + d, and the engine per folder

- `server/engines/omp.ts`: engine `omp` spawns `omp-zai` (or `omp`) `-p --mode json --no-title --approval-mode
  always-ask|write|yolo --cwd <dir> [--resume <id>] [--append-system-prompt]` with stdin closed, and turns omp's
  events into the SDK's shapes (session -> system/init, text/thinking deltas -> stream_event, message_end ->
  assistant / tool_result, agent_end -> result).
- Sessions: `listOmpSessions` reads ~/.omp/agent/sessions/<dir>/*.jsonl (head only, cached by mtime: 124 sessions
  in 11 ms cold, 2 ms warm) and `/api/sessions` merges them by time with `engine: "omp"`; `/api/sessions/:id`
  reads an omp transcript into the same blocks. The sidebar marks them `omp`; Terminal opens them with omp;
  Fork / Run in herdr refuse them (409, Claude transcripts only).
- Engine per folder: `prefs.engine[cwd]` (pool | oneshot | cli | omp), picked in the composer ("Engine"); an omp
  session always continues with omp. Order: the turn's own engine > omp session > folder > Settings.
- Tested through purrbot: OMP-PONG (new id 01a2250a), resume with no engine given -> omp again -> "Teal.", a bash
  tool call in Skip all (tool_use + tool_result shown), Stop (1 omp process before, 0 after), history in the page.
- Still open: e (omp --mode rpc as a warm pool, an MCP permission prompt for -p).

## Built (2026-11-29): approval cards for claude -p

- With Ask me / Accept edits, `claude -p` runs with `--permission-prompts host --permission-prompt-tool
  mcp__purrbot__approve --mcp-config {...}`: `mcp/approve.ts` (a stdio MCP server, one tool) POSTs each question to
  `/api/approvals/ask` with the turn id; purrbot answers with the turn's own approval handler, so the page shows the
  same Allow / Deny card (and Skip all / "always" work as in the SDK engines).
- claude 2.1.3xx has no `default` permission mode (manual | acceptEdits | auto | ...). `default` fell back to the
  settings' mode (auto) and nothing was asked; purrbot's Ask me now maps to `manual`.
- Tested: Write in a folder set to Ask -> card -> Allow -> file written; again -> Deny -> "The human said no.",
  no file. (echo ran without a card: claude treats it as read-only.)
- Still open: omp approvals (its -p mode refuses instead of asking; --mode acp/rpc could ask) and an omp warm process.

## Built (2026-11-29): omp models in the picker

- `/api/omp/models` (cached 10 min): omp's roles first (`omp config get modelRoles`, e.g. default =
  `zai/glm-5.4:high` from ~/.omp/agent/config.yml), then every chat model `omp models ls` knows (models.yml
  providers such as zcredit, built-ins such as zai, copilot): 92 entries in ~1 s.
- When the engine is omp (an omp session, or the folder / Settings engine), the composer's model picker lists
  them and the choice is kept under `omp:<bot>`, apart from the Claude choice. `ompTurn` passes `--model` only
  for an omp selector (provider/id[:thinking]).
- omp-zai fix: with `--model`, `"${model[@]}"` of an empty array failed under bash 3.2 `set -u`
  ("model[@]: unbound variable"); now `${model[@]+"${model[@]}"}` (backup omp-zai.bak-20261129).
- Tested: turn on the omp session with model zai/glm-5.4:low -> `--model zai/glm-5.4:low` in omp.spawn,
  answer PICKED-MODEL-OK; the picker shows the role and the zai models. zcredit timed out: its local proxy
  (127.0.0.1:8231) did not answer, outside purrbot.

## Built (2026-11-29): omp over ACP (approval cards + warm process)

- `server/engines/omp-acp.ts` (since 2026-12-12 `server/engines/acp.ts`, the ACP client for every ACP engine): engine omp now talks ACP to `omp-zai acp` (JSON-RPC on stdio): initialize, `session/new` or
  `session/resume <id>` (no replay), `session/set_config_option` model / thinking (`zai/glm-5.4:low` is split),
  `session/prompt`; `session/cancel` = Stop. Updates (agent_thought_chunk, agent_message_chunk, tool_call,
  tool_call_update) become SDK-shaped messages.
- Approvals: omp's `session/request_permission` goes to the turn's own approval handler: the same card;
  allow -> allow_once (allow_always with "always"), deny -> reject_once. Accept edits allows kind "edit" itself.
- Warm: one omp process per folder stays up 5 min after a turn (PURRBOT_WARM_MS for tests), closed when idle.
  `/api/pool/omp` lists them. `PURRBOT_OMP_PRINT=1` falls back to `omp -p`.
- Tested: two turns on 01a2250a, 2.6 s then 1.4 s on the same process, both remembered "Teal"; folder set to Ask
  -> bash card -> Allow (ran) / Deny ("Tool call rejected by user", REFUSED); a new session via ACP (in the list,
  marked omp); Stop -> error_during_execution, process kept warm; idle close after 3 s in a test run.
- All of the plan (a-e) is built.
