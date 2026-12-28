import babel from "@rolldown/plugin-babel";
import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";
import { defineConfig } from "vitest/config";
import { DEFAULT_THEME } from "./web/src/layout/theme";

const apiTarget = `http://127.0.0.1:${process.env.HORIZONMFD_HTTP_PORT || 29100}`;

export default defineConfig({
  root: "web",
  // Pages are client routes (/debug/, /setup, /devices, /pair, /view, /edit, /settings); built files are served from /assets/.
  base: "/",
  // The React Compiler memoizes components and hooks, so the code has no useCallback/useMemo/memo.
  plugins: [
    react(),
    babel({ presets: [reactCompilerPreset()] }),
    // The manifest makes the viewer installable (Add to Home Screen). The service worker only runs in
    // a secure context (localhost, not the plain http:// LAN address) and only caches the
    // built files under /assets/, never pages or API answers.
    VitePWA({
      injectRegister: false,
      registerType: "autoUpdate",
      manifest: {
        id: "/view",
        name: "HorizonMFD",
        short_name: "HorizonMFD",
        description: "Star Citizen telemetry and cockpit panels on your phone or tablet.",
        start_url: "/view",
        scope: "/",
        display: "fullscreen",
        background_color: DEFAULT_THEME.background,
        theme_color: DEFAULT_THEME.background,
        icons: [
          { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        globPatterns: ["assets/**/*.{js,css}"],
        navigateFallback: null,
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  build: {
    outDir: "../dist/web",
    emptyOutDir: true,
    sourcemap: true,
  },
  server: {
    open: "/",
    proxy: {
      "/status": apiTarget,
      "/telemetry": apiTarget,
      "/schema": apiTarget,
      "/input/keys": apiTarget,
      "/game-actions": apiTarget,
      "/setup/checks": apiTarget,
      "/setup/fixes": apiTarget,
      // The pages /devices and /pair are client routes; only their API calls go to the server.
      "^/devices/.+": apiTarget,
      "/pair/claim": apiTarget,
      "/pair/status": apiTarget,
      "/layouts": apiTarget,
      "/images": apiTarget,
      // The page /settings is a client route; its API calls go to the server.
      "^/settings/.+": apiTarget,
      // The viewer hub: SignalR negotiate over HTTP, then a WebSocket.
      "/hub": { target: apiTarget, ws: true },
    },
  },
  test: {
    include: ["src/**/*.test.{ts,tsx}"],
    // Component tests (.test.tsx) ask for a DOM themselves: `// @vitest-environment jsdom` on their first line.
    environment: "node",
  },
});
