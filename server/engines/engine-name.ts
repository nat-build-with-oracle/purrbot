// A name config.json and the per-folder prefs may hold for an engine: a built-in (cli, pool, oneshot, omp) or an engine
// plugin's id, installed now or not (registry.ts decides at turn time). No imports: config.ts and prefs.ts use it.
export const ENGINE_NAME = /^[a-z0-9][a-z0-9-]{0,39}$/;
export const isEngineName = (s: unknown): s is string => typeof s === "string" && ENGINE_NAME.test(s);
