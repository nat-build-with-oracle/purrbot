// Plugin shapes (route group Plugins): purrbot's plugin library (plugin-manager.ts), maw plugins as an API (plugins.ts)
// and the machines this purrbot can see (machines.ts).
import { t, type UnwrapSchema } from "elysia";

export const PluginField = t.Object({
  key: t.String({ examples: ["broker"] }),
  label: t.String({ examples: ["Broker URL"] }),
  type: t.Union([t.Literal("text"), t.Literal("pass")], { description: "pass = the NAME of a pass entry, never a secret" }),
  placeholder: t.Optional(t.String()),
  note: t.Optional(t.String()),
});
// how a sign-in plugin proves who someone is (plugin-manager.ts SigninKind)
export const SigninKind = t.Union([t.Literal("redirect"), t.Literal("proxy")], {
  description: "redirect: a button on the sign-in page, the browser goes to the provider and back (Google); proxy: a front proxy names the person on every request (tailnet)",
});
export type SigninKind = UnwrapSchema<typeof SigninKind>;
export const PluginActionDef = t.Object({ id: t.String({ examples: ["restart"] }), label: t.String(), note: t.Optional(t.String()) });

export const PluginStatus = t.Object(
  {
    state: t.Union([t.Literal("off"), t.Literal("starting"), t.Literal("on"), t.Literal("error")]),
    summary: t.Optional(t.String()),
    url: t.Optional(t.String()),
    error: t.Optional(t.String()),
    facts: t.Optional(t.Array(t.Object({ label: t.String(), value: t.String() }))),
    copy: t.Optional(t.String()),
    actions: t.Optional(t.Array(t.String())),
  },
  { description: "What the plugin's process last reported about itself." },
);

export const PluginView = t.Object(
  {
    id: t.String({ examples: ["mqtt"] }),
    name: t.String({ examples: ["MQTT"] }),
    version: t.Optional(t.String()),
    description: t.Optional(t.String()),
    warning: t.Optional(t.String()),
    fields: t.Array(PluginField),
    actions: t.Array(PluginActionDef),
    provides: t.Array(t.Union([t.Literal("service"), t.Literal("signin"), t.Literal("engine")]), { description: "what it is for: service (runs beside purrbot), signin (a way to sign in), engine (a way to run a turn)" }),
    roles: t.Array(t.Union([t.Literal("admin"), t.Literal("user")]), { description: "who may see and use it" }),
    defaultOn: t.Optional(t.Boolean({ description: "a plugin that ships with purrbot and is on until turned off (tailnet sign-in)" })),
    signin: t.Optional(t.Object({ kind: SigninKind, label: t.String({ examples: ["Sign in with Google"] }), provider: t.String({ examples: ["google"] }) })),
    engine: t.Optional(
      t.Object(
        {
          label: t.String({ examples: ["thClaws"] }),
          script: t.Optional(t.String({ description: "its ACP agent: a script in the plugin's folder, run with bun", examples: ["acp.ts"] })),
          command: t.Optional(t.Array(t.String(), { description: "or a command on the PATH and its arguments", examples: [["gemini", "--experimental-acp"]] })),
          ownModel: t.Boolean({ description: "it picks its own model: purrbot passes only a model chosen as provider/id" }),
          note: t.Optional(t.String()),
        },
        { description: "provides engine: how purrbot starts its ACP agent" },
      ),
    ),
    from: t.Union([t.Literal("library"), t.Literal("home"), t.Literal("missing")], { description: "purrbot's plugins/, ~/.config/purrbot/plugins, or on but not found" }),
    dir: t.Nullable(t.String()),
    on: t.Boolean(),
    settings: t.Record(t.String(), t.String()),
    status: PluginStatus,
    log: t.Array(t.String(), { description: "its newest log lines" }),
    since: t.Nullable(t.Number({ description: "when its process started (ms since 1970)" })),
  },
  { description: "One plugin of the library, with its switch, settings and state." },
);
export type PluginView = UnwrapSchema<typeof PluginView>;

export const PluginLibrary = t.Object({
  plugins: t.Array(PluginView),
  dirs: t.Array(t.String(), { description: "the folders plugins are found in" }),
  machine: t.String({ examples: ["alpha"] }),
});

export const PluginActionResult = t.Object({ ok: t.Boolean(), message: t.String() }, { description: "The running plugin's answer to an action." });

export const PluginInfo = t.Object(
  {
    name: t.String({ examples: ["demo"] }),
    dir: t.Optional(t.String()),
    entry: t.Optional(t.String()),
    version: t.Optional(t.String()),
    description: t.Optional(t.String()),
    help: t.Optional(t.String()),
    from: t.Optional(t.Union([t.Literal("package"), t.Literal("maw")])),
    missing: t.Optional(t.Boolean({ description: "named in PURRBOT_PLUGINS but not found" })),
  },
  { description: "A maw plugin purrbot may call (PURRBOT_PLUGINS)." },
);

export const PluginRun = t.Object(
  {
    ok: t.Boolean(),
    code: t.Number({ description: "the exit code; 403 not allowed, 404 not found" }),
    output: t.String(),
    error: t.String(),
  },
  { description: "What a maw plugin printed." },
);

const PluginMachineAgent = t.Object({
  pane: t.String({ examples: ["w1:p2"] }),
  status: t.String({ examples: ["idle"] }),
  title: t.String(),
  cwd: t.String({ examples: ["/home/you/Code/demo-app"] }),
  agent: t.String({ examples: ["claude"] }),
  session: t.Optional(t.String()),
});
export const PluginMachine = t.Object(
  {
    label: t.String({ description: "local, a herdr machine label, or <peer>__<label>", examples: ["local"] }),
    host: t.String(),
    session: t.Optional(t.String()),
    agents: t.Array(PluginMachineAgent),
    ok: t.Boolean(),
    via: t.Optional(t.String({ description: "the peer purrbot this row came through" })),
  },
  { description: "A machine this purrbot can see, with its herdr agents." },
);

export type PluginMachine = UnwrapSchema<typeof PluginMachine>;

export const pluginModels = { PluginView, PluginLibrary, PluginActionResult, PluginInfo, PluginRun, PluginMachine };
