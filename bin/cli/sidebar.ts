// purrbot spaces: the herdr sidebar, in the terminal (Nat 2026-12-11, a screenshot of the sidebar: "the same layout;
// a worktree shows under its header"). One block per space: status icon + label, the branch below it, and the spaces
// that are worktrees of that repo nested under it with └─. RAM and the agent count sit on the right of the label line.
import type { Space } from "../../sdk";

export type Paint = { bold: (s: string) => string; dim: (s: string) => string; green: (s: string) => string; yellow: (s: string) => string; red: (s: string) => string; magenta: (s: string) => string };

export const ICON: Record<string, string> = { working: "◐", done: "✓", idle: "○", blocked: "⛔" };
const gb = (m: number) => (m >= 1024 ? `${(m / 1024).toFixed(1)} GB` : `${m} MB`);
const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

/** header spaces with their worktree spaces under them, in herdr's order. Pure. */
export function nest(spaces: Space[]): { head: Space; kids: Space[] }[] {
  const heads = spaces.filter((s) => !s.linked || !spaces.some((h) => !h.linked && h.hsession === s.hsession && h.checkout === s.root));
  return heads.map((head) => ({ head, kids: head.linked ? [] : spaces.filter((k) => k.linked && k.hsession === head.hsession && k.root === head.checkout) }));
}

/** the lines of one herdr session's sidebar. ram: the panes under each space too. Pure. */
export function sidebarLines(spaces: Space[], P: Paint, o: { width?: number; ram?: boolean } = {}): string[] {
  const width = Math.max(60, Math.min(o.width ?? 100, 140));
  const icon = (s: string) => {
    const i = ICON[s] ?? "·";
    return s === "working" ? P.yellow(i) : s === "blocked" ? P.red(i) : s ? P.green(i) : P.dim(i);
  };
  const right = (s: Space) => {
    const n = s.panes.filter((p) => p.agent).length;
    return `${gb(s.rssMb)}${n ? ` · ${n} agent${n > 1 ? "s" : ""}` : ""}`;
  };
  const block = (s: Space, indent: string, lead: string): string[] => {
    const r = right(s);
    // the right column ends at the same place on every line: RAM right-aligned to width
    const used = indent.length + lead.length + 2; // icon + space
    const label = cut(s.label, width - used - r.length - 2);
    const out = [`${indent}${P.dim(lead)}${icon(s.status)} ${P.bold(label)}${" ".repeat(Math.max(1, width - used - label.length - r.length))}${P.dim(r)}`];
    const sub = indent + " ".repeat(lead.length + 2);
    const branch = s.branch || (s.repo ? "(detached)" : "");
    if (branch) out.push(`${sub}${P.magenta(cut(branch, width - sub.length - 8))}${s.dirty ? P.dim(` +${s.dirty}`) : ""}`);
    if (o.ram)
      for (const p of [...s.panes].sort((a, b) => b.rssMb - a.rssMb).filter((p) => p.agent || p.rssMb >= 20))
        out.push(P.dim(`${sub}${p.pane.padEnd(9)} ${(p.agent ?? "shell").padEnd(7)} ${(p.agent ? p.status : "").padEnd(8)} ${gb(p.rssMb).padStart(7)}  ${p.agent ? `${p.parts.filter((x) => x.what.startsWith("MCP ")).reduce((n, x) => n + x.n, 0)} MCP` : p.top}`));
    return out;
  };
  const lines: string[] = [];
  for (const { head, kids } of nest(spaces)) {
    lines.push(...block(head, "", ""));
    // the last worktree gets └─, the ones before it ├─ (and their branch line keeps the │ going)
    kids.forEach((k, i) => {
      const last = i === kids.length - 1;
      const b = block(k, "  ", last ? "└─ " : "├─ ");
      lines.push(b[0], ...b.slice(1).map((l) => (last ? l : `  ${P.dim("│")}${l.slice(3)}`)));
    });
  }
  return lines;
}
