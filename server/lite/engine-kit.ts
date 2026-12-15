// Small helpers the direct engines share (engines.ts is the interface; this file has no engine in it, so an engine
// module and the registry can both import it without a cycle).
import type { HerdrAgent } from "../herdr/herdr";
import type { DirectAvailability } from "./engines";

/** a binary's first `--version` line, or null */
export function versionOf(bin: string): string | null {
  try {
    const v = Bun.spawnSync([bin, "--version"], { stdout: "pipe", stderr: "pipe", timeout: 5000 });
    return v.exitCode === 0 ? v.stdout.toString().split("\n")[0].trim() || null : null;
  } catch {
    return null;
  }
}

/** availability from a bin and its --version */
export function availability(bin: string | null, name: string): DirectAvailability {
  if (!bin) return { ok: false, bin: null, version: null, error: `no ${name} on PATH` };
  const version = versionOf(bin);
  return version ? { ok: true, bin, version } : { ok: false, bin, version: null, error: `${bin} --version did not answer` };
}

/** the non-Claude agents herdr sees (codex ...), with their session ids: herdr.ts keeps only Claude's */
export async function herdrPanesOf(kind: string): Promise<HerdrAgent[]> {
  if (!Bun.which("herdr")) return [];
  const run = async (args: string[]) => {
    const p = Bun.spawn(["herdr", ...args], { stdout: "pipe", stderr: "ignore" });
    const t = setTimeout(() => p.kill(), 4000);
    const out = await new Response(p.stdout).text();
    await p.exited;
    clearTimeout(t);
    return out;
  };
  const sessions = (await run(["session", "list"])).split("\n").slice(1).map((l) => l.trim().split(/\s+/)).filter((c) => c[1] === "running").map((c) => c[0]);
  const out: HerdrAgent[] = [];
  await Promise.all(
    sessions.map(async (hs) => {
      try {
        for (const a of JSON.parse(await run([...(hs && hs !== "default" ? ["--session", hs] : []), "agent", "list"]))?.result?.agents ?? [])
          if (a.agent === kind && a.agent_session?.kind === "id") out.push({ sessionId: a.agent_session.value, pane: a.pane_id, hsession: hs, status: a.agent_status ?? "unknown", title: a.terminal_title_stripped ?? "", cwd: a.cwd });
      } catch {}
    }),
  );
  return out;
}
