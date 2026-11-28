// purrbot page: list sessions, load one, start a new one, send turns.
const $ = (id) => document.getElementById(id);
const state = { sessionId: null, cwd: "", busy: null };

const ago = (ms) => {
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 3600) return `${Math.round(s / 60)} นาทีที่แล้ว`;
  if (s < 86400) return `${Math.round(s / 3600)} ชม.ที่แล้ว`;
  return `${Math.round(s / 86400)} วันที่แล้ว`;
};
const shortDir = (d = "") => d.replace(/^\/Users\/[^/]+/, "~");

function bar() {
  $("bar").innerHTML = state.sessionId
    ? `session <b>${state.sessionId.slice(0, 8)}</b> · folder: <b>${shortDir(state.cwd)}</b>`
    : `new session · folder: <b>${shortDir(state.cwd) || "~"}</b>`;
}

async function loadList() {
  const dir = $("dir").value.trim();
  const r = await fetch(`/api/sessions?limit=80${dir ? `&dir=${encodeURIComponent(dir)}` : ""}`);
  const list = await r.json();
  $("list").innerHTML = "";
  if (!Array.isArray(list)) { $("list").textContent = list.error ?? "error"; return; }
  for (const s of list) {
    const li = document.createElement("li");
    li.dataset.id = s.sessionId;
    if (s.sessionId === state.sessionId) li.className = "on";
    li.innerHTML = `<div class="t"></div><div class="m"></div>`;
    li.querySelector(".t").textContent = s.customTitle || s.summary || s.firstPrompt || s.sessionId;
    li.querySelector(".m").textContent = `${ago(s.lastModified)} · ${shortDir(s.cwd)}${s.gitBranch ? ` · ${s.gitBranch}` : ""}`;
    li.onclick = () => openSession(s);
    $("list").append(li);
  }
}

function addMsg(role, blocks = []) {
  const div = document.createElement("div");
  div.className = `msg ${role}`;
  for (const b of blocks) addBlock(div, b);
  $("chat").append(div);
  $("chat").scrollTop = $("chat").scrollHeight;
  return div;
}

function addBlock(div, b) {
  if (b.type === "text" && b.text) div.append(document.createTextNode(b.text));
  else if (b.type === "thinking" && b.text) {
    const t = document.createElement("div"); t.className = "thinking"; t.textContent = b.text; div.append(t);
  } else if (b.type === "tool_use") {
    const t = document.createElement("div"); t.className = "tool";
    t.textContent = `→ ${b.name} ${JSON.stringify(b.input)}`; div.append(t);
  } else if (b.type === "tool_result") {
    const t = document.createElement("div"); t.className = "tool"; t.textContent = `← ${b.text ?? ""}`; div.append(t);
  }
}

async function openSession(s) {
  state.sessionId = s.sessionId;
  state.cwd = s.cwd ?? "";
  bar();
  for (const li of $("list").children) li.classList.toggle("on", li.dataset.id === s.sessionId);
  $("chat").innerHTML = "";
  const r = await fetch(`/api/sessions/${s.sessionId}`);
  const msgs = await r.json();
  for (const m of msgs) {
    const toolOnly = m.blocks.every((b) => b.type === "tool_result");
    if (toolOnly && $("chat").lastElementChild) for (const b of m.blocks) addBlock($("chat").lastElementChild, b);
    else if (m.blocks.length) addMsg(m.role, m.blocks);
  }
}

function newSession() {
  state.sessionId = null;
  state.cwd = $("dir").value.trim();
  for (const li of $("list").children) li.classList.remove("on");
  $("chat").innerHTML = "";
  bar();
  $("p").focus();
}

async function send(e) {
  e?.preventDefault();
  const prompt = $("p").value.trim();
  if (!prompt || state.busy) return;
  $("p").value = "";
  addMsg("user", [{ type: "text", text: prompt }]);
  let live = addMsg("assistant");
  let streamed = "";
  const ctrl = new AbortController();
  state.busy = ctrl;
  $("send").disabled = true; $("stop").disabled = false;
  try {
    const r = await fetch("/api/turn", {
      method: "POST", signal: ctrl.signal, headers: { "content-type": "application/json" },
      body: JSON.stringify({ prompt, cwd: state.cwd, sessionId: state.sessionId }),
    });
    if (!r.ok) { live.textContent = (await r.json()).error; return; }
    const reader = r.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        if (!line) continue;
        const ev = JSON.parse(line);
        if (ev.type === "init") { state.sessionId = ev.sessionId; state.cwd = ev.cwd; bar(); }
        else if (ev.type === "delta") { streamed += ev.text; live.textContent = streamed; $("chat").scrollTop = 1e9; }
        else if (ev.type === "assistant") {
          // the full message replaces the streamed preview of the same text
          live.textContent = ""; streamed = "";
          for (const b of ev.blocks) addBlock(live, b);
          live = addMsg("assistant");
        } else if (ev.type === "user") { for (const b of ev.blocks) addBlock(live.previousElementSibling ?? live, b); }
        else if (ev.type === "result") {
          const meta = document.createElement("div"); meta.className = "meta";
          meta.textContent = `${ev.subtype} · ${(ev.ms / 1000).toFixed(1)} s · ${ev.turns} turns` +
            (ev.denied?.length ? ` · ถูกปฏิเสธ: ${ev.denied.join(", ")}` : "");
          $("chat").append(meta);
        } else if (ev.type === "error") { live.textContent = `error: ${ev.message}`; }
      }
    }
  } catch (err) {
    if (err.name !== "AbortError") live.textContent = `error: ${err.message}`;
  } finally {
    if (!live.textContent && !live.children.length) live.remove();
    state.busy = null;
    $("send").disabled = false; $("stop").disabled = true;
    loadList();
  }
}

$("f").onsubmit = send;
$("p").onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) send(e); };
$("stop").onclick = () => state.busy?.abort();
$("new").onclick = newSession;
$("reload").onclick = loadList;
$("dir").onkeydown = (e) => { if (e.key === "Enter") loadList(); };
bar();
loadList();
