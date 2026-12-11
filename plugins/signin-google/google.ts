// Google's side of "Sign in with Google" (OpenID Connect, authorization code flow with PKCE), with no package: two
// addresses and a few checks. purrbot makes the state, nonce and PKCE verifier and checks the state; this file builds
// Google's address and turns the code Google sends back into a checked identity.
//
// The id_token comes straight from Google's token endpoint over TLS, in answer to our own request with our client
// secret, so its signature is not checked again (OpenID Connect Core 3.1.3.7, step 6, allows TLS server validation
// instead). Its claims are: issuer, audience, expiry, nonce, and a verified e-mail.
export const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
export const TOKEN_URL = "https://oauth2.googleapis.com/token";
const ISSUERS = new Set(["https://accounts.google.com", "accounts.google.com"]);

export type Start = { state: string; nonce: string; challenge: string; redirectUri: string };
export type Finish = { code: string; verifier: string; nonce: string; redirectUri: string };
export type GoogleIdentity = { provider: "google"; subject: string; email: string; emailVerified: true; name?: string };

const str = (v: unknown, what: string, max = 4000) => {
  if (typeof v !== "string" || !v || v.length > max) throw new Error(`purrbot sent no ${what}`);
  return v;
};

export function authUrl(clientId: string, p: Record<string, unknown>): string {
  const q = new URLSearchParams({
    client_id: clientId,
    redirect_uri: str(p.redirectUri, "way back", 500),
    response_type: "code",
    scope: "openid email profile",
    state: str(p.state, "state", 200),
    nonce: str(p.nonce, "nonce", 200),
    code_challenge: str(p.challenge, "PKCE challenge", 200),
    code_challenge_method: "S256",
    prompt: "select_account",
  });
  return `${AUTH_URL}?${q}`;
}

const b64json = (part: string) => {
  try {
    return JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as Record<string, unknown>;
  } catch {
    throw new Error("Google's id_token is not readable");
  }
};

// the id_token's claims, checked; throws in words a person can read
export function checkIdToken(jwt: string, o: { clientId: string; nonce: string; now?: number }): GoogleIdentity {
  const parts = jwt.split(".");
  if (parts.length !== 3) throw new Error("Google's id_token is not a JWT");
  const c = b64json(parts[1]);
  const now = (o.now ?? Date.now()) / 1000;
  if (!ISSUERS.has(String(c.iss))) throw new Error(`the id_token is not from Google (iss ${String(c.iss)})`);
  const aud = Array.isArray(c.aud) ? c.aud : [c.aud];
  if (!aud.includes(o.clientId)) throw new Error("the id_token was made for another client");
  if (aud.length > 1 && c.azp !== o.clientId) throw new Error("the id_token was made for another client (azp)");
  if (typeof c.exp !== "number" || c.exp + 60 < now) throw new Error("the id_token has expired");
  if (typeof c.iat === "number" && c.iat - 600 > now) throw new Error("the id_token is from the future: check this computer's clock");
  if (c.nonce !== o.nonce) throw new Error("the id_token's nonce is not this sign-in's");
  if (typeof c.sub !== "string" || !c.sub) throw new Error("the id_token names no account");
  if (typeof c.email !== "string" || !c.email.includes("@")) throw new Error("Google gave no e-mail for this account");
  if (c.email_verified !== true && c.email_verified !== "true") throw new Error(`${c.email} is not verified at Google`);
  return { provider: "google", subject: c.sub, email: c.email.toLowerCase(), emailVerified: true, name: typeof c.name === "string" ? c.name : undefined };
}

// the code -> tokens at Google (with the client secret and the PKCE verifier) -> the checked identity
export async function finish(o: { clientId: string; clientSecret: string }, p: Record<string, unknown>, fetcher: typeof fetch = fetch): Promise<GoogleIdentity> {
  const nonce = str(p.nonce, "nonce", 200);
  const r = await fetcher(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams({
      code: str(p.code, "code"),
      client_id: o.clientId,
      client_secret: o.clientSecret,
      redirect_uri: str(p.redirectUri, "way back", 500),
      grant_type: "authorization_code",
      code_verifier: str(p.verifier, "PKCE verifier", 200),
    }),
    signal: AbortSignal.timeout(15_000),
  });
  const body = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  if (!r.ok) throw new Error(`Google said ${r.status}: ${String(body.error_description ?? body.error ?? "no reason")}`);
  if (typeof body.id_token !== "string") throw new Error("Google sent no id_token");
  return checkIdToken(body.id_token, { clientId: o.clientId, nonce });
}
