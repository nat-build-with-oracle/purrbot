// proof.ts: a turn's record says which provider it ran as and which pass entry (by NAME) its key came from, so two
// providers on one door can be told apart (issue #50), and no key value can reach that record or proof-log.jsonl.
// pass and direnv are fake scripts in a temp folder, and the PATH holds those and the system tools and nothing else:
// this file cannot reach this machine's real pass store, or its direnv.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { configFile, writeConfig } from "../../../server/workspaces/config";
import { dataDir } from "../../../server/core/datadir";
import { envFor, parseAuth } from "../../../server/core/env";
import { logProof, readProofs, turnProof } from "../../../server/sessions/proof";

// two providers on one door, as in the issue: the same door, another key
const DOOR = "https://api.z.ai/api/anthropic";
const REF_1 = "test/zai-1", REF_2 = "test/zai-2";
// fake keys in a real key's shape (32 characters, a dot, 16 characters): that shape would pass for a pass entry's name
const KEY_1 = "00000000000000000000000000000000.fakefakefakefake";
const KEY_2 = "11111111111111111111111111111111.fakefakefakefake";
const S1 = "11111111-1111-4111-8111-111111111111", S2 = "22222222-2222-4222-8222-222222222222";

const tmp = mkdtempSync(join(tmpdir(), "purr-proof-"));
const cwd = join(tmp, "repo");
const providers = () =>
  writeConfig({
    providers: [
      { id: "zai", name: "Z.ai (GLM)", baseUrl: DOOR, keyRef: REF_1 },
      { id: "zai2", name: "Z.ai (GLM), second key", baseUrl: DOOR, keyRef: REF_2 },
    ],
  });
// a turn as the server builds it (server.ts turn): its env and its proof, both from the same parseAuth of the --auth it
// was asked with
const proofOf = (asked: string | undefined, session: string) => {
  const auth = parseAuth(asked);
  return turnProof({ engine: "cli", env: envFor(cwd, auth), session, turn: null, model: "glm-test", auth });
};
const without = (p: object, ...keys: string[]) => Object.fromEntries(Object.entries(p).filter(([k]) => !keys.includes(k)));

let wasPath: string | undefined;
let wasConfig: string | null;
beforeAll(() => {
  mkdirSync(cwd);
  const bin = join(tmp, "bin");
  mkdirSync(bin);
  // pass: each entry named here has its own fake key, anything else is not in the store. direnv: this folder brings nothing.
  writeFileSync(join(bin, "pass"), `#!/bin/sh\ncase "$2" in\n  ${REF_1}) echo "${KEY_1}" ;;\n  ${REF_2}) echo "${KEY_2}" ;;\n  *) echo "pass: $2 is not in the password store." >&2; exit 1 ;;\nesac\n`);
  writeFileSync(join(bin, "direnv"), "#!/bin/sh\nexit 0\n");
  chmodSync(join(bin, "pass"), 0o755);
  chmodSync(join(bin, "direnv"), 0o755);
  // a child is looked up on the PATH of the env it is given (env.ts readPass), so both fakes are the ones that run
  wasPath = process.env.PATH;
  process.env.PATH = `${bin}:/usr/bin:/bin`;
  mkdirSync(dataDir(), { recursive: true });
  wasConfig = existsSync(configFile()) ? readFileSync(configFile(), "utf8") : null;
});
afterAll(() => {
  process.env.PATH = wasPath;
  if (wasConfig === null) rmSync(configFile(), { force: true });
  else writeFileSync(configFile(), wasConfig);
  rmSync(tmp, { recursive: true, force: true });
});

test("two providers on one door: the same dest, another provider and pass entry", () => {
  providers();
  const one = proofOf("provider:zai", S1), two = proofOf("provider:zai2", S2);
  expect(one).toMatchObject({ dest: "api.z.ai (Z.ai)", creds: ["ANTHROPIC_AUTH_TOKEN"], provider: "zai", keyRef: REF_1 });
  expect(two).toMatchObject({ dest: "api.z.ai (Z.ai)", creds: ["ANTHROPIC_AUTH_TOKEN"], provider: "zai2", keyRef: REF_2 });
  // what dest and creds could not tell apart (issue #50): the two records differ in exactly these two fields
  expect(without(one, "provider", "keyRef")).toEqual(without(two, "provider", "keyRef"));
});

test("no key value reaches a proof record or proof-log.jsonl", () => {
  providers();
  const one = proofOf("provider:zai", S1), two = proofOf("provider:zai2", S2);
  // each turn's env really carries its own key (the only place a key value may be)
  expect(envFor(cwd, "provider:zai").ANTHROPIC_AUTH_TOKEN).toBe(KEY_1);
  expect(envFor(cwd, "provider:zai2").ANTHROPIC_AUTH_TOKEN).toBe(KEY_2);
  logProof({ ...one, session: S1, cwd });
  logProof({ ...two, session: S2, cwd });
  const text = readFileSync(dataDir("proof-log.jsonl"), "utf8");
  for (const key of [KEY_1, KEY_2]) {
    expect(text.includes(key)).toBe(false);
    expect(JSON.stringify([one, two]).includes(key)).toBe(false);
  }
  // read back (GET /api/proof), newest first: one line a turn, each with its own provider and pass entry
  const rows = readProofs().filter((r: { session: string }) => r.session === S1 || r.session === S2);
  expect(rows.map((r: { provider: string; keyRef: string }) => [r.provider, r.keyRef])).toEqual([
    ["zai2", REF_2],
    ["zai", REF_1],
  ]);
});

