# purrbot plugins

Extra pieces purrbot runs beside itself. Each plugin is a folder here (or in `~/.config/purrbot/plugins`), and each
one that is turned on runs as its **own process**. Off means not running at all: nothing of it is loaded into
purrbot. purrbot's core knows no plugin by name; it only finds folders, starts and stops them, and shows what they
report.

| Plugin | What it does |
|---|---|
| [`mqtt`](mqtt/README.md) | publishes what every live session is doing (needs you, working, idle) to an MQTT broker |
| [`cloudflare-tunnel`](cloudflare-tunnel/README.md) | a public https address for this purrbot through cloudflared, quick or your own tunnel |
| [`signin-google`](signin-google/README.md) | a Sign in with Google button: Google proves who someone is, purrbot decides their role |
| [`signin-tailnet`](signin-tailnet/README.md) | tailnet logins as a way in (on until turned off): tailscale serve names who is asking, purrbot decides their role |
| [`thclaws`](thclaws/README.md) | an engine: turns run on thClaws (the `thclaws` CLI) instead of Claude Code, picked per folder or in Settings |

## Turn one on or off

- **Settings → Plugins** (or `#/plugins`): a switch per plugin, applied at once. Open a plugin to fill in its
  settings, press its buttons (Send a test message, New address) and read its log.
- **CLI:**

  ```bash
  purrbot plugins                                   # what is there, on or off, and what each says
  purrbot plugins on cloudflare-tunnel              # waits until it is up, prints the address
  purrbot plugins set mqtt url=mqtt://127.0.0.1:1883 prefix=fleet/m5
  purrbot plugins run mqtt test
  purrbot plugins off cloudflare-tunnel
  ```

- **config.json:** `~/.config/purrbot/config.json` keeps the switches under `"plugins"`:
  `{"mqtt": {"on": true, "settings": {"url": "mqtt://127.0.0.1:1883"}}}`. purrbot starts the plugins that are on when
  it starts.

A plugin stops when purrbot stops: its stdin closes and it exits, even if purrbot was killed with `kill -9`.

## Write a plugin

A folder with two files:

```
plugins/hello/
  plugin.json
  index.ts
```

**plugin.json** says what the plugin is and what Settings shows for it:

```json
{
  "id": "hello",
  "name": "Hello",
  "version": "1.0.0",
  "description": "Says hello every minute.",
  "entry": "index.ts",
  "warning": "Optional: shown in amber before and while it is on.",
  "fields": [
    { "key": "name", "label": "Name", "placeholder": "Nat", "note": "Who to greet." },
    { "key": "tokenRef", "label": "Token", "type": "pass", "placeholder": "hello/token" }
  ],
  "actions": [{ "id": "wave", "label": "Wave now" }]
}
```

- `id`: lowercase letters, digits and `-`. The first folder with an id wins (purrbot's own `plugins/` first).
- `fields`: text settings. `"type": "pass"` holds the **name** of a `pass` entry: purrbot reads the entry when the
  plugin starts and hands the value over, so no secret is ever written to config.json. Changing a setting of a
  plugin that is on restarts it.
- `actions`: buttons in Settings (and `purrbot plugins run <id> <action>`), only while the plugin is on.
- `provides`: what the plugin is for. `["service"]` (the default) runs beside purrbot; `["signin"]` is a way to sign in
  (below), with `"signin": {"kind": "redirect", "label": "Sign in with Google", "provider": "google"}`; `["engine"]`
  is a way to run a turn (below), with `"engine": {"label": "thClaws", "acp": "acp.ts"}`.
- `defaultOn`: `true` = on until someone turns it off. Only for a plugin that ships in purrbot's own `plugins/` (tailnet
  sign-in, a way in purrbot always had); a folder dropped in `~/.config/purrbot/plugins` never starts itself.
- `roles`: who may see and use it; `["admin"]` by default.

**index.ts** uses the plugin library, [`sdk.ts`](sdk.ts):

```ts
import { definePlugin } from "../sdk";

let timer: ReturnType<typeof setInterval> | null = null;

definePlugin({
  start(ctx) {
    const name = ctx.settings.name || "you";
    const token = ctx.secret("tokenRef"); // the pass entry's value, or undefined
    timer = setInterval(() => ctx.log(`hello ${name}`), 60_000);
    ctx.status({ state: "on", summary: `Greeting ${name} every minute`, facts: [{ label: "Token", value: token ? "set" : "none" }] });
  },
  stop() {
    if (timer) clearInterval(timer);
  },
  actions: {
    wave: (ctx) => `waved at ${ctx.settings.name || "you"}`, // the text is shown to whoever pressed the button
  },
});
```

`ctx` gives the plugin:

| | |
|---|---|
| `settings` | the values from Settings, by field key |
| `secret(key)` | a `pass` field's value |
| `status({...})` | what Settings shows: `state` (`starting`, `on`, `error`, `off`), `summary`, `url`, `error`, `facts`, `copy` (a command to copy), `actions` (which buttons make sense now) |
| `log(line)` | a line in the plugin's log (so is anything it prints) |
| `api(path)` | purrbot's own API as this computer, e.g. `ctx.api("/api/session-states")` |
| `machine`, `port`, `purrbot`, `dataDir` | this machine's name, purrbot's port and address, a folder the plugin may keep files in |

