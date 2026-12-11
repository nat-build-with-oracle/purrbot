// The purrbot CLI's pure parts: argument parsing, the command list, help, output formatting, doctor's verdicts.
// Run with `bun test bin/cli`. Nothing here talks to a server or touches HOME.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "../../../bin/cli/args";
import { anyValueFlag, COMMANDS, commandNames, findCommand, GLOBAL, GROUPS, specFor } from "../../../bin/cli/commands";
import { evaluate, renderDoctor, type DoctorFacts } from "../../../bin/cli/doctor";
import { ago, closest, colorEnabled, displayWidth, ellipsize, fit, humanBytes, paint, stripAnsi, table } from "../../../bin/cli/format";
import { helpJson, renderCommand, renderOverview, wrap } from "../../../bin/cli/help";

const parse = (...argv: string[]) => parseArgs(argv, GLOBAL, specFor, anyValueFlag, closest);

describe("parseArgs", () => {
  test("a yes/no flag never eats the next word (ask neo --json hi kept its message)", () => {
    const p = parse("ask", "neo", "--json", "hi");
    expect(p.pos).toEqual(["ask", "neo", "hi"]);
    expect(p.flags.json).toBe(true);
    expect(p.errors).toEqual([]);
  });

  test("--dry before the message", () => {
    const p = parse("talk", "neo", "--dry", "status?");
    expect(p.pos).toEqual(["talk", "neo", "status?"]);
    expect(p.flags.dry).toBe(true);
  });

  test("value flags take the next word or =value", () => {
    expect(parse("bots", "--ws", "demo-team").flags.ws).toBe("demo-team");
    expect(parse("bots", "--ws=demo-team").flags.ws).toBe("demo-team");
    expect(parse("task", "shop", "count", "--detail", "--force is broken").flags.detail).toBe("--force is broken");
  });

  test("a value flag without its value is an error", () => {
    expect(parse("bots", "--ws").errors).toEqual(["--ws needs a value <id>"]);
    expect(parse("bots", "--ws", "--json").errors[0]).toBe("--ws needs a value <id>");
  });

  test("number flags must be numbers", () => {
    expect(parse("sessions", "--limit", "5").flags.limit).toBe("5");
    expect(parse("sessions", "--limit", "abc").errors).toEqual(['--limit wants a number, got "abc"']);
    expect(parse("active", "--minutes", "-3").errors[0]).toContain("--minutes");
  });

  test("an unknown flag is an error, with the closest name (a typo of --dry must not run the real turn)", () => {
    expect(parse("ask", "neo", "hi", "--dyr").errors).toEqual(["unknown flag --dyr for ask (did you mean --dry?)"]);
    expect(parse("status", "--minutes", "5").errors[0]).toStartWith("unknown flag --minutes for status");
  });

  test("a yes/no flag given a value is an error", () => {
    expect(parse("ask", "neo", "hi", "--dry=yes").errors).toEqual(['--dry takes no value (got "yes")']);
  });

  test("-- ends the flags; a quoted word with a space is a positional even with a leading --", () => {
    expect(parse("ask", "neo", "--dry", "--", "--weird", "--json").pos).toEqual(["ask", "neo", "--weird", "--json"]);
    const p = parse("send", "shop", "--to all of you, please");
    expect(p.pos).toEqual(["send", "shop", "--to all of you, please"]);
    expect(p.errors).toEqual([]);
  });

  test("-h and -v", () => {
    expect(parse("-h").flags.help).toBe(true);
    expect(parse("ask", "-h").flags.help).toBe(true);
    expect(parse("-v").flags.version).toBe(true);
  });

  test("the command is the first positional, also after flags that take a value", () => {
    expect(parse("--ws", "demo-team", "bots").cmd).toBe("bots");
    const p = parse("--limit", "5", "sessions");
    expect(p.cmd).toBe("sessions");
    expect(p.flags.limit).toBe("5");
    expect(parse("--help", "ask").cmd).toBe("ask");
    expect(parse().cmd).toBeUndefined();
  });

  test("an optional value: --debug raw, else --debug alone", () => {
    expect(parse("ask", "neo", "hi", "--debug", "raw").flags.debug).toBe("raw");
    const p = parse("ask", "neo", "--debug", "hi");
    expect(p.flags.debug).toBe(true);
    expect(p.pos).toEqual(["ask", "neo", "hi"]);
  });

  test("a flag means what its command says: --ask is a permission in ask, a question in sync", () => {
    const a = parse("ask", "neo", "--ask", "hi");
    expect(a.flags.ask).toBe(true);
    expect(a.pos).toEqual(["ask", "neo", "hi"]);
    expect(parse("sync", "shop", "--ask", "what blocks you?").flags.ask).toBe("what blocks you?");
  });

  test("an unknown command reports itself; its flags are not judged", () => {
    const p = parse("bogus", "--whatever", "x");
    expect(p.cmd).toBe("bogus");
    expect(p.errors).toEqual([]);
  });
});

