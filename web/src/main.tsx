import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";

// The service worker (vite.config.ts) needs a secure context: on the LAN address the browser has none.
if (import.meta.env.PROD && window.isSecureContext && "serviceWorker" in navigator) {
  navigator.serviceWorker.register("/sw.js").catch(() => {
    // Not installable then; the pages work the same.
  });
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
