// repoOf: an imported OpenBot bot lands in the oracle's own repo when maw's registry knows it (Office was empty otherwise).
import { expect, test } from "bun:test";
import { mkdtempSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { repoOf } from "../../../server/workspaces/workspaces";

const root = mkdtempSync(join(tmpdir(), "repo-of-"));
const at = (org: string, repo: string) => {
  const p = join(root, org, repo);
  mkdirSync(p, { recursive: true });
  return { name: repo.replace(/-oracle$/, ""), org, repo, localPath: p };
};
const neo = at("laris-co", "neo-oracle");
const pulse = at("laris-co", "pulse");
const pulseOracle = at("laris-co", "pulse-oracle");
const odinA = at("laris-co", "odin-oracle");
const odinB = at("Soul-Brews-Studio", "odin-oracle");
const gone = { name: "ghost", org: "laris-co", repo: "ghost-oracle", localPath: join(root, "nowhere") };
const oracles = [neo, pulse, pulseOracle, odinA, odinB, gone];

test("a known oracle answers its own repo", () => expect(repoOf("neo", { oracles, prefer: [] })).toBe(neo.localPath));
test("two repos for one name: the -oracle one", () => expect(repoOf("pulse", { oracles, prefer: [] })).toBe(pulseOracle.localPath));
test("several orgs: the preferred org wins", () => expect(repoOf("odin", { oracles, prefer: ["laris-co"] })).toBe(odinA.localPath));
test("unknown name: null, so the bot keeps a folder of its own", () => expect(repoOf("nobody-here", { oracles, prefer: [] })).toBeNull());
test("registry row whose folder is not on this disk: null", () => expect(repoOf("ghost", { oracles, prefer: [] })).toBeNull());
