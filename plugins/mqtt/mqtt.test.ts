import { afterAll, describe, expect, test } from "bun:test";
import { brokerUrl, cleanPrefix, connectPacket, eventOf, MqttLink, publishPacket, remainingLength, subCommand, summaryOf, type SessionState } from "./mqtt";

describe("MQTT packets", () => {
  test("remaining length is MQTT's 7-bit varint", () => {
    expect(remainingLength(0)).toEqual([0]);
    expect(remainingLength(127)).toEqual([127]);
    expect(remainingLength(128)).toEqual([0x80, 0x01]);
    expect(remainingLength(16383)).toEqual([0xff, 0x7f]);
    expect(remainingLength(2097151)).toEqual([0xff, 0xff, 0x7f]);
  });

  test("CONNECT with a retained last will, PUBLISH with retain", () => {
    const c = connectPacket("p", 30, { topic: "t", payload: "x", retain: true });
    // fixed header, "MQTT" level 4, flags clean + will + will retain, keepalive 30, then id / will topic / will message
    expect([...c]).toEqual([0x10, 19, 0, 4, 0x4d, 0x51, 0x54, 0x54, 4, 0x26, 0, 30, 0, 1, 0x70, 0, 1, 0x74, 0, 1, 0x78]);
    expect([...publishPacket("a/b", "hi", true)]).toEqual([0x31, 7, 0, 3, 0x61, 0x2f, 0x62, 0x68, 0x69]);
    expect(publishPacket("a", "", false)[0]).toBe(0x30);
  });
});

describe("what the plugin publishes", () => {
  test("events: asks you, starts working, finishes", () => {
    expect(eventOf(undefined, "need")).toBe("needs-you");
    expect(eventOf("work", "need")).toBe("needs-you");
    expect(eventOf("idle", "work")).toBe("working");
    expect(eventOf("need", "work")).toBeNull(); // answered: it goes on with the same piece of work
    expect(eventOf("work", "idle")).toBe("done");
    expect(eventOf("work", undefined)).toBe("done");
    expect(eventOf("idle", "idle")).toBeNull();
    expect(eventOf("idle", undefined)).toBeNull();
  });

  test("summary counts", () => {
    const m = new Map<string, SessionState>([["a", { state: "need" }], ["b", { state: "work" }], ["c", { state: "work" }], ["d", { state: "idle" }]]);
    expect(summaryOf(m, "m5")).toEqual({ need: 1, working: 2, live: 4, machine: "m5" });
  });

  test("broker URL, prefix and the command that shows it all", () => {
    expect(brokerUrl("").toString()).toBe("mqtt://127.0.0.1:1883");
    expect(brokerUrl("mqtts://broker.example:8883").port).toBe("8883");
    expect(() => brokerUrl("http://x")).toThrow(/mqtt:\/\//);
    expect(() => brokerUrl("mqtt://user:secret@127.0.0.1")).toThrow(/no login/);
    expect(cleanPrefix("", "m5")).toBe("purrbot/m5");
    expect(cleanPrefix("/fleet/m5/", "m5")).toBe("fleet/m5");
    expect(() => cleanPrefix("fleet/#", "m5")).toThrow(/no \+ or #/);
    expect(subCommand(brokerUrl(""), "purrbot/m5")).toBe("mosquitto_sub -h 127.0.0.1 -p 1883 -t 'purrbot/m5/#' -v");
  });
});

// The real thing, when mosquitto is on this machine: a throwaway broker on a spare port, the link connects, publishes,
// a retained state is read back, and a session that ends is cleared.
const mosquitto = Bun.which("mosquitto") ?? ((await Bun.file("/opt/homebrew/sbin/mosquitto").exists()) ? "/opt/homebrew/sbin/mosquitto" : null);
const sub = Bun.which("mosquitto_sub");
let broker: ReturnType<typeof Bun.spawn> | null = null;
let link: MqttLink | null = null;
afterAll(() => {
  link?.stop();
  broker?.kill();
});

describe.skipIf(!mosquitto || !sub)("against a real mosquitto", () => {
  test("publishes status, summary and retained session states, and clears a finished session", async () => {
    const port = 18900 + Math.floor(Math.random() * 90);
    broker = Bun.spawn([mosquitto!, "-p", String(port)], { stdout: "ignore", stderr: "ignore" });
    await Bun.sleep(400);
    let map = new Map<string, SessionState>([["s1", { state: "work", title: "fix the bug", bot: "purrbot" }]]);
    link = new MqttLink({ url: brokerUrl(`mqtt://127.0.0.1:${port}`), prefix: "test/purr", machine: "m5", snapshot: async () => map, every: 300 });
    link.start();
    for (let i = 0; i < 40 && link.state().state !== "on"; i++) await Bun.sleep(50);
    expect(link.state().state).toBe("on");
    await Bun.sleep(300);
    const read = async (topic: string) => {
      const p = Bun.spawn([sub!, "-h", "127.0.0.1", "-p", String(port), "-t", topic, "-C", "1", "-W", "2", "-v"], { stdout: "pipe", stderr: "ignore" });
      return (await new Response(p.stdout).text()).trim();
    };
    expect(await read("test/purr/status")).toBe("test/purr/status online");
    const s1 = await read("test/purr/session/s1");
    expect(JSON.parse(s1.slice("test/purr/session/s1 ".length))).toMatchObject({ state: "work", title: "fix the bug", bot: "purrbot", machine: "m5" });
    expect(JSON.parse((await read("test/purr/summary")).split(" ").slice(1).join(" "))).toMatchObject({ need: 0, working: 1, live: 1 });
    expect(link.test()).toBe("sent to test/purr/test");
    // the session ends: its retained state goes away
    map = new Map();
    await Bun.sleep(900);
    expect(await read("test/purr/session/s1")).toBe("");
    link.stop();
    await Bun.sleep(200);
    expect(await read("test/purr/status")).toBe("test/purr/status offline");
  }, 20_000);

  test("no broker: an error that says so, and it keeps trying", async () => {
    const l = new MqttLink({ url: brokerUrl("mqtt://127.0.0.1:1"), prefix: "x", machine: "m5", snapshot: async () => new Map() });
    l.start();
    for (let i = 0; i < 40 && l.state().state !== "error"; i++) await Bun.sleep(50);
    const s = l.state();
    l.stop();
    expect(s.state).toBe("error");
    expect(s.error).toContain("no broker answers at mqtt://127.0.0.1:1");
    expect(s.retryIn).toBe(2000);
  });
});
