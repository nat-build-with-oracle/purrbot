// Audit log (Nat 2026-11-29: "we should have audit log all actions"): one JSON line per action, append only, in
// ~/.config/purrbot/audit.jsonl. An action is any /api request that is not a read (not GET/HEAD), plus the pairing
// link. Each line: when, who (the tailnet login that tailscale serve vouched for, a paired device, or this machine),
// from (client address), what (method + path), the body's fields with secrets masked and long text cut, status, ms.
// Nothing is ever rewritten or deleted here; GET /api/audit reads the newest lines back.
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync } from "fs";
import { emit } from "../core/bus";
import { dataDir } from "../core/datadir";
import { tailnetTrusted } from "./pair";

const auditFile = () => dataDir("audit.jsonl");
const SECRET = /token|secret|password|passwd|key|auth|cookie|bearer|pair/i;

function mask(v: unknown, depth = 0): unknown {
  if (depth > 3) return "…";
  if (typeof v === "string") return v.length > 160 ? `${v.slice(0, 160)}… (${v.length} chars)` : v;
  if (Array.isArray(v)) return v.slice(0, 20).map((x) => mask(x, depth + 1));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v as Record<string, unknown>).slice(0, 30).map(([k, x]) => [k, SECRET.test(k) ? "***" : mask(x, depth + 1)]));
  return v;
}

export function isAction(req: Request, url: URL) {
  if (url.searchParams.has("pair")) return true;
  if (!url.pathname.startsWith("/api/")) return false;
  if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") return false;
  return !["/api/debug/client", "/api/audit"].includes(url.pathname);
}

export function whoIs(req: Request, ip: string | undefined, person?: { login: string; role: string; how: string } | null) {
  // a person identity.ts named (a signed-in user, an API token): by their login and role
  if (person && (person.how === "session" || person.how === "token" || person.how === "tailnet"))
    return { who: `${person.how === "tailnet" ? "tailnet" : "user"}:${person.login} (${person.role})`, from: req.headers.get("x-forwarded-for") ?? ip ?? null };
  const login = tailnetTrusted(req) ?? (req.headers.get("tailscale-user-login") || null);
  const proxied = Boolean(req.headers.get("x-forwarded-for") || [...req.headers.keys()].some((k) => k.toLowerCase().startsWith("tailscale-")));
  const paired = /purrbot_pair=/.test(req.headers.get("cookie") ?? "") || /^Bearer\s+\S/i.test(req.headers.get("authorization") ?? "");
  return { who: login ? `tailnet:${login}` : proxied ? (paired ? "paired device" : "tailnet (unpaired)") : "this machine", from: req.headers.get("x-forwarded-for") ?? ip ?? null };
}

export async function bodyOf(req: Request): Promise<unknown> {
  try {
    const t = (await req.clone().text()).slice(0, 8000);
    if (!t) return null;
    try {
      return mask(JSON.parse(t));
    } catch {
      return mask(t);
    }
  } catch {
    return null;
  }
}

export function audit(line: Record<string, unknown>) {
  try {
    mkdirSync(dataDir(), { recursive: true });
    appendFileSync(auditFile(), JSON.stringify({ at: new Date().toISOString(), ...line }) + "\n", { mode: 0o600 });
    emit({ type: "audit.changed" });
  } catch {}
}

export function readAudit(limit = 200): unknown[] {
  if (!existsSync(auditFile())) return [];
  const size = statSync(auditFile()).size;
  const text = readFileSync(auditFile(), "utf8").slice(size > 4_000_000 ? -4_000_000 : 0);
  return text.trim().split("\n").slice(-Math.min(2000, limit)).reverse().map((l) => {
    try {
      return JSON.parse(l);
    } catch {
      return null;
    }
  }).filter(Boolean);
}
