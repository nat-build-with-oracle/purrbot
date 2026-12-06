#!/usr/bin/env bun
// App Store Connect API for purrbot's TestFlight. Key id / issuer id come from `pass apple/asc-api-nsm` at run time and
// the key from ~/.appstoreconnect/private_keys/AuthKey_<id>.p8; neither (nor the token) is ever printed.
//   bun asc.ts check      exit 3 when the app record does not exist yet
//   bun asc.ts status     app record, last builds with their processing state, TestFlight groups
//   bun asc.ts internal   internal group "purrbot" that gets every build automatically, with the Account Holder in it
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

const BID = "co.laris.purrbot";
const GROUP = "purrbot";

const entry = execFileSync("pass", ["show", "apple/asc-api-nsm"], { encoding: "utf8" });
const kid = entry.match(/^key_id:\s*(\S+)/m)?.[1];
const iss = entry.match(/^issuer_id:\s*(\S+)/m)?.[1];
if (!kid || !iss) throw new Error("pass apple/asc-api-nsm: key_id / issuer_id missing");
const pem = readFileSync(`${process.env.HOME}/.appstoreconnect/private_keys/AuthKey_${kid}.p8`, "utf8");
const der = Buffer.from(pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, ""), "base64");
const key = await crypto.subtle.importKey("pkcs8", der, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
const b64u = (b: ArrayBuffer | string) => Buffer.from(typeof b === "string" ? b : new Uint8Array(b)).toString("base64url");
const now = Math.floor(Date.now() / 1000);
const unsigned = `${b64u(JSON.stringify({ alg: "ES256", kid, typ: "JWT" }))}.${b64u(
  JSON.stringify({ iss, iat: now, exp: now + 900, aud: "appstoreconnect-v1" }),
)}`;
const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(unsigned));
const token = `${unsigned}.${b64u(sig)}`;

type Res = { id: string; attributes: Record<string, any> };
async function api(method: string, path: string, body?: unknown): Promise<any> {
  const res = await fetch(`https://api.appstoreconnect.apple.com${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path.split("?")[0]} -> HTTP ${res.status} ${text.slice(0, 400)}`);
  return text ? JSON.parse(text) : {};
}

const cmd = process.argv[2] ?? "status";
const app: Res | undefined = (await api("GET", `/v1/apps?filter[bundleId]=${BID}`)).data[0];
if (!app) {
  console.log(`no App Store Connect app record for ${BID} yet: create it first (docs/ios-testflight.md)`);
  process.exit(3);
}
if (cmd === "check") {
  console.log(`app record ${app.attributes.name} (${app.id}) ${app.attributes.bundleId}`);
  process.exit(0);
}
const groups = async (): Promise<Res[]> =>
  (await api("GET", `/v1/apps/${app.id}/betaGroups?fields[betaGroups]=name,isInternalGroup,hasAccessToAllBuilds`)).data;

if (cmd === "status") {
  console.log(`app ${app.attributes.name} (${app.id}) ${app.attributes.bundleId} sku ${app.attributes.sku}`);
  const builds = await api("GET", `/v1/builds?filter[app]=${app.id}&sort=-uploadedDate&limit=5&include=preReleaseVersion`);
  const versions = new Map((builds.included ?? []).map((v: Res) => [v.id, v.attributes.version]));
  for (const b of builds.data as any[]) {
    const v = versions.get(b.relationships?.preReleaseVersion?.data?.id) ?? "?";
    console.log(`build ${v} (${b.attributes.version}) ${b.attributes.processingState} uploaded ${b.attributes.uploadedDate}`);
  }
  for (const g of await groups()) {
    const t = await api("GET", `/v1/betaGroups/${g.id}/betaTesters?limit=50&fields[betaTesters]=email,state`);
    const who = (t.data as Res[]).map((x) => `${x.attributes.email}:${x.attributes.state}`).join(", ");
    console.log(`group ${g.attributes.name} internal=${g.attributes.isInternalGroup} allBuilds=${g.attributes.hasAccessToAllBuilds} testers: ${who || "none"}`);
  }
} else if (cmd === "internal") {
  let group = (await groups()).find((g) => g.attributes.isInternalGroup && g.attributes.name === GROUP);
  group ??= (
    await api("POST", "/v1/betaGroups", {
      data: {
        type: "betaGroups",
        attributes: { name: GROUP, isInternalGroup: true, hasAccessToAllBuilds: true },
        relationships: { app: { data: { type: "apps", id: app.id } } },
      },
    })
  ).data;
  const holder: Res = (await api("GET", "/v1/users?filter[roles]=ACCOUNT_HOLDER&fields[users]=username,firstName,lastName")).data[0];
  const email = holder.attributes.username;
  const same = (t: Res) => String(t.attributes.email ?? "").toLowerCase() === email.toLowerCase();
  const inGroup: Res[] = (await api("GET", `/v1/betaGroups/${group!.id}/betaTesters?limit=200&fields[betaTesters]=email`)).data;
  if (!inGroup.some(same)) {
    try {
      await api("POST", "/v1/betaTesters", {
        data: {
          type: "betaTesters",
          attributes: { email, firstName: holder.attributes.firstName, lastName: holder.attributes.lastName },
          relationships: { betaGroups: { data: [{ type: "betaGroups", id: group!.id }] } },
        },
      });
    } catch (err) {
      // the tester exists already (one record per app): link an existing record with the same email instead
      const known = ((await api("GET", `/v1/betaTesters?filter[email]=${encodeURIComponent(email)}&limit=50&fields[betaTesters]=email`)).data as Res[]).find(same);
      if (!known) throw err;
      await api("POST", `/v1/betaGroups/${group!.id}/relationships/betaTesters`, { data: [{ type: "betaTesters", id: known.id }] });
    }
  }
  console.log(`internal group "${GROUP}" (${group!.id}) gets every build; Account Holder is a tester`);
} else {
  console.error("usage: bun asc.ts check|status|internal");
  process.exit(64);
}
