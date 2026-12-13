// Outside commands, the way git and cargo find theirs (Nat 2026-12-13: "purrbot oc"): an executable named
// `purrbot-<name>` on PATH runs as `purrbot <name> ...`, with every word after the name passed as typed.
// purrbot's own commands always win, so nothing on PATH can take over `purrbot status` or `purrbot ask`.
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";

export type OutsideCommand = { name: string; path: string };

const PREFIX = "purrbot-";
const NAME = /^[a-z][a-z0-9-]*$/;

/** the program behind `purrbot <name>` when purrbot has no command of that name, or null */
export function outsideCommand(name: string | undefined, isOwn: (name: string) => boolean, path = process.env.PATH): string | null {
  if (!name || !NAME.test(name) || isOwn(name)) return null;
  return Bun.which(PREFIX + name, { PATH: path ?? "" });
}

/** every `purrbot-<name>` program on `path`, the first directory's copy winning as in a shell, for help to list */
export function outsideCommands(path: string | undefined, isOwn: (name: string) => boolean): OutsideCommand[] {
  const found = new Map<string, string>();
  for (const dir of (path ?? "").split(":").filter(Boolean)) {
    let files: string[];
    try {
      files = readdirSync(dir);
    } catch {
      continue;
    }
    for (const file of files) {
      const name = file.startsWith(PREFIX) ? file.slice(PREFIX.length) : "";
      if (!NAME.test(name) || found.has(name) || isOwn(name)) continue;
      const full = join(dir, file);
      try {
        const st = statSync(full); // follows a symlink: ~/.local/bin/purrbot-oc -> oracle-chat/bin/oc.ts
        if (st.isFile() && st.mode & 0o111) found.set(name, full);
      } catch {}
    }
  }
  return [...found].map(([name, full]) => ({ name, path: full })).sort((a, b) => a.name.localeCompare(b.name));
}
