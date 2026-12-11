// End-to-end type proof (#111): the web's typed client (web/src/lib/eden.ts) takes every route's params, query, body
// and answer from the server's schemas through `import type { App }`. Each `@ts-expect-error` below is a call or read
// the server does not allow; `bunx tsc --noEmit -p .` fails if any of them stops being an error (so if the server
// starts accepting it, or the client stops being typed). The calls never run: they sit in a function nobody calls.
import { expect, test } from "bun:test";
import { api } from "../../web/src/lib/eden";
import type { Session } from "../../server/models/sessions";

async function typeOnly() {
  // a body field the route does not have (POST /api/sessions/:id/rename takes { title })
  // @ts-expect-error `name` is not in the rename body
  await api.api.sessions({ id: "x" }).rename.post({ name: "new title" });

  // a body field of the wrong type
  // @ts-expect-error title is a string
  await api.api.sessions({ id: "x" }).rename.post({ title: 42 });

  // a missing path param: /api/sessions/:id needs { id }
  // @ts-expect-error id is required
  await api.api.sessions({}).rename.post({ title: "t" });

  // a required body field left out (POST /api/orchestra/send needs ws, bot, text)
  // @ts-expect-error text is missing
  await api.api.orchestra.send.post({ ws: "w", bot: "b" });

  // a query field of the wrong type (limit is a number)
  // @ts-expect-error limit is a number
  await api.api.sessions.get({ query: { limit: "many" } });

  // reading a field the server does not return
  const { data } = await api.api.sessions.get({ query: { limit: 5 } });
  // @ts-expect-error a session has no `ownerEmail`
  data?.[0]?.ownerEmail;
  // ...while a field it does return is typed
  const s: Session | undefined = data?.[0];
  const title: string | undefined = s?.summary;

  // a typed error: each refusal is typed by its status (400/404/409 { error }, 422 { error, on, property })
  const r = await api.api.sessions({ id: "x" }).rename.post({ title: "t" });
  if (r.error?.status === 409) {
    const e: string = r.error.value.error;
    // @ts-expect-error a 409 body has no `property` (only a 422 names the field)
    r.error.value.property;
    return [title, e];
  }
  return [title];
}

test("the e2e type cases compile (tsc checks the @ts-expect-error lines)", () => {
  expect(typeof typeOnly).toBe("function");
});
