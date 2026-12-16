// Team control from the charter (Nat 2026-11-29): each member is awake (a live herdr agent in its folder) or asleep.
// Wake: its herdr-sleep card if it has one (same argv, --channels too), else `claude --resume <newest>` in its
// folder, in the charter's herdr session. Sleep: herdr-sleep (transcript kept; refuses a working agent).
// Asleep members still answer in purrbot, one turn at a time. Only members on this machine; others: their agent.
// routes/team.ts calls it for /api/workspaces/:ws/(live|wake-all|sleep-all|start|room-in|room-out|bots/:bot/(wake|sleep))
// and /api/local/(wake|sleep). It answers a value, or status() for a refusal.
import { status } from "elysia";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { theSessionIndex } from "../sessions/index";
import { dlog } from "../core/debug";
import { herdrEnv, paneAuthPrefix } from "../core/env";
import { ensureHerdrSession, herdrAgents, herdrAgentsAsync, herdrArgs, herdrSessions, herdrWaiting, isFresh, paneIn, runInHerdr, runInPane } from "./herdr";
import { keepOf, memberKey, setKeep, type Sleep } from "../sessions/keep";
import { machines } from "./machines";
import type { Workspace, WsBot } from "../workspaces/workspaces";
import type { Purr } from "../app";

export type TeamWhat = "live" | "wake-all" | "sleep-all" | "start" | "room-in" | "room-out" | "bot";

