// Google sign-in (Nat 2026-12-12: "bundle google login too"): a sign-in plugin (plugin.json "provides": ["signin"]).
// purrbot calls two methods; nobody is signed in yet, so "who" is null in both:
//   signin/start   { state, nonce, challenge, redirectUri } -> { redirect }: Google's address for this sign-in
//   signin/finish  { code, verifier, nonce, redirectUri }   -> { subject, email, emailVerified, name }
// This plugin never decides who may do what: purrbot does (server/routes/signin.ts, users.ts identityUser).
import { definePlugin } from "../sdk";
import { authUrl, finish } from "./google";

const ready = (clientId: string | undefined, secret: string | undefined) => Boolean(clientId && secret);

definePlugin({
  start(ctx) {
    const clientId = ctx.settings.clientId;
    if (!ready(clientId, ctx.secret("clientSecret")))
      return ctx.status({ state: "error", error: "needs the Client ID and the pass entry of its Client secret (Settings → Plugins → Google sign-in)" });
    ctx.status({
      state: "on",
      summary: "The sign-in page shows Sign in with Google",
      facts: [
        { label: "Client", value: clientId!.length > 24 ? `${clientId!.slice(0, 20)}…` : clientId! },
        { label: "Who is admin", value: "the e-mails on Settings → People → Sign-in; anyone else waits for approval" },
      ],
    });
  },
  calls: {
    "signin/start": (p, _who, ctx) => {
      const clientId = ctx.settings.clientId;
      if (!ready(clientId, ctx.secret("clientSecret"))) throw new Error("Google sign-in is not set up: Settings → Plugins → Google sign-in");
      return { redirect: authUrl(clientId!, p) };
    },
    "signin/finish": (p, _who, ctx) => {
      const clientId = ctx.settings.clientId, clientSecret = ctx.secret("clientSecret");
      if (!clientId || !clientSecret) throw new Error("Google sign-in is not set up: Settings → Plugins → Google sign-in");
      return finish({ clientId, clientSecret }, p);
    },
  },
});
