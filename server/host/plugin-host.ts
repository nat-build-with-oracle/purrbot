// Runs one maw plugin call in its own process, the way maw-cli's plugin-host does (maw-cli src/js/src/plugin-host.ts):
// import the entry, call its handler({ source: "cli", args, writer }), print what it wrote, exit with its code. A child
// process, so a plugin that calls process.exit or prints straight to the console cannot take purrbot down.
// argv: <entry> [args...]
const [entry, ...args] = Bun.argv.slice(2);
const mod = await import(entry);
const handler = typeof mod.default === "function" ? mod.default : typeof mod.handler === "function" ? mod.handler : undefined;
if (!handler) {
  console.error(`plugin entry ${entry} exports no handler`);
  process.exit(126);
}
const result = await handler({
  source: "cli",
  args,
  writer: (...parts: unknown[]) => process.stdout.write(`${parts.map((p) => (typeof p === "string" ? p : Bun.inspect(p))).join(" ")}\n`),
});
if (result && typeof result === "object") {
  if (result.output) process.stdout.write(String(result.output).endsWith("\n") ? String(result.output) : `${result.output}\n`);
  if (result.error) console.error(result.error);
  process.exit(result.ok ? 0 : (result.exitCode ?? 1));
}
process.exit(0);
