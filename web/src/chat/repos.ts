// Every repo in the ghq tree (server GET /api/repos), for New chat's picker and New bot's Folder box. One request per
// page load; the server keeps ghq's answer a few minutes.
import type { UnwrapSchema } from "elysia";
import type { SystemRepos } from "../../../server/models/system";
export type Repos = UnwrapSchema<typeof SystemRepos>;

let reposOnce: Promise<Repos | null> | null = null;
export const loadRepos = () =>
  (reposOnce ??= fetch("/api/repos")
    .then((r) => (r.ok ? (r.json() as Promise<Repos>) : null))
    .catch(() => null));
