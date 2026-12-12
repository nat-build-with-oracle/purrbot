import { describe, expect, test } from "bun:test";
import { ownerLogin, servedUrls } from "./tailnet";

describe("tailnet sign-in: reading tailscale's JSON", () => {
  test("the https addresses that send to purrbot's port, and no others", () => {
    const st = {
      Web: {
        "box.example.ts.net:443": { Handlers: { "/": { Proxy: "http://127.0.0.1:4747" } } },
        "box.example.ts.net:8443": { Handlers: { "/": { Proxy: "http://localhost:4747/" } } },
        "other.example.ts.net:443": { Handlers: { "/": { Proxy: "http://127.0.0.1:3000" } } },
      },
    };
    expect(servedUrls(st, 4747)).toEqual(["https://box.example.ts.net", "https://box.example.ts.net:8443"]);
    expect(servedUrls(st, 4748)).toEqual([]);
    expect(servedUrls({}, 4747)).toEqual([]);
  });
  test("the owner is the login of this node's user, in lower case", () => {
    expect(ownerLogin({ Self: { UserID: 7 }, User: { "7": { LoginName: "Owner@Example.com" }, "8": { LoginName: "x@y.z" } } })).toBe("owner@example.com");
    expect(ownerLogin({ Self: {}, User: {} })).toBeNull();
    expect(ownerLogin({})).toBeNull();
  });
});
