// Settings shapes (route group Config): config.json, prefs.json, the credentials a folder can use and the models they
// offer. Generous on purpose: both files are read raw from disk and grow over time, so every field that a file or a
// helper can leave out is optional, and a real file never fails the answer schema.
import { t, type UnwrapSchema } from "elysia";

const ProviderModels = t.Object(
  {
    default: t.Optional(t.String({ examples: ["glm-5.4"] })),
    opus: t.Optional(t.String()),
    sonnet: t.Optional(t.String()),
    haiku: t.Optional(t.String()),
  },
  { description: "The model name the provider's door takes for each Claude Code role." },
);

export const Provider = t.Object(
  {
    id: t.String({ description: "a-z, 0-9 and -, used in auth as provider:<id>", examples: ["zai"] }),
    name: t.String({ examples: ["Z.ai GLM"] }),
    baseUrl: t.String({ description: "the Anthropic-compatible door, https only", examples: ["https://api.example.com/anthropic"] }),
    keyRef: t.String({ description: "the NAME of the pass entry that holds the key, never the key", examples: ["zai/api-key"] }),
    models: t.Optional(ProviderModels),
  },
  { description: "A model service Claude Code can talk to besides Claude itself (Settings > Providers)." },
);
export type Provider = UnwrapSchema<typeof Provider>;

export const ConfigPlugin = t.Object(
  { on: t.Optional(t.Boolean()), settings: t.Optional(t.Record(t.String(), t.String())) },
  { description: "One library plugin's switch and settings. A pass field holds the NAME of a pass entry." },
);
export type ConfigPlugin = UnwrapSchema<typeof ConfigPlugin>;

export const Config = t.Object(
  {
    claudePath: t.Optional(t.String({ description: "which Claude Code runs (empty = PURRBOT_CLAUDE, else claude on PATH)" })),
    defaultModel: t.Optional(t.String({ description: "a new session's model when its bot has none", examples: ["opus"] })),
    defaultAuth: t.Optional(t.String({ description: "server | folder | token:<name> | provider:<id>", examples: ["server"] })),
    defaultArgs: t.Optional(t.String({ description: "Claude Code arguments for folders with none set" })),
    charterPath: t.Optional(t.String({ description: "default team charter repo for Import" })),
    teamFilePath: t.Optional(t.String({ description: "default team file for Import" })),
    orphanSeconds: t.Optional(t.Number({ description: "a terminal nobody watches ends after this many seconds (5-3600)", examples: [30] })),
    defaultPermission: t.Optional(t.String({ description: "default | acceptEdits | bypassPermissions" })),
    userPermission: t.Optional(t.Union([t.Literal("default"), t.Literal("acceptEdits")], { description: "every turn of a person with role user runs in this mode (none: default = ask); set in Settings > People" })),
    engine: t.Optional(t.String({ description: "pool | oneshot | cli | omp, or an engine plugin's id (GET /api/engines)", examples: ["cli"] })),
    providers: t.Optional(t.Array(Provider)),
    plugins: t.Optional(t.Record(t.String(), ConfigPlugin, { description: "the plugin library's switches, by plugin id" })),
  },
  { description: "purrbot's settings on this machine (~/.config/purrbot/config.json)." },
);
export type Config = UnwrapSchema<typeof Config>;

// What Settings' Save sends: the whole page. writeConfig keeps only the fields it knows and drops bad values, so the
// body is loose (a cleared number box arrives as null, a half-filled provider row as empty strings).
export const ConfigBody = t.Object(
  {
    claudePath: t.Optional(t.Nullable(t.String())),
    defaultModel: t.Optional(t.Nullable(t.String())),
    defaultAuth: t.Optional(t.Nullable(t.String())),
    defaultArgs: t.Optional(t.Nullable(t.String())),
    charterPath: t.Optional(t.Nullable(t.String())),
    teamFilePath: t.Optional(t.Nullable(t.String())),
    orphanSeconds: t.Optional(t.Nullable(t.Number({ description: "kept only when 5-3600" }))),
    defaultPermission: t.Optional(t.Nullable(t.String())),
    userPermission: t.Optional(t.Nullable(t.String({ description: "none: kept as it is" }))),
    engine: t.Optional(t.Nullable(t.String({ description: "pool | oneshot | cli | omp; anything else is dropped" }))),
    providers: t.Optional(
      t.Array(
        t.Object({
          id: t.Optional(t.String()),
          name: t.Optional(t.String()),
          baseUrl: t.Optional(t.String()),
          keyRef: t.Optional(t.String()),
          models: t.Optional(t.Record(t.String(), t.Nullable(t.String()))),
        }),
        { description: "rows that fail the checks (id, https door, pass name) are dropped, at most 20 kept" },
      ),
    ),
  },
  {
    description: "Settings to save. Plugin switches are not changed here (PUT /api/plugin-library/:id).",
    examples: [{ defaultModel: "opus", engine: "cli", orphanSeconds: 30, providers: [{ id: "zai", name: "Z.ai GLM", baseUrl: "https://api.example.com/anthropic", keyRef: "zai/api-key", models: { default: "glm-5.4" } }] }],
  },
);

