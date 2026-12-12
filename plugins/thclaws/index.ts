// The thClaws engine (Nat 2026-12-12: "design engine like a plugin and bring thclaws in for use"). An engine plugin
// (plugin.json "provides": ["engine"]): this process only says whether thclaws is there (Settings → Plugins) and lists
// its models for the picker (engine/models). The turns run in acp.ts, an ACP agent purrbot starts per folder.
import { definePlugin } from "../sdk";
import { models, thclawsBin } from "./thclaws";

definePlugin({
  start(ctx) {
    const bin = thclawsBin(ctx.settings.bin);
    if (!bin) return ctx.status({ state: "error", error: "no thclaws on the PATH: install thClaws, or set its path in this plugin's settings" });
    const v = Bun.spawnSync([bin, "--version"], { stdout: "pipe", stderr: "pipe" });
    const version = v.exitCode === 0 ? v.stdout.toString().split("\n")[0].trim() : "";
    if (!version) return ctx.status({ state: "error", error: `${bin} --version did not answer: ${v.stderr.toString().trim().slice(0, 200) || `exit ${v.exitCode}`}` });
    ctx.status({
      state: "on",
      summary: `${version}: pick thClaws in Settings → Engine, or per folder in the composer`,
      facts: [
        { label: "Binary", value: bin },
        { label: "Model", value: ctx.settings.model || "from the turn: a Z.ai provider gives zai/<its model>" },
        { label: "Tools", value: "Ask: read only · Accept edits: + Write, Edit · Skip all: every tool" },
      ],
    });
  },
  calls: {
    // the picker's list (GET /api/engines/thclaws/models): thclaws's own catalogue, Z.ai's models
    "engine/models": () => models(),
  },
});
