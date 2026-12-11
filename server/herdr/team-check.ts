// Team check (Nat 2026-12-07: "drag ไฟล์ เป็น team เป็นไฟล์ zip อะไร เข้าไปแล้ว แล้วเรามี compiler ในการ compile check ได้ป่ะ?
// แล้วก็ import เลย"): before a dropped file becomes a workspace, say what kind it is and what is wrong with it, the way a
// compiler would: errors stop the import, warnings do not. Three shapes come in:
//   - a team file (YAML: defaults + teams + bots, workspaces.ts fromFleet)
//   - an OpenBot agent import (openbot-import.json, or a zip holding it)
//   - a zip holding ONE team file (a team folder zipped up): it is unpacked next to the upload and checked as YAML
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { homedir } from "node:os";
import { quietOf, sleepOf } from "../sessions/keep";

export type CheckLine = { level: "error" | "warning"; where: string; text: string };
export type TeamCheck = {
  type: "fleet" | "openbot" | null; // what to import it as; null when nothing in it can be imported
  path: string; // the file to import (for a zip with a team file inside: the unpacked YAML)
  from?: string; // the zip it came out of
  bots: number;
  teams: number;
  lines: CheckLine[];
  ok: boolean; // no errors
};

const SOUL_MAX = 2000; // workspaces.ts cuts a soul here
// the keys workspaces.ts fromFleet reads; anything else is ignored on import, so it is a warning
const BOT_KEYS = new Set(["name", "title", "team", "chief", "soul", "model", "cwd", "session", "sleep", "quiet"]);
const TOP_KEYS = new Set(["defaults", "teams", "bots", "version"]);
const DEFAULT_KEYS = new Set(["team", "session", "sleep", "quiet"]);

const unzipList = (zip: string) =>
  Bun.spawnSync(["unzip", "-Z1", zip], { stdout: "pipe", stderr: "pipe" })
    .stdout.toString()
    .split("\n")
    .map((s) => s.trim())
    .filter((s) => s && !s.endsWith("/") && !s.startsWith("__MACOSX/") && !basename(s).startsWith("._"));

export function checkTeamFile(input: string): TeamCheck {
  const path = input.replace(/^~/, homedir());
  const out: TeamCheck = { type: null, path, bots: 0, teams: 0, lines: [], ok: false };
  const err = (where: string, text: string) => out.lines.push({ level: "error", where, text });
  const warn = (where: string, text: string) => out.lines.push({ level: "warning", where, text });
  const done = () => ({ ...out, ok: out.type !== null && !out.lines.some((l) => l.level === "error") });
  if (!existsSync(path)) return err("file", `not found: ${path}`), done();
  const lower = path.toLowerCase();

  if (lower.endsWith(".zip")) {
    const names = unzipList(path);
    if (!names.length) return err("zip", "not a zip, or an empty one"), done();
    if (names.includes("openbot-import.json")) return checkOpenBot(path, out, err, warn, done);
    const yamls = names.filter((n) => /\.ya?ml$/i.test(n));
    if (!yamls.length) return err("zip", `no openbot-import.json and no team file (.yaml) inside: ${names.slice(0, 6).join(", ")}${names.length > 6 ? " …" : ""}`), done();
    // one team file per zip; with several, the one at the top (or named team.yaml) when that is clear
    const top = yamls.filter((n) => !n.includes("/"));
    const pick = yamls.length === 1 ? yamls[0] : (yamls.find((n) => /(^|\/)team\.ya?ml$/i.test(n)) ?? (top.length === 1 ? top[0] : null));
    if (!pick) return err("zip", `${yamls.length} team files inside (${yamls.join(", ")}); zip one, or name it team.yaml`), done();
    const dir = join(dirname(path), `${basename(path).replace(/\.zip$/i, "")}-unzipped`);
    mkdirSync(dir, { recursive: true });
    const text = Bun.spawnSync(["unzip", "-p", path, pick], { stdout: "pipe", stderr: "pipe" }).stdout.toString();
    const file = join(dir, basename(pick));
    writeFileSync(file, text);
    out.from = path;
    out.path = file;
    if (yamls.length > 1) warn("zip", `${yamls.length} YAML files inside; checked ${pick}`);
    return checkFleetText(text, pick, out, err, warn, done);
  }
  if (lower.endsWith(".json")) return checkOpenBot(path, out, err, warn, done);
  if (/\.ya?ml$/.test(lower)) return checkFleetText(readFileSync(path, "utf8"), basename(path), out, err, warn, done);
  return err("file", "not a team file: drop a .yaml team file, an OpenBot .zip / .json, or a zip with one team file"), done();
}

