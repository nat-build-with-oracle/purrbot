// People on the web: who this page is (/api/me), my password, API tokens and passkeys, and the admin's People calls.
// What a person may do is decided by the server (server/http/roles.ts); /api/me only tells the page what to show.
import { api, ok } from "./eden";

export type Me = Awaited<ReturnType<typeof getMe>>;
export type Person = Awaited<ReturnType<typeof listPeople>>[number];

export const getMe = () => ok(api.api.me.get());
export const signOut = () => ok(api.api.auth.logout.post()).then(() => location.replace("/"));
export const changePassword = (password: string, current?: string) => ok(api.api.me.password.post({ password, ...(current ? { current } : {}) }));
export const makeToken = (name: string) => ok(api.api.me.tokens.post({ name }));
export const revokeToken = (id: string) => ok(api.api.me.tokens({ id }).delete());
export const removePasskey = (id: string) => ok(api.api.me.passkeys({ id }).delete());

export const listPeople = () => ok(api.api.users.get());
export const invitePerson = (b: { login: string; name?: string; role?: "user" | "admin" }) => ok(api.api.users.invite.post(b));
export const updatePerson = (id: string, b: { role?: "user" | "admin"; status?: "pending" | "approved" | "blocked" }) => ok(api.api.users({ id }).put(b));
export const removePerson = (id: string) => ok(api.api.users({ id }).delete());
export const userSettings = () => ok(api.api.users.settings.get());
export const setUserPermission = (userPermission: "default" | "acceptEdits" | null) => ok(api.api.users.settings.put({ userPermission }));
export type Signin = Awaited<ReturnType<typeof signinSettings>>;
export type SigninPluginRow = Signin["plugins"][number];
export type SigninMode = Signin["mode"];
export const signinSettings = () => ok(api.api.users.signin.get());
export const setSignin = (b: { mode?: SigninMode; admins?: string[] }) => ok(api.api.users.signin.put(b));
export const botMemory = (ws: string, bot: string) => ok(api.api["bot-memory"].get({ query: { ws, bot } }));
export const clearBotMemory = (ws: string, bot: string) => ok(api.api["bot-memory"].delete(undefined, { query: { ws, bot } }));

// ── passkeys: WebAuthn by hand (the server sends base64url strings; the browser wants bytes) ──
const b2u = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const u2b = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
export const passkeysWork = () => typeof window !== "undefined" && "PublicKeyCredential" in window && window.isSecureContext;

export async function addPasskey(name: string) {
  type Opts = { challenge: string; user: { id: string; name: string; displayName: string }; excludeCredentials?: { id: string; type: string }[] } & Record<string, unknown>;
  const o = (await ok(api.api.me.passkeys.options.post())) as unknown as Opts;
  const cred = (await navigator.credentials.create({
    publicKey: {
      ...(o as unknown as PublicKeyCredentialCreationOptions),
      challenge: u2b(o.challenge),
      user: { ...o.user, id: u2b(o.user.id) },
      excludeCredentials: (o.excludeCredentials ?? []).map((x) => ({ ...x, id: u2b(x.id) })) as PublicKeyCredentialDescriptor[],
    },
  })) as PublicKeyCredential | null;
  if (!cred) throw new Error("no passkey was made");
  const r = cred.response as AuthenticatorAttestationResponse;
  const credential = {
    id: cred.id,
    rawId: b2u(cred.rawId),
    type: cred.type,
    clientExtensionResults: cred.getClientExtensionResults(),
    authenticatorAttachment: cred.authenticatorAttachment ?? undefined,
    response: { clientDataJSON: b2u(r.clientDataJSON), attestationObject: b2u(r.attestationObject), transports: r.getTransports?.() ?? [] },
  };
  return ok(api.api.me.passkeys.verify.post({ name, credential }));
}
