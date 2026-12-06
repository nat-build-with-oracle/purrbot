#!/usr/bin/env python3
# seed-demo.py: demo data for a TEST purrbot, for screenshots and design checks (docs/hosted-sites.md, "Design match").
# Makes a demo team charter, five bot folders, demo sessions, rooms and tasks, mirroring the Paper designs.
# Everything is invented; nothing comes from a real account. Re-runnable: it overwrites its own files.
#
#   HOME=/tmp/purr-test-home PURRBOT_PORT=4799 bun server.ts          # the test purrbot, in its own pane
#   PURR_TEST_HOME=/tmp/purr-test-home python3 -I scripts/seed-demo.py
#
# PURR_TEST_HOME must be the HOME of that test server, never your own: rooms and tasks are written straight into it.
import json, os, subprocess, time, uuid, urllib.request
from datetime import datetime, timedelta, timezone

HOME = os.environ.get("PURR_TEST_HOME", "")
assert HOME and os.path.realpath(HOME) != os.path.realpath(os.path.expanduser("~")), "set PURR_TEST_HOME to the test server's HOME (not yours)"
DEMO = os.environ.get("PURR_DEMO_DIR", "/tmp/purr-demo")
API = os.environ.get("PURR_API", "http://127.0.0.1:4799")
assert not API.rstrip("/").endswith(":4747"), "4747 is the real purrbot: point PURR_API at the test server"
NOW = time.time()

BOTS = [  # name, role, machine
    ("demo-shop", "Weekly reports and stock counts", "m5"),
    ("demo-ledger", "Books, totals and rounding", "m5"),
    ("demo-desk", "Front desk, answers the shop chat", "white"),
    ("demo-quiet", "Docs and notes", "m5"),
    ("demo-rain", "Fact checker · rain and water levels", "m5"),
]


def sh(*a, cwd=None):
    subprocess.run(a, cwd=cwd, check=True, capture_output=True)


