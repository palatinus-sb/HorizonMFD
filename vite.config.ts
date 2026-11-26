import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const apiTarget = `http://127.0.0.1:${process.env.HTTP_PORT || 29100}`;

export default defineConfig({
  root: "web",
  // Pages are client routes (/debug/, /setup, /devices, /pair, /view, /edit, /settings); built files are served from /assets/.
  base: "/",
  plugins: [react()],
  build: {
    outDir: "../dist/web",
    emptyOutDir: true,
    sourcemap: true,
  },
  server: {
    open: "/debug/",
    proxy: {
      "/status": apiTarget,
      "/telemetry": apiTarget,
      "/schema": apiTarget,
      "/input/keys": apiTarget,
      "/setup/checks": apiTarget,
      "/setup/fixes": apiTarget,
      // The pages /devices and /pair are client routes; only their API calls go to the server.
      "^/devices/.+": apiTarget,
      "/pair/claim": apiTarget,
      "/pair/status": apiTarget,
      "/layouts": apiTarget,
      // The page /settings is a client route; its API calls go to the server.
      "^/settings/.+": apiTarget,
      // The viewer hub: SignalR negotiate over HTTP, then a WebSocket.
      "/hub": { target: apiTarget, ws: true },
    },
  },
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
  },
});
