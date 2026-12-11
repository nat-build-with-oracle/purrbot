// Shapes every route group shares. Route groups keep their own models in server/models/<group>.ts, registered with
// `.model()` on their plugin (named OpenAPI components) and exported as types for the web and the sdk.
import { t, type UnwrapSchema } from "elysia";

// Every error answer: `{ error }` with its status (400, 404, 409, 502...). A 422 adds where the request failed
// (server/http/http.ts validationAnswer).
export const ErrorBody = t.Object({ error: t.String() }, { description: "What went wrong, in words a person can read." });
export type ErrorBody = UnwrapSchema<typeof ErrorBody>;

export const ValidationBody = t.Object(
  { error: t.String(), on: t.String({ description: "params, query, body or headers" }), property: t.String({ description: "the dotted field, or root" }) },
  { description: "The request did not fit the route's schema." },
);
export type ValidationBody = UnwrapSchema<typeof ValidationBody>;

export const Ok = t.Object({ ok: t.Boolean() });
export type Ok = UnwrapSchema<typeof Ok>;

export const commonModels = { ErrorBody, ValidationBody, Ok };