const Bot = t.Object({ name: t.Optional(t.String()), icon: t.Optional(t.String()), color: t.Optional(t.String()) });
const StrMap = (description: string) => t.Record(t.String(), t.String(), { description });
const prefsFields = {
  pinnedSessions: t.Array(t.String(), { description: "session ids pinned in the sidebar" }),
  pinnedFolders: t.Array(t.String(), { description: "folders pinned in the sidebar" }),
  auth: StrMap("credentials per folder: server | folder | token:<name> | provider:<id>"),
  model: StrMap("model per folder"),
  args: StrMap("Claude Code arguments per folder"),
  bots: t.Record(t.String(), Bot, { description: "per-bot name, icon and colour kept on this computer" }),
  hiddenSessions: t.Array(t.String()),
  archivedSessions: t.Array(t.String(), { description: "folded away in the sidebar; nothing is deleted" }),
  engine: StrMap("engine per folder: pool | oneshot | cli | omp"),
  perm: StrMap("permission per folder: default | acceptEdits | bypassPermissions"),
};

export const Prefs = t.Object(
  {
    pinnedSessions: prefsFields.pinnedSessions,
    pinnedFolders: prefsFields.pinnedFolders,
    auth: prefsFields.auth,
    model: prefsFields.model,
    args: prefsFields.args,
    bots: t.Optional(prefsFields.bots),
    hiddenSessions: t.Optional(prefsFields.hiddenSessions),
    archivedSessions: t.Optional(prefsFields.archivedSessions),
    engine: t.Optional(prefsFields.engine),
    perm: t.Optional(prefsFields.perm),
  },
  { description: "Pins, hidden and archived sessions, and per-folder choices (~/.config/purrbot/prefs.json)." },
);
export type Prefs = UnwrapSchema<typeof Prefs>;

// A PUT merges: a field left out keeps its saved value (the web sends the whole Prefs back, Hidden sessions sends it
// with one list changed).
export const PrefsBody = t.Object(
  {
    pinnedSessions: t.Optional(prefsFields.pinnedSessions),
    pinnedFolders: t.Optional(prefsFields.pinnedFolders),
    auth: t.Optional(prefsFields.auth),
    model: t.Optional(prefsFields.model),
    args: t.Optional(prefsFields.args),
    bots: t.Optional(prefsFields.bots),
    hiddenSessions: t.Optional(prefsFields.hiddenSessions),
    archivedSessions: t.Optional(prefsFields.archivedSessions),
    engine: t.Optional(prefsFields.engine),
    perm: t.Optional(prefsFields.perm),
  },
  {
    description: "Prefs to save. Fields left out keep their saved value.",
    examples: [{ pinnedFolders: ["/home/you/Code/demo-app"], model: { "/home/you/Code/demo-app": "opus" } }],
  },
);

export const AuthOptions = t.Object(
  {
    tokens: t.Array(t.String(), { description: "Claude token names in pass (claude/token-<name>)", examples: [["alpha"]] }),
    providers: t.Array(t.Object({ id: t.String(), name: t.String(), host: t.String() }), { description: "Settings' providers: the door's host only" }),
    folder: t.Object({
      status: t.Union([t.Literal("none"), t.Literal("allowed"), t.Literal("blocked"), t.Literal("error")], { description: "the folder's .envrc (direnv)" }),
      token: t.Nullable(t.String({ description: "CLAUDE_TOKEN_NAME from the folder's .envrc" })),
      hasClaudeAuth: t.Boolean(),
      gateway: t.Nullable(t.String({ description: "host a folder turn goes to, null = Claude itself" })),
      message: t.Optional(t.String()),
    }),
    server: t.Object({ gateway: t.Nullable(t.String()) }),
  },
  { description: "The credentials a folder can use. Names only, never values." },
);
export type AuthOptions = UnwrapSchema<typeof AuthOptions>;

export const ModelOption = t.Object(
  {
    value: t.String({ examples: ["opus"] }),
    displayName: t.String({ examples: ["Opus"] }),
    description: t.Optional(t.String()),
  },
  { description: "One entry of the model picker." },
);
export type ModelOption = UnwrapSchema<typeof ModelOption>;

export const EngineView = t.Object(
  {
    id: t.String({ description: "what config.json, a folder's prefs and a turn name it by", examples: ["cli"] }),
    label: t.String({ examples: ["claude -p"] }),
    kind: t.Union([t.Literal("builtin"), t.Literal("plugin")], { description: "built into purrbot, or an engine plugin (plugin.json provides engine)" }),
    ready: t.Boolean({ description: "a turn can run on it now (a plugin: on, and its status says on)" }),
    ownModel: t.Boolean({ description: "it picks its own model; purrbot passes only a model chosen as provider/id" }),
    note: t.Optional(t.String()),
    on: t.Optional(t.Boolean({ description: "a plugin: turned on in Settings → Plugins" })),
    status: t.Optional(t.String({ description: "a plugin: what it last said", examples: ["thclaws 0.158.0"] })),
  },
  { description: "One engine a turn can run on (engines/registry.ts)." },
);
export type EngineView = UnwrapSchema<typeof EngineView>;

export const ConfigReset = t.Object(
  {
    backup: t.Nullable(t.String({ description: "the folder the files moved to, null when nothing was there" })),
    moved: t.Array(t.String(), { examples: [["workspaces", "prefs.json"]] }),
  },
  { description: "What a reset moved aside. Nothing is deleted." },
);

export const configModels = { Config, Provider, ConfigPlugin, Prefs, AuthOptions, ModelOption, EngineView, ConfigReset };
