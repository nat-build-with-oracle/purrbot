import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles.css";
import { installTelemetry } from "./lib/telemetry";
import { t } from "./lib/i18n";
import { WorkspaceProvider } from "./components/workspace";
import { ContextMenuProvider } from "./components/ContextMenu";
import { backend, hosted, installHostRouting } from "./lib/host";
import { DARK_BY_DEFAULT, LOOK, applyDensity } from "./lib/look";
import { ConnectPage } from "./components/ConnectPage";
import { getMe } from "./lib/people";
import { UserApp } from "./people/UserApp";

installHostRouting(); // first, so telemetry (wrapping it) logs the app's own /api paths
// the look (look.ts, styles.css): Purple (cc-chat-ui), Claude look, Build with Oracle; Classic has none
// the look (look.ts): each site has a default, Settings can pick another
if (LOOK !== "classic") document.documentElement.dataset.skin = LOOK;
if (LOOK === "claude") void import("./skin-claude.css");
// the theme App would set, applied before the first paint (Connect renders without App)
document.documentElement.dataset.theme = localStorage.getItem("purrbot-theme") ?? (DARK_BY_DEFAULT ? "dark" : "light");
applyDensity(); // the list rows' density (Settings > This browser), before the first paint too
installTelemetry();

// After a rebuild the open page still points at the old chunk names; load the new build once instead of failing.
addEventListener("vite:preloadError", (e) => {
  if (sessionStorage.getItem("purrbot-reloaded") === location.href) return;
  e.preventDefault();
  sessionStorage.setItem("purrbot-reloaded", location.href);
  location.reload();
});
addEventListener("load", () => setTimeout(() => sessionStorage.removeItem("purrbot-reloaded"), 10_000));

// A newer build on the server than this tab runs: say so, with one click to load it (checked when the tab comes back
// into view, and every 60 s while it is in view).
const mine = [...document.scripts].map((x) => x.src.match(/assets\/(index-[^"]+?\.js)/)?.[1]).find(Boolean);
const checkBuild = async () => {
  if (document.visibilityState !== "visible") return;
  try {
    const html = await (await fetch("/", { cache: "no-store" })).text();
    const latest = html.match(/assets\/(index-[^"]+?\.js)/)?.[1];
    if (!mine || !latest || latest === mine || document.getElementById("purrbot-updated")) return;
    const b = document.createElement("button");
    b.id = "purrbot-updated";
    b.textContent = t("purrbot updated · Reload");
    b.onclick = () => location.reload();
    b.style.cssText = "position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:200;padding:8px 16px;border-radius:999px;border:0;background:#e8892b;color:#1c1107;font:600 13px system-ui;box-shadow:0 10px 30px -10px rgba(0,0,0,.5);cursor:pointer";
    document.body.appendChild(b);
  } catch {}
};
setInterval(checkBuild, 60_000);
document.addEventListener("visibilitychange", () => void checkBuild());

// who this page is (/api/me, server/http/roles.ts): a person with role user gets their own small app (their chats with
// the team's bots, their account); everyone else (admins, this computer, an older server with no /api/me) the full one
const root = createRoot(document.getElementById("root")!);
if (hosted && !backend())
  root.render(
    <StrictMode>
      <ConnectPage />
    </StrictMode>,
  );
else {
  const me = await getMe().catch(() => null);
  root.render(
    me?.role === "user" ? (
      <StrictMode>
        <UserApp me={me} />
      </StrictMode>
    ) : (
      <StrictMode>
        <WorkspaceProvider>
          <ContextMenuProvider>
            <App />
          </ContextMenuProvider>
        </WorkspaceProvider>
      </StrictMode>
    ),
  );
}