A **sign-in plugin** (`"provides": ["signin"]`) answers who someone is, never what they may do: purrbot's users and
roles decide that. It is one of two kinds, `"signin": {"kind": ...}`:

- `redirect` (the default; [`signin-google`](signin-google/README.md)): a button on the sign-in page. The browser goes to
  the provider and comes back with a code, and purrbot calls the plugin's two methods, below.
- `proxy` ([`signin-tailnet`](signin-tailnet/README.md)): a front proxy names the person on every request. No button
  and no calls: purrbot reads the request itself with its own code per provider
  ([`server/http/signin-proxy.ts`](../server/http/signin-proxy.ts)), since which header to trust is purrbot's decision.
  `"provider"` must be one purrbot knows (`tailnet`); the plugin switches that way on and off and reports its state.

A redirect plugin adds `calls`, the methods purrbot calls:

```ts
definePlugin({
  start(ctx) { ctx.status({ state: "on" }); },        // "on" = its button is on the sign-in page
  calls: {
    "signin/start": (p) => ({ redirect: "https://provider/auth?state=" + p.state }),   // p: state, nonce, challenge, redirectUri
    "signin/finish": async (p) => ({ subject: "account id", email: "a@b.c", emailVerified: true, name: "A" }), // p: code, verifier, nonce, redirectUri
  },
});
```

A call carries the person it is made for (`who`: their id, login, name, role and how they came in), or `null` before
anyone is signed in. A thrown error is its answer's failure.

An **engine plugin** (`"provides": ["engine"]`) brings an agent that speaks [ACP](https://agentclientprotocol.com)
(JSON-RPC lines on stdin and stdout, the protocol omp speaks). purrbot runs a turn on it the way it runs omp
([`server/engines/acp.ts`](../server/engines/acp.ts)): one agent process per folder and credentials, kept warm 5
minutes, `session/new` or `session/resume`, `session/set_mode` with the turn's permission mode when the agent offers
it, `session/set_config_option` for a model named `provider/id`, then `session/prompt`; the answer streams back from
`session/update`. [`thclaws`](thclaws/README.md) is the example.

```json
"provides": ["engine"],
"engine": { "label": "thClaws", "acp": "acp.ts", "ownModel": true, "note": "one line for the pickers" }
```

- `engine.acp`: the agent. A file in the plugin's folder runs with bun (`"acp.ts"`); a list runs as a command
  (`["my-agent", "--acp"]`). The agent gets the turn's environment (the folder's credentials, a provider's key) plus
  the plugin's `PURRBOT_PLUGIN_ID`, `PURRBOT_PLUGIN_DATA`, `PURRBOT_PLUGIN_SETTINGS` and `PURRBOT_SECRET_*`.
- `engine.ownModel` (default true): the engine picks its own model. The model picker asks the plugin for its list
  (the `engine/models` call: `[{ value: "provider/id", displayName }]`), and keeps that choice apart from Claude's.
- The plugin's own process only reports (`status`: `on` when the agent can run) and answers `engine/models`.
- The engine's id is the plugin's id: `purrbot ask . --engine thclaws "hi"`, Settings → Engine, the composer's
  engine picker, `purrbot engines`. An engine plugin that is off or not ready refuses a turn (409); it never falls
  back to Claude quietly. A built-in's name (`cli`, `pool`, `oneshot`, `omp`) cannot be taken.
- purrbot keeps the transcript (`~/.purrbot/projects/<folder>/<session>.jsonl`), so its sessions are in the list and
  their history opens. They continue on their engine only: no fork, no herdr pane, no terminal.
- Admins only: a person with role user always runs on `claude -p`, in its sandbox.

A `start` that throws shows its message as the plugin's error. A plugin that runs a minute or more and then crashes is
started again (at most three times an hour); one that fails as it starts stays off with its error.

## How purrbot talks to a plugin

JSON lines. purrbot runs `bun <entry>` in the plugin's folder with these in the environment:

| Variable | |
|---|---|
| `PURRBOT_URL`, `PURRBOT_PORT` | purrbot's address on 127.0.0.1 |
| `PURRBOT_MACHINE` | this machine's short name |
| `PURRBOT_PLUGIN_ID`, `PURRBOT_PLUGIN_DATA` | the plugin's id and its data folder (`~/.config/purrbot/plugin-data/<id>`) |
| `PURRBOT_PLUGIN_SETTINGS` | the settings as one JSON object |
| `PURRBOT_SECRET_<KEY>` | each `pass` field's value (`tokenRef` → `PURRBOT_SECRET_TOKENREF`) |

```
purrbot -> plugin (stdin)    {"type":"action","id":1,"action":"wave"}    {"type":"stop"}
                             {"type":"call","id":2,"method":"signin/start","params":{...},"who":null}
                             {"type":"call","id":3,"method":"engine/models","params":{},"who":{...}}
plugin -> purrbot (stdout)   {"type":"status","state":"on","summary":"..."}
                             {"type":"result","id":1,"ok":true,"message":"waved"}
                             {"type":"result","id":2,"ok":true,"value":{...}}     (or "ok":false,"error":"...")
                             {"type":"log","line":"..."}
```

Any other line on stdout or stderr goes to the log. On `stop` (or when stdin closes) the plugin has 3 seconds to exit
before SIGTERM, and 6 before SIGKILL. `sdk.ts` does all of this; a plugin in another language only has to speak these
lines.

The HTTP side is in [`docs/api.md`](../docs/api.md#plugins-plugin-managerts).
