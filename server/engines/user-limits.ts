// Limits of a fenced turn (a person with role user, or any turn in their folder), review 4 #2: the sandbox keeps the
// person away from files and the network, but not from the machine's disk, processes and time. So a fenced turn:
//   - runs `claude -p` in its own process group, with ulimit -u (processes, counted on top of what the account runs
//     now), -f (one file's size) and -t (CPU seconds per process): a fork bomb or a 200 MB dd stops at the limit;
//   - is killed with its whole group when it ends, and every process still carrying the person's TMPDIR is swept
//     (a `(trap '' HUP; sleep 901) &` survived the turn and the server before);
//   - has a wall-clock limit;
//   - one at a time per person;
//   - refuses to start when the person's folder is over its size cap (an admin cleans it).
// Numbers come from the environment (PURRBOT_USER_*), with the defaults below.
import { readdirSync, readFileSync, realpathSync } from "node:fs";
import { dlog } from "../core/debug";

const num = (name: string, dflt: number) => {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? v : dflt;
};
export const userLimits = () => ({
  diskMb: num("PURRBOT_USER_DISK_MB", 500),
  turnMin: num("PURRBOT_USER_TURN_MIN", 20),
  cpuSec: num("PURRBOT_USER_CPU_SEC", 900),
  fileMb: num("PURRBOT_USER_FILE_MB", 200),
  procs: num("PURRBOT_USER_PROCS", 256),
});

// how many processes this account runs now (ulimit -u counts them all, so the limit is on top of these)
function accountProcs(): number {
  const uid = process.getuid?.();
  try {
    const r = Bun.spawnSync(["ps", "-A", "-o", "uid="], { stdout: "pipe", stderr: "ignore", timeout: 3000 });
    return r.stdout.toString().split("\n").filter((l) => l.trim() === String(uid)).length;
  } catch {
    return 1000;
  }
}

/** what goes in front of `claude -p ...`: the ulimits, then its own process group (perl's setpgrp), then exec */
export function fencePrefix(): string[] {
  const l = userLimits();
  const sh = [
    `ulimit -u ${accountProcs() + l.procs}`,
    `ulimit -f ${Math.round(l.fileMb * 1024)}`, // KB blocks (bash as /bin/sh, measured on macOS)
    `ulimit -t ${Math.round(l.cpuSec)}`,
    `exec /usr/bin/perl -e 'setpgrp(0,0); exec @ARGV or die "exec: $!"' "$@"`,
  ].join("; ");
  return ["/bin/sh", "-c", sh, "purrbot-fence"];
}

/** the person's folder in KB (du), or 0 when it cannot be measured */
export function folderKb(dir: string): number {
  try {
    const r = Bun.spawnSync(["du", "-sk", dir], { stdout: "pipe", stderr: "ignore", timeout: 20000 });
    return Number(r.stdout.toString().split(/\s/)[0]) || 0;
  } catch {
    return 0;
  }
}
export function overDisk(dir: string): string | null {
  const l = userLimits();
  const kb = folderKb(dir);
  return kb > l.diskMb * 1024 ? `your folder holds ${Math.round(kb / 1024)} MB, over the ${l.diskMb} MB limit: ask an admin to clear it` : null;
}

/**
 * kill a fenced turn's process group, then any process still working in the person's folder, naming it on its command
 * line, or (Linux) carrying its TMPDIR. (macOS ps -E no longer shows other processes' env, so there the folder is the
 * mark: a process that leaves both the group and the folder survives, held only by ulimit -u and -t.)
 */
export function sweepFenced(scratch: string, pgid?: number) {
  if (pgid)
    try {
      process.kill(-pgid, "SIGKILL");
    } catch {}
  const roots = new Set([scratch]);
  try {
    roots.add(realpathSync(scratch));
  } catch {}
  const inside = (p: string) => [...roots].some((r) => p === r || p.startsWith(`${r}/`));
  // the folder itself or inside it, never a longer name beside it (.../mai2 for .../mai)
  const named = (cmd: string) => [...roots].some((r) => cmd.split(r).slice(1).some((rest) => rest === "" || /^[/\s"']/.test(rest)));
  const pids = new Set<number>();
  const uid = String(process.getuid?.() ?? "");
  try {
    // each own process's working folder: lines "p<pid>" then "n<path>"
    const r = Bun.spawnSync(["lsof", "-a", "-u", uid, "-d", "cwd", "-Fpn"], { stdout: "pipe", stderr: "ignore", timeout: 10000 });
    let pid = 0;
    for (const line of r.stdout.toString().split("\n")) {
      if (line.startsWith("p")) pid = Number(line.slice(1));
      else if (line.startsWith("n") && pid && inside(line.slice(1))) pids.add(pid);
    }
  } catch {}
  try {
    const r = Bun.spawnSync(["ps", "-x", "-o", "pid=,command="], { stdout: "pipe", stderr: "ignore", timeout: 5000 });
    for (const line of r.stdout.toString().split("\n")) {
      const m = /^\s*(\d+)\s(.*)$/.exec(line);
      if (m && named(m[2])) pids.add(Number(m[1]));
    }
  } catch {}
  if (process.platform === "linux")
    try {
      for (const d of readdirSync("/proc")) {
        if (!/^\d+$/.test(d)) continue;
        try {
          const env = readFileSync(`/proc/${d}/environ`, "utf8").split("\0");
          if (env.some((e) => e.startsWith("TMPDIR=") && inside(e.slice(7)))) pids.add(Number(d));
        } catch {}
      }
    } catch {}
  pids.delete(process.pid);
  const killed: number[] = [];
  for (const pid of pids)
    try {
      process.kill(pid, "SIGKILL");
      killed.push(pid);
    } catch {}
  if (killed.length) dlog("fence.swept", null, { scratch, killed });
}

// one running fenced turn per person (login, or the folder's owner for an admin's turn there)
const busy = new Set<string>();
export function takeTurnSlot(who: string): boolean {
  if (busy.has(who)) return false;
  busy.add(who);
  return true;
}
export function freeTurnSlot(who: string) {
  busy.delete(who);
}