type Add = (where: string, text: string) => void;

function checkFleetText(text: string, name: string, out: TeamCheck, err: Add, warn: Add, done: () => TeamCheck): TeamCheck {
  let d: unknown;
  try {
    d = Bun.YAML.parse(text);
  } catch (e) {
    return err(name, `YAML does not parse: ${(e as Error).message}`), done();
  }
  if (!d || typeof d !== "object" || Array.isArray(d)) return err(name, "the file is not a YAML map (expected defaults:, teams:, bots:)"), done();
  out.type = "fleet";
  const doc = d as Record<string, unknown>;
  for (const k of Object.keys(doc)) if (!TOP_KEYS.has(k)) warn(name, `unknown key "${k}" (purrbot reads defaults, teams, bots; ignored)`);
  const defaults = (doc.defaults ?? {}) as Record<string, unknown>;
  if (doc.defaults !== undefined && (typeof doc.defaults !== "object" || Array.isArray(doc.defaults))) err("defaults", "must be a map");
  else {
    for (const k of Object.keys(defaults)) if (!DEFAULT_KEYS.has(k)) warn("defaults", `unknown key "${k}" (ignored)`);
    if (defaults.sleep !== undefined && !sleepOf(defaults.sleep)) err("defaults.sleep", `"${defaults.sleep}" is not adhoc, short or longrun`);
    if (defaults.quiet !== undefined && !quietOf(defaults.quiet)) err("defaults.quiet", `"${defaults.quiet}" is not minutes (240, "90m", "4h")`);
  }
  const teams = Array.isArray(doc.teams) ? (doc.teams as Record<string, unknown>[]) : [];
  if (doc.teams !== undefined && !Array.isArray(doc.teams)) err("teams", "must be a list");
  const teamNames = new Set(teams.map((t) => String(t?.name ?? "")).filter(Boolean));
  teams.forEach((t, i) => !t?.name && err(`teams[${i}]`, "a team needs a name"));
  out.teams = teamNames.size;
  if (!Array.isArray(doc.bots)) return err("bots", doc.bots === undefined ? "no bots: list (nothing to import)" : "must be a list"), done();
  const bots = doc.bots as Record<string, unknown>[];
  out.bots = bots.length;
  if (!bots.length) err("bots", "the list is empty");
  const names = new Map<string, number>();
  const folders = new Map<string, number>();
  bots.forEach((b, i) => {
    const at = `bots[${i}]${b && typeof b === "object" && b.name ? ` ${b.name}` : ""}`;
    if (!b || typeof b !== "object" || Array.isArray(b)) return err(at, "must be a map (name:, soul:, ...)");
    for (const k of Object.keys(b)) if (!BOT_KEYS.has(k)) warn(at, `unknown key "${k}" (ignored)`);
    const nm = typeof b.name === "string" ? b.name.trim() : "";
    if (!nm) err(at, "needs a name");
    else if (names.has(nm)) err(at, `same name as bots[${names.get(nm)}]`);
    else names.set(nm, i);
    if (b.cwd !== undefined) {
      const c = String(b.cwd);
      if (folders.has(c)) err(at, `same folder (cwd) as bots[${folders.get(c)}]: two bots would share one session folder`);
      else folders.set(c, i);
      if (!c.startsWith("/") && !c.startsWith("~")) err(`${at}.cwd`, `"${c}" is not an absolute path (/... or ~/...)`);
    }
    if (b.sleep !== undefined && !sleepOf(b.sleep)) err(`${at}.sleep`, `"${b.sleep}" is not adhoc, short or longrun`);
    if (b.quiet !== undefined && !quietOf(b.quiet)) err(`${at}.quiet`, `"${b.quiet}" is not minutes (240, "90m", "4h")`);
    if (b.quiet !== undefined && (sleepOf(b.sleep) ?? sleepOf(defaults.sleep)) !== "longrun") warn(`${at}.quiet`, "quiet only applies to a long-run member");
    if (typeof b.soul === "string" && b.soul.length > SOUL_MAX) warn(`${at}.soul`, `${b.soul.length} characters; cut to ${SOUL_MAX}`);
    if (b.soul !== undefined && typeof b.soul !== "string") err(`${at}.soul`, "must be text");
    if (!b.soul) warn(at, "no soul: it answers as plain Claude Code");
    const model = typeof b.model === "string" ? b.model : "";
    if (/fable/i.test(model)) warn(`${at}.model`, "Fable: a bot's own model counts as chosen, so this member runs on Fable (leave model out and it runs on the machine's model, else sonnet)");
    else if (model.includes("/") && !model.startsWith("claude/")) warn(`${at}.model`, `"${model}" is not a Claude model; it runs on the default`);
    const team = (b.team ?? defaults.team) as string | undefined;
    if (team && teamNames.size && !teamNames.has(team)) warn(`${at}.team`, `team "${team}" is not in teams:`);
    if (b.chief && !team) warn(at, "chief: true without a team");
  });
  return done();
}

