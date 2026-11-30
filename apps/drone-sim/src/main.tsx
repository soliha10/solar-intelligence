import React from "react";
import ReactDOM from "react-dom/client";
import { Toaster } from "sonner";
import { setTokenNamespace } from "@si/twin-core/services/http";
import { App } from "./App";
import "./index.css";

// Same origin as the dashboard: keep the service-account token apart from the operator's.
setTokenNamespace("drone-sim");

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
    <Toaster theme="dark" position="bottom-center" richColors />
  </React.StrictMode>,
);