describe("the command list", () => {
  test("every command has a group, a summary and a usage line; names are unique", () => {
    for (const c of COMMANDS) {
      expect(GROUPS).toContain(c.group);
      expect(c.summary.length).toBeGreaterThan(5);
      expect(c.usage.length).toBeGreaterThan(0);
    }
    expect(new Set(commandNames()).size).toBe(COMMANDS.length);
  });

  test("examples are purrbot commands", () => {
    for (const c of COMMANDS) for (const e of c.examples ?? []) expect(e).toContain("purrbot");
  });

  // the strict parser refuses any flag not listed: every flag bin/purrbot.ts reads must be in GLOBAL or a command
  test("every flag the CLI reads is declared somewhere", () => {
    const src = readFileSync(join(import.meta.dir, "..", "..", "..", "bin", "purrbot.ts"), "utf8");
    const used = new Set([...src.matchAll(/flags\.([a-z]+)|flags\["([a-z-]+)"\]/g)].map((m) => m[1] ?? m[2]));
    const declared = new Set([...Object.keys(GLOBAL), ...COMMANDS.flatMap((c) => Object.keys(c.flags ?? {}))]);
    const missing = [...used].filter((f) => !declared.has(f));
    expect(missing).toEqual([]);
  });

  test("every listed command is handled by bin/purrbot.ts", () => {
    const src = readFileSync(join(import.meta.dir, "..", "..", "..", "bin", "purrbot.ts"), "utf8");
    const handled = new Set([...src.matchAll(/cmd === "([a-z]+)"/g)].map((m) => m[1]));
    // answered before dispatch (help, version) or mapped onto another command (maw's verbs)
    for (const x of ["help", "version", "talk", "hey", "serve"]) handled.add(x);
    expect(commandNames().filter((n) => !handled.has(n))).toEqual([]);
  });

  test("findCommand and specFor", () => {
    expect(findCommand("talk")?.aliasOf).toBe("ask --live");
    expect(findCommand("list")?.name).toBe("who"); // an alias finds its command
    expect(findCommand("serve")?.name).toBe("serve"); // a command's own name wins over status's alias
    expect(specFor("nope")).toBeNull();
    expect(specFor("status")).toEqual({});
  });
});

describe("help", () => {
  const ctx = { version: "9.9.9", url: "http://127.0.0.1:4747", urlFromEnv: false, workspace: "local", width: 100 };

  test("the overview: every group, every listed command, examples, the version; no colour codes when off", () => {
    const o = renderOverview(paint(false), ctx);
    for (const g of GROUPS) expect(o).toContain(`\n${g}\n`);
    for (const c of COMMANDS.filter((x) => !x.hidden)) expect(o).toMatch(new RegExp(`\\n  ${c.name} +\\S`));
    expect(o).toContain("purrbot 9.9.9");
    expect(o).toContain("Examples");
    expect(o).not.toContain("\x1b[");
    expect(o.split("\n").every((l) => displayWidth(l) <= 120)).toBe(true);
  });

  test("one command: usage, flags (hidden ones left out), examples, global flags", () => {
    const h = renderCommand(findCommand("talk")!, paint(false), ctx);
    expect(h).toContain("purrbot talk <bot|folder|oracle>");
    expect(h).toContain("--wait");
    // hidden flags stay out of the Flags list (--live still shows in "runs purrbot ask --live")
    expect(h).not.toMatch(/^ {2}--live\b/m);
    expect(h).not.toMatch(/^ {2}--fresh\b/m);
    expect(h).toContain("runs purrbot ask --live");
    expect(h).toContain("Examples");
    expect(h).toContain("Global: --ws <id>");
  });

  test("wrap keeps to the width", () => {
    const lines = wrap("one two three four five six seven eight nine ten", 20, "  ");
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.every((l) => l.length <= 20)).toBe(true);
    expect(lines[1].startsWith("  ")).toBe(true);
  });

  test("help --json lists every command with its flags", () => {
    const j = helpJson(ctx);
    expect(j.commands.length).toBe(COMMANDS.length);
    expect(j.commands.find((c) => c.name === "sessions")?.flags).toEqual([{ flag: "--limit", kind: "number", arg: "<n>", help: "how many (default 20)" }]);
    expect(j.exitCodes[2]).toBe("usage error");
    expect(j.exitCodes[3]).toContain("API give-up");
  });
});

