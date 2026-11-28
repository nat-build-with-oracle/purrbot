// Client for the purrbot server (server.ts). Same API as v0.1.

export type SessionInfo = {
  sessionId: string;
  summary: string;
  lastModified: number;
  customTitle?: string;
  firstPrompt?: string;
  gitBranch?: string;
  cwd?: string;
  createdAt?: number;
};

export type Block =
  | { type: "text"; text?: string }
  | { type: "thinking"; text?: string }
  | { type: "tool_use"; id?: string; name?: string; input?: unknown }
  | { type: "tool_result"; toolUseId?: string; isError?: boolean; text?: string; images?: { src: string | null }[] }
  | { type: "image"; src: string | null; note?: string }
  | { type: string };

export type HistoryMessage = { role: "user" | "assistant" | "system"; uuid: string; model?: string; blocks: Block[] };

export type TurnEvent =
  | { type: "init"; sessionId: string; model: string; cwd: string; claudeCode?: string }
  | { type: "delta"; text: string }
  | { type: "assistant" | "user"; blocks: Block[] }
  | { type: "result"; subtype: string; sessionId: string; ms: number; turns: number; denied?: string[] }
  | { type: "error"; message: string };

async function asJson<T>(r: Response): Promise<T> {
  const body = await r.json();
  if (!r.ok) throw new Error(body?.error ?? `HTTP ${r.status}`);
  return body as T;
}

export const listSessions = (limit = 200) => fetch(`/api/sessions?limit=${limit}`).then((r) => asJson<SessionInfo[]>(r));

export const loadSession = (id: string) => fetch(`/api/sessions/${id}`).then((r) => asJson<HistoryMessage[]>(r));

export async function runTurn(
  body: { prompt: string; cwd: string; sessionId?: string | null; auth?: string; model?: string; args?: string; debug?: boolean; attachments?: { path: string; mediaType: string }[] },
  onEvent: (e: TurnEvent) => void,
  signal: AbortSignal,
) {
  const r = await fetch("/api/turn", {
    method: "POST",
    signal,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!r.ok || !r.body) {
    const err = await r.json().catch(() => ({}));
    throw new Error(err?.error ?? `HTTP ${r.status}`);
  }
  const reader = r.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i: number;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      if (line) onEvent(JSON.parse(line) as TurnEvent);
    }
  }
}

export type Prefs = {
  pinnedSessions: string[];
  pinnedFolders: string[];
  auth: Record<string, string>;
  model: Record<string, string>;
  args: Record<string, string>;
};

export type ModelOption = { value: string; displayName: string; description: string };
export const getModels = (cwd: string, auth: string) =>
  fetch(`/api/models?cwd=${encodeURIComponent(cwd)}&auth=${encodeURIComponent(auth)}`).then((r) => asJson<ModelOption[]>(r));
export const getPrefs = () => fetch("/api/prefs").then((r) => asJson<Prefs>(r));
export const putPrefs = (p: Prefs) =>
  fetch("/api/prefs", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(p) }).then((r) =>
    asJson<Prefs>(r),
  );

export type AuthOptions = {
  tokens: string[];
  folder: { status: "none" | "allowed" | "blocked" | "error"; token: string | null; hasClaudeAuth: boolean; message?: string };
  server: { gateway: string | null };
};
export const getAuth = (cwd: string) => fetch(`/api/auth?cwd=${encodeURIComponent(cwd)}`).then((r) => asJson<AuthOptions>(r));

export type HerdrAgent = { sessionId: string; pane: string; status: string; title: string; name?: string };
export const getHerdr = () => fetch("/api/herdr").then((r) => asJson<HerdrAgent[]>(r));

export type Writer = { by: "chat" | "terminal" | "herdr"; pane?: string } | null;
export const getWriter = (id: string) => fetch(`/api/sessions/${id}/writer`).then((r) => asJson<{ writer: Writer }>(r)).then((x) => x.writer);
export const sendToLive = (id: string, text: string) =>
  fetch(`/api/sessions/${id}/send`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text }) }).then(
    (r) => asJson<{ sent: boolean; to: string }>(r),
  );

export type Attachment = { path: string; mediaType: string; name: string; size: number };
export const upload = (file: File) =>
  fetch(`/api/upload?name=${encodeURIComponent(file.name || "pasted.png")}&type=${encodeURIComponent(file.type || "application/octet-stream")}`, {
    method: "POST",
    body: file,
  }).then((r) => asJson<Attachment>(r));

export type TeamMember = {
  name: string;
  role?: string;
  lead: boolean;
  body: string | null;
  machine: string | null;
  local: boolean;
  exists: boolean;
  token: string | null;
};
export type Team = { name: string; file: string; purpose?: string; repo?: string; lead?: string; members: TeamMember[] };
export const getTeams = () => fetch("/api/teams").then((r) => asJson<{ charter: string; host: string; teams: Team[]; error?: string }>(r));
