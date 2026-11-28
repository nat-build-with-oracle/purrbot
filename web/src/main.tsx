import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles.css";
import { installTelemetry } from "./telemetry";
import { WorkspaceProvider } from "./workspace";
import { ContextMenuProvider } from "./ContextMenu";

installTelemetry();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <WorkspaceProvider>
      <ContextMenuProvider>
        <App />
      </ContextMenuProvider>
    </WorkspaceProvider>
  </StrictMode>,
);
