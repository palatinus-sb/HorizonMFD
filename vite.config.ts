import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const apiTarget = `http://127.0.0.1:${process.env.HTTP_PORT || 3000}`;

export default defineConfig({
  root: "web",
  base: "/debug/",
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
    },
  },
});
