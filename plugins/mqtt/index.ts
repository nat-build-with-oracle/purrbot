// The MQTT plugin (Nat 2026-12-07: "mosquitto mqtt"): what purrbot's sessions are doing, published to a broker so a desk
// light, a phone widget or another oracle can follow along without polling purrbot. purrbot runs this file as its own
// process when the plugin is on (plugins/README.md); the protocol and the topics are in mqtt.ts.
import { definePlugin, type Status } from "../sdk";
import { brokerUrl, cleanPrefix, MqttLink, subCommand, type MqttState, type SessionState } from "./mqtt";

let link: MqttLink | null = null;

const clock = (at: number | null) => (at ? new Date(at).toLocaleTimeString("en-GB", { hour12: false }) : "nothing yet");

function statusOf(s: MqttState, url: URL): Status {
  const copy = subCommand(url, s.prefix);
  if (s.state === "on")
    return {
      state: "on",
      summary: `Publishing to ${s.url} under ${s.prefix}/`,
      facts: [
        { label: "Topics", value: `${s.prefix}/status · summary · session/<id> · event` },
        { label: "Sent", value: `${s.sent} message${s.sent === 1 ? "" : "s"}` },
        { label: "Last", value: clock(s.lastAt) },
      ],
      copy,
    };
  if (s.state === "error")
    return { state: "error", error: s.error ?? "the broker connection failed", summary: s.retryIn ? `Trying again in ${Math.round(s.retryIn / 1000)} s` : undefined, copy, actions: [] };
  return { state: "starting", summary: `Connecting to ${s.url}…`, actions: [] };
}

definePlugin({
  start(ctx) {
    // a wrong address or prefix stops here, and Settings shows why
    const url = brokerUrl(ctx.settings.url);
    const prefix = cleanPrefix(ctx.settings.prefix, ctx.machine);
    link = new MqttLink({
      url,
      prefix,
      machine: ctx.machine,
      // purrbot's own feed of what every live session is doing (server.ts sessionStates)
      snapshot: async () => {
        const list = await ctx.api<({ session: string } & SessionState)[]>("/api/session-states");
        return new Map(list.map(({ session, ...s }) => [session, s]));
      },
      onChange: (s) => ctx.status(statusOf(s, url)),
    });
    ctx.status(statusOf(link.state(), url));
    link.start();
  },
  stop: () => link?.stop(),
  actions: {
    test: () => {
      if (!link) throw new Error("not started");
      return link.test();
    },
  },
});
