// The built web app (dist/): files as they are, the app shell for any other path (a single-page app), and a JSON
// 404 for an API path nothing answered.
import { Elysia } from "elysia";
import { join } from "node:path";

const shellFile = (dir: string) => Bun.file(join(dir, "index.html"));

export const staticRoutes = (dir: string) =>
  new Elysia({ name: "purr/static" })
    .all("/api/*", ({ status }) => status(404, { error: "not found" }))
    .all("/*", async ({ request }) => {
      const path = new URL(request.url).pathname;
      const file = path === "/" ? "index.html" : path.slice(1);
      if (!file.includes("..")) {
        const f = Bun.file(join(dir, file));
        // only hashed chunks (assets/) never change; the shell and plain public files (sounds, icons) revalidate,
        // or a changed file under the same name never reaches the browser (the awaken wait loop did that)
        if (await f.exists()) return new Response(f, { headers: { "cache-control": file.startsWith("assets/") ? "public, max-age=31536000, immutable" : "no-cache" } });
      }
      // a missing chunk is a 404, not the app shell (HTML as a module script is a confusing error)
      if (path.startsWith("/assets/")) return new Response("not found", { status: 404 });
      const shell = shellFile(dir);
      if (await shell.exists()) return new Response(shell, { headers: { "cache-control": "no-cache" } });
      return new Response("purrbot: run `bun run build` first", { status: 503 });
    });