def write(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w") as f:
        f.write(text)


# 1. bot folders, each with its identity line
for name, role, _ in BOTS:
    write(f"{DEMO}/bots/{name}/CLAUDE.md", f"# {name} · {role}\n\n{name} is a demo bot for purrbot's screenshots. {role}.\n")

# 2. the team charter repo
ch = f"{DEMO}/demo-team-charter"
members = "\n".join(f"  - name: {n}\n    role: {r}" for n, r, _ in BOTS)
write(f"{ch}/teams/demo.yaml", f"name: Demo team\npurpose: A small demo shop run by five bots\nlead: demo-shop\nsession: demo-team\nmembers:\n{members}\n")
for n, _, m in BOTS:
    write(f"{ch}/oracles/{n}/config.yaml", f"body: {DEMO}/bots/{n}\nmachine: {m}\nsession: demo-team\n")
if not os.path.isdir(f"{ch}/.git"):
    sh("git", "init", "-q", "-b", "main", cwd=ch)
    sh("git", "remote", "add", "origin", "https://github.com/demo-org/demo-team-charter.git", cwd=ch)
sh("git", "add", "-A", cwd=ch)
subprocess.run(["git", "-c", "user.name=Demo", "-c", "user.email=demo@example.invalid", "commit", "-q", "-m", "Demo team charter"], cwd=ch, capture_output=True)

# 3. sessions (Claude Code transcripts) in the test home
def iso(t):
    return datetime.fromtimestamp(t, timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"


def session(cwd, title, turns, ago):
    sid = str(uuid.uuid5(uuid.NAMESPACE_URL, "purr-demo:" + title))  # stable: a re-run overwrites, never duplicates
    enc = "".join(c if c.isalnum() else "-" for c in cwd)
    path = f"{HOME}/.claude/projects/{enc}/{sid}.jsonl"
    t = NOW - ago - 60 * len(turns)
    lines, parent = [], None
    base = {"isSidechain": False, "userType": "external", "cwd": cwd, "sessionId": sid, "version": "2.1.198", "gitBranch": "main"}
    for role, content in turns:
        t += 30
        u = str(uuid.uuid4())
        if role == "user":
            msg = {"role": "user", "content": content}
        else:
            blocks = content if isinstance(content, list) else [{"type": "text", "text": content}]
            msg = {"id": "msg_" + u[:12], "type": "message", "role": "assistant", "model": "claude-opus-5-5", "content": blocks, "stop_reason": "end_turn", "usage": {"input_tokens": 12, "output_tokens": 30}}
        lines.append({**base, "type": role, "message": msg, "uuid": u, "parentUuid": parent, "timestamp": iso(t)})
        parent = u
    lines.append({"type": "custom-title", "customTitle": title, "sessionId": sid})
    # the workspace tag purrbot gives a bot's sessions (sessionTag): the team's History lists only tagged ones
    lines.append({"type": "tag", "tag": f"purrbot:demo-team:demo-team-{cwd.rsplit('/', 1)[-1]}", "sessionId": sid})
    write(path, "\n".join(json.dumps(x, separators=(",", ":")) for x in lines) + "\n")
    os.utime(path, (NOW - ago, NOW - ago))
    return sid


def tool(name, cmd, out):
    tid = "toolu_" + uuid.uuid4().hex[:12]
    return [("assistant", [{"type": "tool_use", "id": tid, "name": name, "input": {"command": cmd}}]),
            ("user", [{"type": "tool_result", "tool_use_id": tid, "content": out}])]


B = {n: f"{DEMO}/bots/{n}" for n, _, _ in BOTS}
sessions = [
    (B["demo-shop"], "Live ok check", [("user", "Reply with just: live ok"), *tool("Bash", 'herdr agent prompt <asker> "live ok"', "sent"), ("assistant", 'Sent "live ok" back to the asker.'), ("user", "What did you say last turn?"), ("assistant", 'Sent "live ok" to the asker.')], 60),
    (B["demo-quiet"], "Reply with just: ok", [("user", "Reply with just: ok"), ("assistant", "ok")], 600),
    (B["demo-shop"], "Tests green", [("user", "Run the tests and tell me if they pass."), *tool("Bash", "bun test", "14 pass, 0 fail"), ("assistant", "All 14 tests pass.")], 3600),
    (B["demo-quiet"], "Docs update", [("user", "Update the notes for this week."), ("assistant", "Notes are up to date: three new pages, one fixed link.")], 7200),
    (B["demo-shop"], "Weekly report", [("user", "Write the weekly report: orders, best seller, totals."), ("assistant", "412 orders this week, 6% more than last week. The blue mug sold best again.")], 4 * 3600),
    (B["demo-desk"], "Stay until !sleep", [("user", "Stay in your pane until I say !sleep."), ("assistant", "Staying. Say !sleep when you are done.")], 26 * 3600),
    (B["demo-ledger"], "Fix rounding", [("user", "The totals are off by a cent. Find out why."), ("assistant", "Two refunds were rounded before they were added. Rounding once at the end fixes it.")], 50 * 3600),
]
sids = {title: session(cwd, title, turns, ago) for cwd, title, turns, ago in sessions}


# 4. the workspace, imported from the charter through the API
def api(path, body=None):
    req = urllib.request.Request(API + path, data=json.dumps(body).encode() if body is not None else None, headers={"content-type": "application/json"}, method="POST" if body is not None else "GET")
    with urllib.request.urlopen(req, timeout=10) as r:
        return json.load(r)


ws = api("/api/workspaces/import", {"type": "charter", "path": ch, "team": "demo", "name": "Demo team", "save": True})
ids = {b["name"]: b["id"] for b in ws["bots"]}
print("workspace", ws["id"], ids)

# 5. rooms, written straight to the room files (posting through the API would start real bot turns)
DATA = f"{HOME}/.config/purrbot"
day = 86400
monday = NOW - 7 * day


def msg(at, who, text):
    return {"id": uuid.uuid4().hex[:8], "at": int(at * 1000), "from": "you" if who == "You" else ids[who], "name": who, "text": text}


rooms = [
    ("weekly", "Weekly numbers", ["demo-shop", "demo-ledger"], [
        msg(monday, "You", "@demo-ledger are last week's books closed?"),
        msg(monday + 60, "demo-ledger", "Yes. Closed on Friday, and every line matches."),
        msg(NOW - 120, "You", "How did this week go? Totals, please."),
        msg(NOW - 60, "demo-shop", "412 orders this week, 6% more than last week. The blue mug sold best again. @demo-ledger, can you check the totals before I send the report?"),
    ], "demo-ledger", 3),
    ("desk", "demo-desk", ["demo-desk"], [msg(NOW - 3 * 3600, "You", "Anything waiting?"), msg(NOW - 3 * 3600 + 40, "demo-desk", "The desk is quiet today.")], None, 2),
    ("docs", "Docs crew", ["demo-quiet", "demo-rain"], [msg(NOW - 5 * 3600, "You", "Are the notes current?"), msg(NOW - 5 * 3600 + 50, "demo-quiet", "Notes are up to date.")], None, 4),
    ("launch", "Launch check", ["demo-shop", "demo-ledger", "demo-desk"], [], None, 5),
]
for rid, name, mem, msgs, busy, age_days in rooms:
    room = {"id": f"demo-{rid}", "name": name, "workspace": ws["id"], "members": [ids[m] for m in mem], "messages": msgs, "sessions": {}, "seen": {}, "busy": ids[busy] if busy else None, "createdAt": int((NOW - age_days * day) * 1000)}
    write(f"{DATA}/rooms/demo-{rid}.json", json.dumps(room, indent=2))

# 6. tasks
def task(n, title, bot, by, status, ago, result=None):
    t = {"id": f"demo{n:02d}", "title": title, "detail": "", "workspace": ws["id"], "bot": ids[bot], "by": by, "status": status, "createdAt": int((NOW - ago) * 1000)}
    if status != "todo":
        t["startedAt"] = int((NOW - min(ago, 120 if status == "doing" else ago)) * 1000)
    if status in ("done", "failed"):
        t["finishedAt"] = int((NOW - ago + 50) * 1000)
    if result:
        t["result"] = result
    return t


tasks = [
    task(1, "Update the price list", "demo-shop", "you", "todo", 3600),
    task(2, "Write the March summary", "demo-quiet", "demo-shop", "todo", 3 * 3600),
    task(3, "Count stock for week 48", "demo-shop", "you", "doing", 120),
    task(4, "Check last week's totals", "demo-ledger", "demo-shop", "done", 20 * 60, "All 412 orders add up. Two refunds were counted twice; fixed in the sheet."),
    task(5, "Rename the photo folders", "demo-desk", "you", "done", day),
    task(6, "List what runs low", "demo-shop", "demo-ledger", "done", 2 * day, "Mugs, paper bags and the blue glaze."),
    task(7, "Fetch rain data for May", "demo-rain", "you", "failed", 2 * 3600, "The data site did not answer in 60 s."),
]
write(f"{DATA}/tasks.json", json.dumps(tasks, indent=2))

# 7. proof rows (what each turn ran), in the shape proof.ts logs them: names only, never a value
def proof(ago, engine, bot, title, model, dest, creds):
    sid = sids[title]
    argv = (f"claude -p --output-format stream-json --verbose --resume {sid}" if engine == "cli"
            else f"claude --input-format stream-json --output-format stream-json --verbose --permission-prompt-tool=stdio --resume {sid}")
    names = {"pool": "Claude Agent SDK · query() (warm pool)", "oneshot": "Claude Agent SDK · query() (one-shot)", "cli": "claude -p"}
    return {"at": int((NOW - ago) * 1000), "engine": engine, "engineName": names[engine], "process": argv, "viaP": engine == "cli",
            "sdkStdio": engine != "cli", "dest": dest, "creds": creds, "model": model, "claudeCode": "2.1.337", "session": sid, "cwd": B[bot]}


CLAUDE_API = "api.anthropic.com (Claude, default)"
proofs = [
    proof(3600, "cli", "demo-desk", "Stay until !sleep", "claude-haiku-5-5", CLAUDE_API, []),
    proof(26 * 60, "oneshot", "demo-quiet", "Docs update", "claude-sonnet-5-5", CLAUDE_API, ["CLAUDE_CODE_OAUTH_TOKEN"]),
    proof(9 * 60, "pool", "demo-ledger", "Fix rounding", "demo-model", "api.example.com", ["ANTHROPIC_AUTH_TOKEN"]),
    proof(120, "cli", "demo-shop", "Weekly report", "claude-opus-5-5", CLAUDE_API, []),
]
write(f"{DATA}/proof-log.jsonl", "".join(json.dumps(x) + "\n" for x in proofs))
print("sessions", len(sids), "rooms", len(rooms), "tasks", len(tasks), "proofs", len(proofs))
print("live-ok session", sids["Live ok check"])
