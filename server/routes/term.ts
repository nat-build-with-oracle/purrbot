// The terminal websocket: claude in a folder, a resumed session, or a herdr pane attached (terminals.ts runs it).
// The upgrade happens here; Bun.serve's websocket handlers (shell's serve.websocket) take it from there.
import { Elysia } from "elysia";
import type { Purr } from "../app";

export const termRoutes = (purr: Purr) =>
  new Elysia({ name: "purr/term" , tags: ["Terminal"] })
    .decorate("purr", purr)
    .get("/api/term", ({ purr, request, server, status }) => {
      const data = purr.termData(new URL(request.url).searchParams);
      if ("error" in data) return status(data.status, { error: data.error });
      // undefined = upgraded: the socket is Bun's now and no response is sent
      return server?.upgrade(request, { data }) ? undefined : status(400, { error: "upgrade failed" });
    });
