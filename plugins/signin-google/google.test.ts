// Google sign-in's two halves without Google: the address it sends people to, and the checks on what comes back.
import { describe, expect, test } from "bun:test";
import { AUTH_URL, authUrl, checkIdToken, finish, TOKEN_URL } from "./google";

const CLIENT = "1234-abc.apps.googleusercontent.com";
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
const NOW = 1_800_000_000_000;
const claims = (over: Record<string, unknown> = {}) => ({
  iss: "https://accounts.google.com",
  aud: CLIENT,
  sub: "1098765",
  email: "Mai@Example.com",
  email_verified: true,
  name: "Mai",
  nonce: "n-1",
  iat: NOW / 1000 - 5,
  exp: NOW / 1000 + 3600,
  ...over,
});
const jwt = (c: Record<string, unknown>) => `${b64({ alg: "RS256" })}.${b64(c)}.sig`;
const check = (c: Record<string, unknown>) => checkIdToken(jwt(c), { clientId: CLIENT, nonce: "n-1", now: NOW });

describe("Google sign-in", () => {
  test("the address: code flow, PKCE S256, the state and nonce purrbot made", () => {
    const u = new URL(authUrl(CLIENT, { state: "s-1", nonce: "n-1", challenge: "c-1", redirectUri: "https://purr.example/api/auth/signin/signin-google/callback" }));
    expect(`${u.origin}${u.pathname}`).toBe(AUTH_URL);
    expect(Object.fromEntries(u.searchParams)).toEqual({
      client_id: CLIENT,
      redirect_uri: "https://purr.example/api/auth/signin/signin-google/callback",
      response_type: "code",
      scope: "openid email profile",
      state: "s-1",
      nonce: "n-1",
      code_challenge: "c-1",
      code_challenge_method: "S256",
      prompt: "select_account",
    });
    expect(() => authUrl(CLIENT, { state: "s", nonce: "n" })).toThrow(/no PKCE challenge|no way back/);
  });

  test("a good id_token: the account id and the e-mail, lower case", () => {
    expect(check(claims())).toEqual({ provider: "google", subject: "1098765", email: "mai@example.com", emailVerified: true, name: "Mai" });
    expect(check(claims({ iss: "accounts.google.com", email_verified: "true" })).subject).toBe("1098765");
  });

  test("every claim is checked", () => {
    expect(() => check(claims({ iss: "https://evil.example" }))).toThrow(/not from Google/);
    expect(() => check(claims({ aud: "someone-else" }))).toThrow(/another client/);
    expect(() => check(claims({ aud: [CLIENT, "other"], azp: "other" }))).toThrow(/azp/);
    expect(() => check(claims({ exp: NOW / 1000 - 120 }))).toThrow(/expired/);
    expect(() => check(claims({ iat: NOW / 1000 + 3600 }))).toThrow(/future/);
    expect(() => check(claims({ nonce: "n-2" }))).toThrow(/nonce/);
    expect(() => check(claims({ sub: "" }))).toThrow(/no account/);
    expect(() => check(claims({ email: undefined }))).toThrow(/no e-mail/);
    expect(() => check(claims({ email_verified: false }))).toThrow(/not verified/);
    expect(() => checkIdToken("not-a-jwt", { clientId: CLIENT, nonce: "n-1" })).toThrow(/not a JWT/);
  });

  test("finish: the code, the secret and the PKCE verifier go to Google's token address; its id_token is checked", async () => {
    let sent: { url: string; body: URLSearchParams } | null = null;
    const fake = (async (url: string, init: RequestInit) => {
      sent = { url, body: new URLSearchParams(String(init.body)) };
      return new Response(JSON.stringify({ id_token: jwt(claims({ iat: Date.now() / 1000, exp: Date.now() / 1000 + 3600 })) }), { status: 200 });
    }) as unknown as typeof fetch;
    const id = await finish({ clientId: CLIENT, clientSecret: "shh" }, { code: "c0de", verifier: "v-1", nonce: "n-1", redirectUri: "https://purr.example/cb" }, fake);
    expect(id.email).toBe("mai@example.com");
    expect(sent!.url).toBe(TOKEN_URL);
    expect(Object.fromEntries(sent!.body)).toEqual({ code: "c0de", client_id: CLIENT, client_secret: "shh", redirect_uri: "https://purr.example/cb", grant_type: "authorization_code", code_verifier: "v-1" });
  });

  test("finish: Google's refusal in its own words", async () => {
    const no = (async () => new Response(JSON.stringify({ error: "invalid_grant", error_description: "Bad Request" }), { status: 400 })) as unknown as typeof fetch;
    await expect(finish({ clientId: CLIENT, clientSecret: "shh" }, { code: "x", verifier: "v", nonce: "n", redirectUri: "https://p/cb" }, no)).rejects.toThrow("Google said 400: Bad Request");
  });
});
