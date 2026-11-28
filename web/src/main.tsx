import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles.css";
import { installTelemetry } from "./telemetry";
import { WorkspaceProvider } from "./workspace";
import { ContextMenuProvider } from "./ContextMenu";

installTelemetry();

// After a rebuild the open page still points at the old chunk names; load the new build once instead of failing.
addEventListener("vite:preloadError", (e) => {
  if (sessionStorage.getItem("purrbot-reloaded") === location.href) return;
  e.preventDefault();
  sessionStorage.setItem("purrbot-reloaded", location.href);
  location.reload();
});
addEventListener("load", () => setTimeout(() => sessionStorage.removeItem("purrbot-reloaded"), 10_000));

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <WorkspaceProvider>
      <ContextMenuProvider>
        <App />
      </ContextMenuProvider>
    </WorkspaceProvider>
  </StrictMode>,
);
