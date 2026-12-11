// purrbot's server entry. It stays at the repo root because restart-live.sh, box-update.sh, the launch scripts and
// `pgrep -f server.ts` all name this path; the app itself lives in server/app.ts.
import "./server/app";
