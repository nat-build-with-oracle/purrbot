// The terminal websocket: claude in a folder, a resumed session, or a herdr pane attached (terminals.ts runs it).
// The upgrade happens here; Bun.serve's websocket handlers (shell's serve.websocket) take it from there.
//
// No `query` schema: app.ts termData() reads the raw URLSearchParams (q.get: the first of a repeated key, presence
// for takeover/debug, cols/rows through Number() so "abc" is NaN and not a refusal). A schema would answer some of
// those with 422 and change what the terminal gets, so the query stays as it is and is only described here.
import { Elysia } from "elysia";
import { commonModels } from "../models/common";
import type { Purr } from "../app";

export const termRoutes = (purr: Purr) =>
  new Elysia({ name: "purr/term", tags: ["Terminal"] })
    .model(commonModels)
    .decorate("purr", purr)
    .get(
      "/api/term",
      {
        response: { 400: "ErrorBody", 403: "ErrorBody", 409: "ErrorBody" },
        detail: {
          summary: "Open a terminal (WebSocket)",
          description:
            "Upgrades to a WebSocket running claude in a folder (?cwd=), a resumed session (?session=) or an attached herdr pane (?pane=&hsession=&takeover=), with ?cols=&rows=&auth=&model=&args=&workspace=&bot=&debug=. 400 for a bad id, folder, credentials or args; 409 while a chat turn writes the session. Used by the web Terminal view and the iOS app.",
        },
      },
      ({ purr, request, server, status }) => {
        const data = purr.termData(new URL(request.url).searchParams);
        // termData refuses with 400, 403 (a person's chat folder, review 4 #1) or 409 (TermRefusal types it as a number)
        if ("error" in data) return status(data.status as 400 | 403 | 409, { error: data.error });
        // undefined = upgraded: the socket is Bun's now and no response is sent
        return server?.upgrade(request, { data }) ? undefined : status(400, { error: "upgrade failed" });
      },
    );
