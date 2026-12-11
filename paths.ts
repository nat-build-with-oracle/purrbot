import { homedir } from "node:os";
import { join } from "node:path";

// a folder as a person types it: empty = home, ~ = home
export function expandDir(dir: string | undefined | null): string {
  const d = (dir ?? "").trim() || homedir();
  return d.startsWith("~") ? join(homedir(), d.slice(1)) : d;
}