export async function teamControl(purr: Purr, ws: Workspace, what: TeamWhat, botId: string | undefined, act: "wake" | "sleep" | undefined, method: string, q: { by?: string; pane?: string }) {
  const ms = await machines();
  const isLocal = (b: WsBot) => !b.machine || b.machine.toLowerCase() === purr.machine;
  // every running herdr session on this machine (machines() "local" sees one), plus claude panes still at a
  // first-run prompt (no session id yet): those are awake and waiting for someone, not asleep. A fresh claude past that
  // prompt is idle with no session id too (none until its first message): herdr's "idle" stays idle (nsmbox, 2026-12-11)
  const here = [...(await herdrAgentsAsync()), ...herdrWaiting().map((a) => ({ ...a, status: a.status === "idle" ? "idle" : "needs you" }))];
  const sameDir = (cwd: string | undefined, b: WsBot) => Boolean(cwd) && (cwd === b.cwd || cwd!.split("/").pop() === b.cwd.split("/").pop());
  const liveOf = (b: WsBot) => {
    if (isLocal(b)) {
      const a = here.find((x) => sameDir(x.cwd, b));
      return { bot: b.id, name: b.name, machine: b.machine ?? purr.machine, local: true, awake: Boolean(a), pane: a?.pane ?? null, status: a?.status ?? null, session: a?.sessionId || null, herdr: a?.hsession ?? null, liveSession: a?.hsession ?? null, ws: a?.workspace ?? null, ...purr.gitWhere(b.cwd) };
    }
    // every saved machine on that host (white has one per herdr session: laris-co, phonebooth-team, nsm ...);
    // the first one only missed pigment, awake in phonebooth-team (2026-11-29)
    const onHost = ms.filter((m) => m.label !== "local" && m.host.toLowerCase().includes(String(b.machine).toLowerCase()));
    const mc = onHost.find((m) => m.agents.some((x) => sameDir(x.cwd, b))) ?? onHost[0];
    const a = mc?.agents.find((x) => sameDir(x.cwd, b));
    // the purrbot on that machine (PURRBOT_PEERS), so Chat runs there, in the member's own session
    const peer = (process.env.PURRBOT_PEERS ?? "").split(",").map((x) => x.trim().replace(/\/$/, "")).find((u) => u && new URL(u).hostname.split(".")[0].toLowerCase() === String(b.machine).toLowerCase()) ?? null;
    return { bot: b.id, name: b.name, machine: String(b.machine), local: false, awake: Boolean(a), pane: a?.pane ?? null, status: a?.status ?? null, session: a?.session ?? null, herdr: mc?.label ?? null, liveSession: a ? (mc?.session ?? null) : null, peer };
  };
  // a long-run member's state as the keeper sees it (keep.ts): awake / waking / stopped / failed
  const keepRow = (b: WsBot) => (b.sleep === "longrun" ? keepOf(memberKey(ws.id, b.id)) : null);
  if (what === "live" && method === "GET") {
    const rows = ws.bots.map((b) => ({ ...liveOf(b), sleep: b.sleep ?? null, keep: keepRow(b) }));
    // a remote member that looks asleep may be running outside herdr's view (started by its full binary path):
    // ask the purrbot on its machine, which also checks processes in the member's folder
    const ask = new Map<string, { name: string; cwd: string; i: number }[]>();
    rows.forEach((r, i) => {
      const peer = (r as { peer?: string | null }).peer;
      if (!r.local && !r.awake && peer) ask.set(peer, [...(ask.get(peer) ?? []), { name: ws.bots[i].name, cwd: ws.bots[i].cwd, i }]);
    });
    await Promise.all(
      [...ask].map(async ([peer, ms]) => {
        const r = await fetch(`${peer}/api/local/status`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ members: ms.map(({ name, cwd }) => ({ name, cwd })) }), signal: AbortSignal.timeout(8000) }).catch(() => null);
        const d = r?.ok ? ((await r.json()) as { awake: boolean; pids?: number[]; status?: string | null }[]) : [];
        d.forEach((x, k) => {
          if (x?.awake) rows[ms[k].i] = { ...rows[ms[k].i], awake: true, status: x.status ?? `running outside herdr (pid ${(x.pids ?? []).join(", ")})` };
        });
      }),
    );
    return rows;
  }
  if (method !== "POST") return status(405, { error: "POST" });
  const label = (b: WsBot) => b.name.replace(/[^\w.-]/g, "-");
  // hint.pane: where the keeper last saw this member (keep.ts). herdr brings a pane back after a restart; when it
  // came back as a plain shell (herdr did not resume its claude), the member is started in it again
  const wake = async (b: WsBot, hint?: { pane?: string }) => {
    const l = liveOf(b);
    if (l.awake) return { ...l, did: "already awake" };
    if (!l.local) return { ...l, did: await viaPeer(b, "wake") };
    // herdr only sees an agent it recognises as claude: a bot started by its full versioned path
    // (~/.local/share/claude/versions/2.1.331) is invisible to it, and an Open then started a SECOND copy with
    // Discord on (pigment on white, 2026-11-29). Any claude process already in this folder means awake.
    // the herdr session it went to sleep from (purrbot records it: herdr-sleep's card does not), else the charter's
    const slept = purr.sleptIn()[label(b)];
    const running = herdrSessions();
    // the charter's session wins; started headless when it is down, never swapped for another team's session
    const want = slept && running.includes(slept) ? slept : b.session ?? null;
    const hs = want ? (ensureHerdrSession(want) ? want : "") : running[0];
    if (!hs) return { ...l, did: want ? `herdr session ${want} would not start` : "no herdr session is running" };
    // a session purrbot just brought up holds panes herdr restored on its own, without the member's keys (token,
    // provider, Discord bot key). Close that pane and start it below the proper way, resuming the same conversation.
    const launchFile = [join(b.cwd, ".discord", "launch.sh"), join(b.cwd, "discord", "launch.sh")].find((f) => existsSync(f));
    const needsKeys = Boolean(paneAuthPrefix(b.cwd, b.token)) || Boolean(b.discord && b.tokenRef) || Boolean(launchFile);
    let reopened = false;
    if (isFresh(hs) && needsKeys) {
      const restored = paneIn(hs, b.cwd);
      if (restored) {
        Bun.spawnSync(["herdr", ...herdrArgs(hs), "pane", "close", restored], { env: herdrEnv(), stdout: "ignore", stderr: "ignore", timeout: 5000 });
        for (let i = 0; i < 20 && purr.claudeIn(b.cwd).length; i++) Bun.sleepSync(250);
        dlog("team.wake", null, { bot: b.id, via: "restored-without-keys", closed: restored });
        reopened = true;
      }
    }
    const pids = purr.claudeIn(b.cwd);
    if (pids.length) return { ...l, awake: true, did: `already running here outside herdr's view (pid ${pids.join(", ")}): not started again` };
    // a pane already in this folder (restored by herdr when its session came back up, or opened by hand): use it
    const there = paneIn(hs, b.cwd);
    const shell = Boolean(there && hint?.pane === there && !herdrAgents(true).some((a) => a.pane === there && a.hsession === hs) && !herdrWaiting().some((a) => a.pane === there && a.hsession === hs));
    if (there && !shell) return { ...l, awake: true, pane: there, did: `already open in ${hs} ${there}: not started again` };
    const reuse = shell ? there : null;
    // a Discord bot body: its own launch script brings the bot key (from pass) and its exact flags. herdr-sleep's
    // card does not carry the key, and a bot woken from it came up with the Discord plugin failed (pigment on white,
    // 2026-11-29, found by white's agent). Same rule as laris-team tools/space-sleep.sh: RESUME=1 <launch.sh>.
    const launch = [join(b.cwd, ".discord", "launch.sh"), join(b.cwd, "discord", "launch.sh")].find((f) => existsSync(f));
    if (launch) {
      // RESUME=1 (laris-team .discord/launch.sh) and RESUME_ID=<newest conversation> (discord/launch.sh scripts
      // resume only with an id: without it pigment would have started a fresh conversation, white's agent 2026-11-29)
      const rid = (await theSessionIndex().listDir(b.cwd, { limit: 1 }).catch(() => []))[0]?.sessionId;
      const ran = runInHerdr(hs, b.cwd, b.name, `RESUME=1${rid ? ` RESUME_ID=${rid}` : ""} '${launch}'`);
      dlog("team.wake", null, { bot: b.id, via: "launch.sh", ...ran });
      return { ...l, did: `woke with its launch script (Discord bot key) in ${hs}`, pane: ran.pane };
    }
    // a Discord bot from the charter (Nat's step 5: the charter starts the code, with its token): the Claude account
    // key and the bot key are read by pass on this machine, inside the pane; purrbot never sees them. A sleep card
    // carries neither: thor woken from its card came up with no account key and Discord failed (2026-11-29).
    if (b.discord && b.tokenRef) {
      const rid = (await theSessionIndex().listDir(b.cwd, { limit: 1 }).catch(() => []))[0]?.sessionId;
      const q = (x: string) => `'${x.replace(/'/g, "'\\''")}'`;
      const env = [
        ...(b.token ? [`CLAUDE_CODE_OAUTH_TOKEN="$(pass show ${q(`claude/token-${b.token}`)} | head -1)"`] : []),
        `DISCORD_BOT_TOKEN="$(pass show ${q(b.tokenRef)} | head -1)"`,
        `DISCORD_STATE_DIR=${q(b.stateDir ?? join(homedir(), ".claude", "channels", b.name))}`,
      ].join(" ");
      const ran = runInHerdr(hs, b.cwd, b.name, `${env} ${purr.claude() ?? "claude"} --dangerously-skip-permissions --channels=plugin:discord@claude-plugins-official${rid ? ` --resume ${rid}` : ""}${purr.paneModel(b.cwd, rid ?? null, b.token)}`);
      dlog("team.wake", null, { bot: b.id, via: "charter", token: b.token ?? null, tokenRef: b.tokenRef, resume: rid ?? null, ...ran });
      return { ...l, did: `started from its charter (account ${b.token ?? "default"}, Discord on${rid ? `, resuming ${rid.slice(0, 8)}` : ""}) in ${hs}`, pane: ran.pane };
    }
    const hsTool = purr.fleetTool("herdr-sleep");
    const card = existsSync(hsTool) ? Bun.spawnSync([hsTool, "list"], { stdout: "pipe", stderr: "pipe", timeout: 8000 }).stdout.toString() : "";
    const row = card.split("\n").find((x) => x.startsWith(`${label(b)} `) && /\basleep\b/.test(x));
    const cardSid = row?.trim().split(/\s+/)[2] ?? "";
    // a card is usable only if its session has a transcript here: a session that never had a turn was never
    // saved, and `claude --resume` then fails ("No conversation found", found in the charter test 2026-11-29)
    const known = (await theSessionIndex().listDir(b.cwd, { limit: 50 }).catch(() => [])).some((x) => x.sessionId.startsWith(cardSid));
    // a folder with its own credentials (prefs / Settings: a provider or a token) resumes the card's session through
    // runInHerdr, so the pane gets those credentials; herdr-sleep wake would start it with the herdr server's env
    const prefix = paneAuthPrefix(b.cwd, b.token);
    if (row && cardSid && known && prefix) {
      const sid = (await theSessionIndex().listDir(b.cwd, { limit: 50 }).catch(() => [])).find((x) => x.sessionId.startsWith(cardSid))?.sessionId ?? cardSid;
      const skip = purr.folderSkips(b.cwd) ? " --dangerously-skip-permissions" : "";
      const ran = runInHerdr(hs, b.cwd, b.name, `${prefix}${purr.claude() ?? "claude"} --resume ${sid}${purr.paneModel(b.cwd, sid, b.token)}${skip}`);
      dlog("team.wake", null, { bot: b.id, via: "card+credentials", resume: sid, ...ran });
      return { ...l, did: `woke from its sleep card with its own credentials in ${hs}`, pane: ran.pane };
    }
    if (row && cardSid && known) {
      const r = Bun.spawnSync([purr.fleetTool("herdr-sleep"), "wake", label(b), "--session", hs], { stdout: "pipe", stderr: "pipe", timeout: 60000 });
      dlog("team.wake", null, { bot: b.id, via: "herdr-sleep", rc: r.exitCode });
      return { ...l, did: r.exitCode === 0 ? `woke from its sleep card in ${hs}` : `herdr-sleep wake failed: ${r.stderr.toString().trim().slice(0, 160)}` };
    }
    const newest = (await theSessionIndex().listDir(b.cwd, { limit: 1 }).catch(() => []))[0]?.sessionId;
    const skip = purr.folderSkips(b.cwd) ? " --dangerously-skip-permissions" : "";
    const cmd = `${paneAuthPrefix(b.cwd, b.token)}${purr.claude() ?? "claude"}${newest ? ` --resume ${newest}` : ""}${purr.paneModel(b.cwd, newest ?? null, b.token)}${skip}`;
    const ran = reuse ? runInPane(hs, reuse, cmd) : runInHerdr(hs, b.cwd, b.name, cmd);
    dlog("team.wake", null, { bot: b.id, via: "claude", resume: newest ?? null, reused: Boolean(reuse), ...ran });
    return { ...l, did: newest ? `started, resuming ${newest.slice(0, 8)} in ${hs}` : `started fresh in ${hs}`, pane: ran.pane };
  };
  const viaPeer = async (b: WsBot, what: "wake" | "sleep") => {
    const peer = (process.env.PURRBOT_PEERS ?? "").split(",").map((x) => x.trim().replace(/\/$/, "")).find((u) => u && new URL(u).hostname.split(".")[0].toLowerCase() === String(b.machine).toLowerCase());
    if (!peer) return `on ${b.machine}: no purrbot peer for that machine (PURRBOT_PEERS), ask its agent`;
    const r = await fetch(`${peer}/api/local/${what}`, { method: "POST", headers: { "content-type": "application/json", ...(process.env.PURRBOT_PEER_TOKEN ? { authorization: `Bearer ${process.env.PURRBOT_PEER_TOKEN}` } : {}) }, body: JSON.stringify({ name: b.name, cwd: b.cwd, session: b.session, token: b.token, tokenRef: b.tokenRef, stateDir: b.stateDir, discord: b.discord }), signal: AbortSignal.timeout(100000) }).catch((e) => e as Error);
    if (r instanceof Error) return `${b.machine}: ${r.message}`;
    const d = (await r.json().catch(() => ({}))) as { did?: string; error?: string };
    return `${b.machine} (its purrbot): ${d.did ?? d.error ?? `HTTP ${r.status}`}`;
  };
  const sleep = async (b: WsBot) => {
    const l = liveOf(b);
    if (!l.awake) return { ...l, did: "already asleep" };
    if (!l.local) return { ...l, did: await viaPeer(b, "sleep") };
    const hs = l.herdr ?? b.session ?? "";
    // other agents in the same herdr space (embedded-team + esp32 / kru32 / lora in one space): keep the space, or
    // closing it stops them too without a wake card (happened on white 2026-11-29)
    const space = String(l.pane).split(":")[0];
    const shared = herdrAgents(true).filter((a) => a.hsession === hs && a.pane.split(":")[0] === space && a.pane !== l.pane).length > 0;
    const hsTool = purr.fleetTool("herdr-sleep");
    if (!existsSync(hsTool)) {
      // no herdr-sleep here (agentbox): close the pane, the transcript stays; Wake resumes its newest conversation
      const c = Bun.spawnSync(["herdr", ...herdrArgs(hs), "pane", "close", String(l.pane)], { env: herdrEnv(), stdout: "pipe", stderr: "pipe", timeout: 8000 });
      dlog("team.sleep", null, { bot: b.id, pane: l.pane, via: "pane close", rc: c.exitCode });
      if (c.exitCode === 0 && hs) purr.saveSleptIn(label(b), hs);
      return { ...l, did: c.exitCode === 0 ? "asleep (pane closed, transcript kept)" : `could not close ${l.pane}: ${c.stderr.toString().trim().slice(0, 160)}` };
    }
    const r = Bun.spawnSync([hsTool, "sleep", `${l.pane}=${label(b)}`, "--no-bookmark", ...(shared ? ["--keep-space"] : []), ...(hs ? ["--session", hs] : [])], { stdout: "pipe", stderr: "pipe", timeout: 90000 });
    dlog("team.sleep", null, { bot: b.id, pane: l.pane, rc: r.exitCode });
    if (r.exitCode === 0 && hs) purr.saveSleptIn(label(b), hs);
    return { ...l, did: r.exitCode === 0 ? "asleep (transcript kept, wake card written)" : `herdr-sleep refused: ${(r.stderr.toString() || r.stdout.toString()).trim().split("\n").pop()?.slice(0, 160)}` };
  };
  // a long-run member woken or put to sleep from this page: the keeper (keep.ts) follows. A wake the keeper itself
  // asked for (?by=keeper) leaves its entry alone: the keeper counts its own tries.
  const byKeeper = q.by === "keeper";
  const kept = (b: WsBot, state: "waking" | "stopped", note: string) => {
    if (b.sleep !== "longrun" || byKeeper || (b.machine && b.machine.toLowerCase() !== purr.machine)) return;
    setKeep(memberKey(ws.id, b.id), { sleep: "longrun", cwd: b.cwd, hsession: b.session ?? undefined, member: { ws: ws.id, bot: b.id, name: b.name }, state, note, at: new Date().toISOString(), tries: [], wakingSince: state === "waking" ? Date.now() : undefined });
  };
  const wakeKept = async (b: WsBot) => {
    const r = await wake(b, { pane: q.pane ?? undefined });
    kept(b, "waking", `woken from the team page: ${r.did}`);
    return r;
  };
  const sleepKept = async (b: WsBot) => {
    const r = await sleep(b);
    kept(b, "stopped", "put to sleep from the team page: Wake or Start team brings it back");
    return r;
  };
    if (what === "wake-all") return await Promise.all(ws.bots.map(wakeKept));
    if (what === "sleep-all") return await Promise.all(ws.bots.map(sleepKept));
    // Start team (Nat 2026-12-07: "what if we start with team charter?"): as the team file says. Long-run members
    // wake in their herdr session and are kept awake, also after a restart; ad hoc and short ones stay asleep and
    // wake for each message. Nothing awake is put to sleep here.
    if (what === "start") {
      const words: Record<Sleep, string> = { adhoc: "ad hoc: wakes for each message", short: "short: wakes for each message, warm 5 min after", longrun: "long run" };
      return await Promise.all(
          ws.bots.map(async (b) => {
            if (b.sleep === "longrun") return { ...(await wakeKept(b)), sleep: b.sleep };
            const l = liveOf(b);
            const did = b.sleep ? (l.awake ? `${words[b.sleep]} (awake now, left as it is)` : words[b.sleep]) : "no sleep: in its team file, left as it is";
            return { ...l, did, sleep: b.sleep ?? null };
          }),
        );
    }
    // the awake members on this machine side by side in one herdr space (herdr-room: real panes move, nothing
    // restarts), and back to spaces of their own. One room per herdr session (panes cannot cross sessions).
    if ((what === "room-in" || what === "room-out") && !existsSync(purr.fleetTool("herdr-room"))) return [{ did: "herdr-room is not installed on this machine" }];
    if (what === "room-in" || what === "room-out") {
      const bySession = new Map<string, string[]>();
      for (const b of ws.bots) {
        const l = liveOf(b);
        if (l.local && l.awake && l.herdr) bySession.set(l.herdr, [...(bySession.get(l.herdr) ?? []), b.cwd]);
      }
      if (!bySession.size) return [{ did: "no awake member on this machine" }];
      const out = [];
      for (const [hs, cwds] of bySession) {
        const argv = [purr.fleetTool("herdr-room"), what === "room-in" ? "in" : "out", ws.id, ...(what === "room-in" ? cwds : []), "--session", hs];
        const r = Bun.spawnSync(argv, { stdout: "pipe", stderr: "pipe", timeout: 60000 });
        dlog("team.room", null, { ws: ws.id, what: what, session: hs, n: cwds.length, rc: r.exitCode });
        out.push({ session: hs, members: cwds.length, did: r.exitCode === 0 ? (what === "room-in" ? `room "${ws.id}" open in ${hs}` : `back to their own spaces in ${hs}`) : `herdr-room: ${(r.stderr.toString() || r.stdout.toString()).trim().split("\n").pop()?.slice(0, 160)}` });
      }
      return out;
    }
    const b = ws.bots.find((x) => x.id === botId);
    if (!b) return status(404, { error: "no such bot" });
    return act === "wake" ? await wakeKept(b) : await sleepKept(b);
}
