// A name that matches oracles in several orgs (odin: laris-co/odin-oracle and Soul-Brews-Studio/odin-oracle): the orgs
// saved with `purrbot locate --prefer <org,...>` win, in the order given. The first of them that has any match is the
// only org used, and the matches in other orgs are not offered at all (Nat 2026-12-10: "eliminate ... use only from
// laris-co"). No saved orgs, or none of them has a match: every match stays, as before.
export function preferOrgs<T extends { org: string }>(matches: T[], prefer: readonly string[]): { kept: T[]; org?: string; dropped: T[] } {
  for (const want of prefer) {
    const kept = matches.filter((m) => m.org.toLowerCase() === want.toLowerCase());
    if (kept.length) return { kept, org: kept[0].org, dropped: matches.filter((m) => !kept.includes(m)) };
  }
  return { kept: matches, dropped: [] };
}

/** --prefer's value: GitHub orgs split on commas, each once; "none" clears the list. null = not an org name. */
export function parsePrefer(value: string): string[] | null {
  const orgs = [...new Set(value.split(",").map((s) => s.trim()).filter(Boolean))];
  const none = orgs.filter((o) => o.toLowerCase() === "none").length;
  if (none) return orgs.length === 1 ? [] : null; // "none" beside an org: unclear which was meant
  return orgs.length && orgs.every((o) => /^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/.test(o)) ? orgs : null;
}
