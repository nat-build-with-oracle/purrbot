// review 4 #3: an answer's remote image would load when an admin reads it (a beacon); util.ts turns it into a link.
// The DOM hook runs in the browser; this pins the rule that decides it.
import { describe, expect, test } from "bun:test";
import { remoteSrc } from "../../../web/src/lib/remote";

describe("remote images in answers", () => {
  test("only this server, data: and blob: images load", () => {
    for (const src of ["https://evil.example/p.png", "http://100.1.2.3/x.gif", "//evil.example/p.png", "ftp://x/y", "HTTPS://A/B", " https://a/b", "\\\\host\\share\\x.png"]) expect(remoteSrc(src)).toBe(true);
    for (const src of ["/api/uploads/a.png", "uploads/a.png", "./a.png", "data:image/png;base64,AAAA", "blob:http://x/1"]) expect(remoteSrc(src)).toBe(false);
  });
});
