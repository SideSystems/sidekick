import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import { ErrorBoundary } from "./app/ErrorBoundary";
import { call } from "./lib/ipc";
import { installLogging, logToFile } from "./lib/logger";
import { installPerfProbe, startPerfLog } from "./lib/perfProbe";
import { platform } from "./lib/platform";
import { installSmoothScroll } from "./lib/smoothScroll";
import "./index.css";

const root = document.getElementById("root");
if (!root) throw new Error("#root is missing from index.html");

installLogging();
installSmoothScroll();
// The log says so when a window stays empty (page_watch.rs).
void call("page_stage", { shown: false }).catch(() => undefined);
if (import.meta.env.DEV || platform === "linux") installPerfProbe(window);
void call<boolean>("perf_log_enabled")
  .then((on) => on && startPerfLog(window, (line) => logToFile("info", line)))
  .catch(() => undefined);

createRoot(root).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
