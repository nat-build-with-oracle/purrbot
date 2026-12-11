// Team charter mode: teams and members from the fleet's charter repo (laris-team), not from past sessions.
//   teams/<team>.yaml          who is in a team (name, purpose, lead, members, bodies kind)
//   oracles/<o>/config.yaml    where a member's body lives (body path, machine) and its Claude token NAME
// Read-only. Token values are never read here; only the name (claude_token: t3) that maw token / pass know.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { quietOf, sleepOf, type Sleep } from "../sessions/keep";

const GHQ = (() => {
  try {
    return Bun.spawnSync(["ghq", "root"], { stdout: "pipe" }).stdout.toString().trim() || "/opt/Code";
  } catch {
    return "/opt/Code";
  }
})();
export const CHARTER = (process.env.PURRBOT_CHARTER || join(GHQ, "github.com/laris-co/laris-team")).replace("{ghq}", GHQ);
const HOST = process.env.PURRBOT_MACHINE || hostname().split(".")[0];

export type Member = {
  name: string;
  role?: string;
  lead: boolean;
  body: string | null; // absolute folder on its machine
  machine: string | null;
  local: boolean; // runs on this computer (or no machine pinned)
  exists: boolean; // the body folder is here
  token: string | null; // claude_token name from config.yaml
  session: string | null; // herdr session the charter puts it in (member config, else the team's session:)
  tokenRef: string | null; // where its Discord bot key lives: a pass entry (token_ref: "pass discord/<x>-token")
  stateDir: string | null; // its Discord state dir (access.json, inbox), else ~/.claude/channels/<name>
  discord: boolean; // a Discord bot body (its config names a guild and a token_ref)
  // how it lives between messages (keep.ts): its config's sleep:, the member line's, `asleep: true` (= adhoc, the
  // fleet's own word: up / online / restore never start it), then the team's sleep:. null = the charter says nothing,
  // so purrbot keeps nothing running for it (laris-team's just up / wake.py decide, as before)
  sleep: Sleep | null;
  quietMin: number | null; // long run: falls asleep after this many quiet minutes (quiet: 4h)
};
export type Team = { name: string; file: string; purpose?: string; repo?: string; lead?: string; machine?: string; session?: string; members: Member[] };

const g = (s: unknown) => (typeof s === "string" ? s.replace("{ghq}", GHQ) : undefined);

function yaml(path: string): Record<string, unknown> | null {
  try {
    return Bun.YAML.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function bodyOf(m: Record<string, unknown>, cfg: Record<string, unknown> | null, team: Record<string, unknown>): string | null {
  const fromCfg = g(cfg?.body);
  if (fromCfg) return fromCfg; // config is the truth (charter-check)
  const kind = (m.body as string) ?? (team.bodies as string);
  if (kind === "repo") return g(cfg?.soul) ?? null;
  if (kind === "wt" && team.repo) return join(GHQ, "github.com", String(team.repo), "wt", String(m.name));
  return g(kind) ?? null;
}

export function readTeams(charter = CHARTER): { charter: string; host: string; teams: Team[]; error?: string } {
  const dir = join(charter, "teams");
  if (!existsSync(dir)) return { charter, host: HOST, teams: [], error: `no charter repo at ${charter}` };
  const teams: Team[] = [];
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".yaml")).sort()) {
    const t = yaml(join(dir, f));
    if (!t || !Array.isArray(t.members)) continue;
    const members: Member[] = (t.members as Record<string, unknown>[]).map((m) => {
      const name = String(m.name);
      // the bot's config: laris-team oracles/<o>/config.yaml, else the team's own repo oracles/<o>/charter.yaml
      // (nsm-team keeps its charter canonical in its own repo, Nat 2026-11-11)
      const cfgPath = join(charter, "oracles", name, "config.yaml");
      const teamCfg = t.repo ? join(GHQ, "github.com", String(t.repo), "oracles", name, "charter.yaml") : "";
      const cfg = existsSync(cfgPath) ? yaml(cfgPath) : teamCfg && existsSync(teamCfg) ? yaml(teamCfg) : null;
      const body = bodyOf(m, cfg, t);
      // machine: the bot's own config, the member line, then the team default (nsm-team: machine: white)
      const machine = (cfg?.machine as string) ?? (m.machine as string) ?? (t.machine as string) ?? null;
      const local = !machine || machine === HOST;
      return {
        name,
        role: typeof m.role === "string" ? m.role : undefined,
        lead: t.lead === name,
        body,
        machine,
        local,
        exists: Boolean(body && local && existsSync(body)),
        token: typeof cfg?.claude_token === "string" ? cfg.claude_token : null,
        session: (typeof cfg?.session === "string" ? cfg.session : typeof t.session === "string" ? t.session : null) as string | null,
        tokenRef: typeof cfg?.token_ref === "string" ? String(cfg.token_ref).replace(/^pass\s+/, "").trim() : null,
        stateDir: g(cfg?.state_dir) ?? null,
        discord: Boolean(cfg?.guild && cfg?.token_ref),
        sleep: sleepOf(cfg?.sleep) ?? sleepOf(m.sleep) ?? (cfg?.asleep === true ? "adhoc" : undefined) ?? sleepOf(t.sleep) ?? null,
        quietMin: quietOf(cfg?.quiet) ?? quietOf(m.quiet) ?? quietOf(t.quiet) ?? null,
      };
    });
    teams.push({ name: String(t.name ?? f.replace(/\.yaml$/, "")), file: f, purpose: t.purpose as string, repo: t.repo as string, lead: t.lead as string, machine: t.machine as string | undefined, session: t.session as string | undefined, members });
  }
  return { charter, host: HOST, teams };
}