test("server, folder and token credentials: no provider and no pass entry", () => {
  providers();
  for (const asked of ["server", "folder", undefined]) expect(proofOf(asked, S1)).toMatchObject({ provider: null, keyRef: null });
  // by hand: a server gateway can be the same door, and a token turn can carry the same kind of key
  const env = { ANTHROPIC_BASE_URL: DOOR, ANTHROPIC_AUTH_TOKEN: KEY_1, CLAUDE_CODE_OAUTH_TOKEN: "fake-oauth-token-abcdefghijklmnop" };
  for (const auth of ["server", "folder", "token:t2"])
    expect(turnProof({ engine: "cli", env, session: S1, turn: null, auth })).toMatchObject({ dest: "api.z.ai (Z.ai)", provider: null, keyRef: null });
  // a provider: that is not shaped like an id (parseAuth turns it into "server" first; here straight to turnProof)
  for (const auth of ["provider:", "provider:../x", "provider:Zai 2", "provider:zai2/x"])
    expect(turnProof({ engine: "cli", env, session: S1, turn: null, auth })).toMatchObject({ provider: null, keyRef: null });
});

test("a key value, or anything else that is not a pass entry's name, is never written as keyRef", () => {
  // config.json written by hand, past Settings' checks: a key VALUE where the entry's name belongs; a name with a space
  // and a line break; a row whose door this turn's env does not point at
  writeFileSync(
    configFile(),
    JSON.stringify({
      providers: [
        { id: "zai", name: "Z.ai (GLM)", baseUrl: DOOR, keyRef: KEY_1 },
        { id: "zai3", name: "Z.ai (GLM), third key", baseUrl: DOOR, keyRef: "not a name\n" },
        { id: "zai4", name: "Z.ai (GLM), fourth key", baseUrl: "https://api.example.invalid/api/anthropic", keyRef: REF_1 },
      ],
    }),
  );
  const env = { ANTHROPIC_BASE_URL: DOOR, ANTHROPIC_AUTH_TOKEN: KEY_1 }; // by hand: pass has no entry for a key value
  const of = (auth: string) => turnProof({ engine: "cli", env, session: S1, turn: null, auth });
  // the key is in the turn's env, so it is known to be a key
  const p = of("provider:zai");
  expect(p).toMatchObject({ provider: "zai", keyRef: null });
  expect(JSON.stringify(p)).not.toContain(KEY_1);
  expect(of("provider:zai3").keyRef).toBeNull();
  expect(of("provider:zai4")).toMatchObject({ provider: "zai4", keyRef: null });
  // a provider Settings no longer knows: the id is still what the turn ran as; its entry is not known, so not named
  expect(of("provider:zai9")).toMatchObject({ provider: "zai9", keyRef: null });
});

test("a credential value that turns up in another field of the record is dropped there; the names stay", () => {
  const OAUTH = "fake-oauth-token-abcdefghijklmnop";
  const env = { ANTHROPIC_AUTH_TOKEN: KEY_1, CLAUDE_CODE_OAUTH_TOKEN: OAUTH };
  const p = turnProof({ engine: "cli", env, session: S1, turn: null, model: `glm-${KEY_1}`, claude: `2.1.337-${OAUTH}`, auth: "server" });
  expect(p).toMatchObject({ model: null, claudeCode: null, creds: ["CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_AUTH_TOKEN"], provider: null, keyRef: null });
  expect(JSON.stringify(p)).not.toContain(KEY_1);
  expect(JSON.stringify(p)).not.toContain(OAUTH);
});

test("a credential value is looked for from 12 characters: a shorter one, exactly 12, is dropped", () => {
  const SHORT = "abcdefghijk", TWELVE = "abcdefghijkl"; // 11 and 12 characters
  const env = { ANTHROPIC_AUTH_TOKEN: SHORT, ANTHROPIC_API_KEY: TWELVE };
  const p = turnProof({ engine: "cli", env, session: S1, turn: null, model: `glm-${SHORT}`, claude: `2.1.337-${TWELVE}`, auth: "server" });
  expect(p).toMatchObject({ model: `glm-${SHORT}`, claudeCode: null });
});

test("a placeholder is not a key: an empty or short credential variable drops nothing", () => {
  providers();
  // by hand: a local gateway takes any text. "test" is inside the model and the pass entry's name; both stay
  const env = { ANTHROPIC_BASE_URL: DOOR, ANTHROPIC_AUTH_TOKEN: "test", ANTHROPIC_API_KEY: "" };
  const p = turnProof({ engine: "cli", env, session: S1, turn: null, model: "glm-test", auth: "provider:zai" });
  expect(p).toMatchObject({ model: "glm-test", provider: "zai", keyRef: REF_1, creds: ["ANTHROPIC_AUTH_TOKEN"] });
});
