import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig({
  plugins: [react()],
  publicDir: "public",
  base: "./",
  // Test/dev harness only: lets the plugin page talk to the local engine on
  // the same origin, so browser E2E exercises the real API without adding
  // CORS permissions to the production engine.
  server: {
    proxy: {
      "/api": { target: "http://127.0.0.1:8799", changeOrigin: false },
      "/health": { target: "http://127.0.0.1:8799", changeOrigin: false },
    },
  },
  // These are provided by the UXP host at runtime, never installed from npm.
  // Excluding them keeps Vite's dev dependency scanner from failing.
  optimizeDeps: {
    exclude: ["uxp", "premierepro"],
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    minify: false,
    sourcemap: true,
    target: "esnext",
    rollupOptions: {
      input: resolve(__dirname, "index.html"),
      external: ["os", "premierepro", "uxp"],
    },
  },
  test: {
    environment: "jsdom",
    globals: true,
  },
});
