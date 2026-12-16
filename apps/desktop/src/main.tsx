import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { CrashBoundary } from "./app/CrashBoundary";
import { CONSENT_KEY, startCrashReports } from "./lib/crash";
import { startDiagnostics } from "./lib/diag";
import { call, inTauri } from "./lib/ipc";
import "./index.css";

if (inTauri) {
  startDiagnostics(() => call("diag_ping"));
  // Crash reports, only if the user said yes (and this is a release build with a DSN).
  void Promise.all([call("setting_get", { key: CONSENT_KEY }), import("@tauri-apps/api/app").then((m) => m.getVersion())])
    .then(([consent, version]) => startCrashReports(consent, version))
    .catch(() => {});
}

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <CrashBoundary>
      <App />
    </CrashBoundary>
  </StrictMode>,
);
