import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Browser-preview config (`npm run dev:web`). The desktop app itself is
// built by electron-vite (electron.vite.config.ts); this file only makes
// the same renderer runnable in a plain browser for preview/testing.
export default defineConfig({
  root: "src/renderer",
  resolve: {
    alias: {
      "@renderer": resolve("src/renderer/src"),
    },
  },
  plugins: [react()],
  server: {
    host: "0.0.0.0",
    port: 5173,
    allowedHosts: true,
  },
  preview: {
    host: "0.0.0.0",
    port: 5173,
  },
});