function checkOpenBot(path: string, out: TeamCheck, err: Add, warn: Add, done: () => TeamCheck): TeamCheck {
  const text = path.toLowerCase().endsWith(".zip")
    ? Bun.spawnSync(["unzip", "-p", path, "openbot-import.json"], { stdout: "pipe", stderr: "pipe" }).stdout.toString()
    : readFileSync(path, "utf8");
  let m: { format?: string; version?: number; agents?: { key?: string; name?: string; description?: string }[]; channels?: { name?: string; members?: string[]; lead?: string }[] };
  try {
    m = JSON.parse(text);
  } catch (e) {
    return err("openbot-import.json", `JSON does not parse: ${(e as Error).message}`), done();
  }
  if (m.format !== "openbot-agent-import") return err("openbot-import.json", `format is ${m.format ?? "missing"}, expected openbot-agent-import`), done();
  out.type = "openbot";
  if (m.version !== 1) warn("openbot-import.json", `version ${m.version ?? "missing"}; purrbot reads version 1`);
  const agents = m.agents ?? [];
  out.bots = agents.length;
  out.teams = (m.channels ?? []).length;
  if (!agents.length) err("agents", "no agents (nothing to import)");
  const keys = new Map<string, number>();
  agents.forEach((a, i) => {
    const at = `agents[${i}]${a.name ? ` ${a.name}` : ""}`;
    if (!a.key) err(at, "needs a key");
    else if (keys.has(a.key)) err(at, `same key as agents[${keys.get(a.key)}]`);
    else keys.set(a.key, i);
    if (!a.name) err(at, "needs a name");
    if ((a.description?.length ?? 0) > SOUL_MAX) warn(`${at}.description`, `${a.description?.length} characters; cut to ${SOUL_MAX}`);
  });
  (m.channels ?? []).forEach((c, i) => {
    const at = `channels[${i}]${c.name ? ` ${c.name}` : ""}`;
    for (const k of c.members ?? []) if (!keys.has(k)) warn(at, `member "${k}" is not an agent`);
    if (c.lead && !keys.has(c.lead)) warn(at, `lead "${c.lead}" is not an agent`);
  });
  return done();
}
