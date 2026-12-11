// Route options shared by the feature plugins (Elysia macros).
import { Elysia } from "elysia";

export const UUID = /^[0-9a-f-]{36}$/;
export const NAME = /^[\w.-]+$/; // a workspace, bot or plugin id as the old router's [\w.-]+

// `match: { id: UUID }` keeps the old router's path rule: a path whose parameter does not fit was never that route, so
// it is the /api/ catch-all's 404 `{ error: "not found" }` (Elysia's `:id` alone would take any segment)
export const macros = new Elysia({ name: "purr/macros" })
  .macro({
    match: (shape: Record<string, RegExp>) => ({
      beforeHandle({ params, status }) {
        for (const [k, re] of Object.entries(shape)) if (!re.test(String((params as Record<string, string>)[k] ?? ""))) return status(404, { error: "not found" });
      },
    }),
  })
  .as("global");
