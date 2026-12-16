import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { startDiagnostics } from "./lib/diag";
import { call, inTauri } from "./lib/ipc";
import "./index.css";

if (inTauri) startDiagnostics(() => call("diag_ping"));

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
