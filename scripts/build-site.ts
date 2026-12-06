// Build one hosted site (ginger = Classic, lilac = Purple, flame = Claude look; Nat 2026-12-06: "make cool name not a b c",
// named for the cat each look wears) into site-dist/<site>, never dist/ (the running server serves that). lilac and flame
// get the Siamese icons. The bundle is public: the build fails on any IP, tailnet name,
// port or home path in it, except purrbot's default port on this computer (below).
//   bun scripts/build-site.ts lilac && bunx wrangler deploy -c deploy/wrangler.lilac.json
import { $ } from "bun";

const site = process.argv[2] ?? "";
if (!/^(ginger|lilac|flame)$/.test(site)) {
  console.error("usage: bun scripts/build-site.ts <ginger|lilac|flame>");
  process.exit(2);
}
const out = `site-dist/${site}`;
await $`bunx vite build --outDir ../${out} --emptyOutDir`.env({ ...process.env, VITE_SITE: site });
if (site !== "ginger") await $`cp web/site-icons/siamese/purrbot.png web/site-icons/siamese/favicon.png web/site-icons/siamese/apple-touch-icon.png ${out}/`;
const leak = "100\\.[0-9]+\\.[0-9]+\\.[0-9]+|192\\.168\\.[0-9.]+|ts\\.net|(?:localhost|127\\.0\\.0\\.1)?:4747|:4748|/opt/|/Users/";
// The one exception (Nat 2026-12-06, "auto detect?", asked again after being told it needs this): purrbot's default port
// on this computer, so a browser that never connected finds it (discover.ts). It reaches only the visitor's own machine:
// purrbot listens on 127.0.0.1. The tailnet port, IPs and tailnet names stay out.
const allowed = new Set(["localhost:4747", "127.0.0.1:4747"]);
const hits = (await $`rg -o --no-filename ${leak} ${out}`.nothrow().text())
  .split("\n")
  .filter((x) => x && !allowed.has(x))
  .join("\n");
if (hits) {
  console.error(`private-looking strings in ${out}, not deploying:\n${hits.split("\n").slice(0, 10).join("\n")}`);
  process.exit(1);
}
console.log(`${out} ready (privacy check: clean)`);