describe("format", () => {
  test("colour: a terminal, unless NO_COLOR (not empty), --no-color or TERM=dumb; FORCE_COLOR for a pipe", () => {
    expect(colorEnabled(true, {})).toBe(true);
    expect(colorEnabled(false, {})).toBe(false);
    expect(colorEnabled(true, { NO_COLOR: "1" })).toBe(false);
    expect(colorEnabled(true, { NO_COLOR: "" })).toBe(true);
    expect(colorEnabled(true, {}, true)).toBe(false);
    expect(colorEnabled(true, { TERM: "dumb" })).toBe(false);
    expect(colorEnabled(false, { FORCE_COLOR: "1" })).toBe(true);
    expect(colorEnabled(false, { FORCE_COLOR: "0" })).toBe(false);
    expect(colorEnabled(false, { FORCE_COLOR: "1", NO_COLOR: "1" })).toBe(false);
  });

  test("paint: codes only when on; status marks are words in a pipe", () => {
    expect(paint(false).red("x")).toBe("x");
    expect(paint(true).red("x")).toBe("\x1b[31mx\x1b[0m");
    expect([paint(false).ok, paint(false).warn, paint(false).fail]).toEqual(["ok", "warn", "FAIL"]);
    expect(stripAnsi(paint(true).ok)).toBe("✓");
  });

  test("display width: Thai marks take no column, CJK takes two, colour codes none", () => {
    expect(displayWidth("abc")).toBe(3);
    expect(displayWidth("ที่")).toBe(1);
    expect(displayWidth("ของ")).toBe(3);
    expect(displayWidth("日本")).toBe(4);
    expect(displayWidth("\x1b[31mred\x1b[0m")).toBe(3);
  });

  test("fit pads and cuts by columns; ellipsize ends a cut with …", () => {
    expect(fit("hello", 3)).toBe("hel");
    expect(fit("hi", 4)).toBe("hi  ");
    expect(fit("日本語", 5)).toBe("日本 ");
    expect(ellipsize("hello world", 6)).toBe("hello…");
    expect(ellipsize("short", 10)).toBe("short");
  });

  test("table: aligned columns, right-aligned numbers, no trailing spaces", () => {
    const t = table(
      [
        ["a", "1", "x"],
        ["long-id", "200", ""],
      ],
      { align: ["left", "right"] },
    );
    expect(t).toEqual(["a          1  x", "long-id  200"]);
  });

  test("table: Thai text keeps the columns straight; the flex column is cut to the width", () => {
    const t = table(
      [
        ["ของ ARRA", "ok"],
        ["m5", "ok"],
      ],
      {},
    );
    expect(displayWidth(t[0].split("ok")[0])).toBe(displayWidth(t[1].split("ok")[0]));
    const cut = table([["id", "a very long title that will not fit"]], { maxWidth: 20 });
    expect(displayWidth(cut[0])).toBeLessThanOrEqual(20);
    expect(cut[0].endsWith("…")).toBe(true);
  });

  test("table: a header row", () => {
    expect(table([["x", "1"]], { head: ["name", "n"] })).toEqual(["name  n", "x     1"]);
  });

  test("sizes and ages", () => {
    expect(humanBytes(512)).toBe("512 B");
    expect(humanBytes(2048)).toBe("2.0 KB");
    expect(humanBytes(5 * 2 ** 20)).toBe("5.0 MB");
    expect(ago(42_000)).toBe("42s");
    expect(ago(7 * 60_000)).toBe("7m");
    expect(ago(3 * 3_600_000)).toBe("3h");
    expect(ago(2 * 86_400_000)).toBe("2d");
  });

  test("closest: typos, swapped letters, prefixes; nothing for a stranger", () => {
    expect(closest("stauts", commandNames())).toBe("status");
    expect(closest("dyr", ["dry", "json"])).toBe("dry");
    expect(closest("sess", commandNames())).toBe("sessions");
    expect(closest("xyzzy", commandNames())).toBeNull();
  });
});

