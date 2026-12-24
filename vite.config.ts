import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const host = process.env.TAURI_DEV_HOST;

export default defineConfig({
  plugins: [react(), tailwindcss()],
  clearScreen: false,
  resolve: {
    alias: [
      { find: "@", replacement: fileURLToPath(new URL("./src", import.meta.url)) },
      // Light build: no subtitles, alternate audio or DRM — Kick streams use none (~200 kB smaller).
      { find: /^hls\.js$/, replacement: "hls.js/light" },
    ],
  },
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host ? { protocol: "ws", host, port: 1421 } : undefined,
    // release/ only holds build output.
    watch: { ignored: ["**/src-tauri/**", "**/release/**"] },
  },
  build: {
    target: ["chrome120", "safari17"],
  },
  test: {
    environment: "node",
    // Delta keeps other checkouts of this repository there. Anchored at the root: a checkout that lies under .delta/ runs its own tests.
    exclude: [...configDefaults.exclude, ".delta/**"],
    setupFiles: ["./src/i18n/testSetup.ts"],
  },
});
