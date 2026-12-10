#!/usr/bin/env bun
// maw purr: the purrbot CLI as a maw plugin (Nat 2026-12-10: "make purr.sdk then use in maw purr and purrbot cli").
//
// `maw plugin install nat-build-with-oracle/purrbot` clones this repo, and maw runs this file with Bun and the words
// after `maw purr`. It is the same CLI as `purrbot` (bin/purrbot.ts), calling the server through the same purr SDK
// (sdk/): every command, flag, exit code and --json answer is the same. Only the name in its help and hints changes,
// so a hint says `maw purr ws use <id>` to someone who typed `maw purr`.
//
// The name is set before the CLI loads (a dynamic import: a static one would run the CLI first).
process.env.PURRBOT_CLI_NAME ||= "maw purr";
await import("../bin/purrbot");

export {}; // a module (top-level await); maw runs it as a script, since it exports no handler
