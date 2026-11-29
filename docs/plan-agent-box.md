# Plan: see the agent box (agent-os) from purrbot and the iPad app

Nat 2026-11-29: "agentbox later just plan". Nothing below is built yet.

## What is there today (read-only look, 2026-11-29)

- `agent-os` is on the tailnet (100.96.179.17). It ran the 8 OpenMausBot oracle bots (2026-11-22, relic5).
- `https://agent-os.follow-rankine.ts.net/` (Caddy) answers `{"error":"operator_token_required"}`: a maw dashboard
  API (`maw herdr serve --token-file`), listening on 127.0.0.1:3457/3458 behind Caddy.
- Other listeners: tailnet 8443 and 3414; local 8799/8800 and several high ports (one is likely the OpenMausBot server).
- No agent-os session was running on m5, so nothing was asked of the box. ssh is for looking only (fleet rule).

## Three ways, best first

1. **purrbot on the box** (smallest, same app everywhere): the box's own agent clones purrbot, starts `bun server.ts`,
   `tailscale serve --bg --https=4748 http://127.0.0.1:4747`, runs `purrbot pair`. On the iPad: ⋯ → Pair another
   computer → scan. The app already keeps several computers and switches between them.
2. **OpenMausBot's own phone page**: the box's agent runs `openmausbot pair --phone ios`; add that https link in the app
   (the app opens any https server). Shows the 8 bots in OMB's UI.
3. **The box inside purrbot**: purrbot reads the box's maw dashboard API with an operator token (kept in pass, never
   in the browser), and shows the box's herdr panes and agents as a "machine" in the sidebar, like herdr machines.

## Steps when we do it

- Wake the agent-os oracle (herdr, its own session) and give it option 1 as its task, report back by pane id.
- Confirm which local port is OpenMausBot (8799/8800?) before option 2.
- Option 3 needs a token-file reader in purrbot and a read-only view first; writes (hey/wake) only after a look.
