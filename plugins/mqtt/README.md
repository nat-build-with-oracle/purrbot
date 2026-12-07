# MQTT plugin

Publishes what every live session on this purrbot is doing to an MQTT broker, so a desk light, a dashboard, a phone
widget or another oracle can follow along without polling purrbot. Publish only: nothing is taken in over MQTT.

```bash
purrbot plugins on mqtt                    # the local mosquitto on 1883, topics under purrbot/<machine>
mosquitto_sub -h 127.0.0.1 -p 1883 -t 'purrbot/m5/#' -v
purrbot plugins run mqtt test              # one message on purrbot/<machine>/test
```

## Settings

| Field | Default | |
|---|---|---|
| Broker | `mqtt://127.0.0.1:1883` | `mqtt://` or `mqtts://`. No login in the address: a local broker needs none, and purrbot keeps no passwords in its config. |
| Topic prefix | `purrbot/<machine>` | plain words split by `/`, no `+` or `#` |

## Topics

| Topic | Retained | Payload |
|---|---|---|
| `<prefix>/status` | yes | `online`, or `offline` (also the broker's last will, so a crash shows too) |
| `<prefix>/summary` | yes | `{"need":1,"working":2,"live":9,"machine":"m5","at":...}`, when it changes |
| `<prefix>/session/<id>` | yes | `{"state":"need\|work\|idle","title":...,"bot":...,"cwd":...,"pane":...,"at":...}`; cleared (empty retained message) when the session leaves herdr |
| `<prefix>/event` | no | `{"type":"needs-you\|working\|done","session":...,"from":...,"state":...}`, as it happens |
| `<prefix>/test` | no | the Send a test message button |

The states are the Office's: `need` (asks you), `work` (working), `idle` (live, waiting). The plugin reads them every
5 seconds from purrbot's `GET /api/session-states`.

## Notes

- MQTT 3.1.1, QoS 0, in `mqtt.ts` (no dependency). When the broker goes away it tries again after 2 s, doubling up to
  30 s, and says so in Settings.
- Tests: `bun test plugins/mqtt` (the live part runs a throwaway mosquitto on a spare port when one is installed).
