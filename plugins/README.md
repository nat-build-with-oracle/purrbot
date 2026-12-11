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
  (below), with `"signin": {"label": "Sign in with Google", "provider": "google"}` for its button.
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

A **sign-in plugin** (`"provides": ["signin"]`) adds `calls`, the methods purrbot calls. It answers who someone is,
never what they may do: purrbot's users and roles decide that ([`signin-google`](signin-google/README.md) is the
example).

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
plugin -> purrbot (stdout)   {"type":"status","state":"on","summary":"..."}
                             {"type":"result","id":1,"ok":true,"message":"waved"}
                             {"type":"result","id":2,"ok":true,"value":{...}}     (or "ok":false,"error":"...")
                             {"type":"log","line":"..."}
```

Any other line on stdout or stderr goes to the log. On `stop` (or when stdin closes) the plugin has 3 seconds to exit
before SIGTERM, and 6 before SIGKILL. `sdk.ts` does all of this; a plugin in another language only has to speak these
lines.

The HTTP side is in [`docs/api.md`](../docs/api.md#plugins-plugin-managerts).