describe("doctor", () => {
  const base = (over: Partial<DoctorFacts> = {}): DoctorFacts => ({
    cli: { version: "0.6.0", bun: "1.4.5", path: "/x/bin/purrbot.ts" },
    url: "http://127.0.0.1:4747",
    urlFromEnv: false,
    local: true,
    server: { ok: true, ms: 5, info: { machine: "m5", version: "0.6.0", claude: "/bin/claude", claudeVersion: "2.1.337", configFile: "/h/.config/purrbot/config.json", port: 4747 } },
    keep: { ok: true, value: {} },
    data: { ok: true, value: [{ what: "Rooms", path: "/h/.config/purrbot/rooms", files: 3, bytes: 3000 }] },
    dataDirExists: true,
    cliConfig: { path: "/h/.config/purrbot/cli.json", exists: true, workspace: "demo-team", talk: 2 },
    workspace: { id: "demo-team", probe: { ok: true, value: { name: "Demo team", bots: [1, 2] } } },
    herdrPanes: { ok: true, value: [] },
    peers: { ok: true, value: { tailnet: { online: 4, peers: [{ name: "white", machine: "white", state: "ok" }, { name: "gb", machine: null, state: "pair" }] } } },
    tools: { claude: { path: "/bin/claude", version: "2.1.337" }, herdr: { path: "/bin/herdr", version: "herdr 0.9.5" }, maw: { path: null }, tailscale: { path: "/bin/tailscale" } },
    served: null,
    ...over,
  });
  const status = (checks: ReturnType<typeof evaluate>, name: string) => checks.find((c) => c.name === name)?.status;

  test("a healthy setup: nothing fails or warns", () => {
    const c = evaluate(base());
    expect(c.filter((x) => x.status === "fail" || x.status === "warn")).toEqual([]);
    expect(c.find((x) => x.name === "peers")?.detail).toContain("white, gb (needs pairing)");
    expect(status(c, "maw")).toBe("info");
  });

  test("no server: it fails with the next step; the server checks are left out", () => {
    const c = evaluate(base({ server: { ok: false, error: "connection refused" } }));
    const s = c.find((x) => x.name === "server")!;
    expect(s.status).toBe("fail");
    expect(s.hint).toContain("bun server.ts");
    expect(c.some((x) => x.name === "version" || x.name === "peers")).toBe(false);
  });

  test("an older server: no version, no keep route", () => {
    const c = evaluate(base({ server: { ok: true, ms: 3, info: { machine: "m5" } }, keep: { ok: false, missing: true, error: "not found" } }));
    expect(status(c, "version")).toBe("warn");
    expect(c.find((x) => x.name === "features")?.detail).toContain("keep");
  });

  test("a version mismatch warns; a missing workspace fails; a broken cli.json fails", () => {
    expect(status(evaluate(base({ server: { ok: true, ms: 1, info: { version: "0.5.0" } } })), "version")).toBe("warn");
    expect(status(evaluate(base({ workspace: { id: "nope", probe: { ok: false, missing: false, error: "no such workspace" } } })), "workspace")).toBe("fail");
    expect(status(evaluate(base({ cliConfig: { path: "/h/cli.json", exists: true, error: "not valid JSON", talk: 0 } })), "cli config")).toBe("fail");
  });

  test("render: words in a pipe, hints under their check, the tally last", () => {
    const out = renderDoctor(evaluate(base({ server: { ok: false, error: "connection refused" } })), paint(false), "http://127.0.0.1:4747");
    expect(out).toContain("FAIL server");
    expect(out).toContain("hint: start it");
    expect(out.trim().split("\n").at(-1)).toMatch(/^1 failed · 0 warnings · \d+ ok$/);
  });
});
