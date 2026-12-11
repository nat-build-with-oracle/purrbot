import { expect, test } from "bun:test";
import { parsePrefer, preferOrgs } from "../../../bin/cli/prefer-org";

const o = (org: string, repo: string) => ({ org, repo });
const odin = [o("laris-co", "odin-oracle"), o("Soul-Brews-Studio", "odin-oracle")];

test("preferOrgs: the first saved org that has a match is the only one kept", () => {
  expect(preferOrgs(odin, ["laris-co"])).toEqual({ kept: [odin[0]], org: "laris-co", dropped: [odin[1]] });
  expect(preferOrgs(odin, ["LARIS-CO"]).org).toBe("laris-co"); // GitHub orgs ignore case; the registry's spelling is shown
  expect(preferOrgs(odin, ["nobody", "soul-brews-studio"]).kept).toEqual([odin[1]]);
  expect(preferOrgs(odin, [])).toEqual({ kept: odin, dropped: [] }); // nothing saved: every match, as before
  expect(preferOrgs(odin, ["nobody"])).toEqual({ kept: odin, dropped: [] });
});

test("parsePrefer: comma separated orgs, each once; none clears; anything else is refused", () => {
  expect(parsePrefer("laris-co")).toEqual(["laris-co"]);
  expect(parsePrefer(" laris-co , nat-build-with-oracle,laris-co")).toEqual(["laris-co", "nat-build-with-oracle"]);
  expect(parsePrefer("none")).toEqual([]);
  expect(parsePrefer("NONE")).toEqual([]);
  for (const bad of ["", "laris co", "-x", "a/b", "none,laris-co"]) expect(parsePrefer(bad)).toBeNull();
});
