import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";
import { mockWorker } from "../../packages/mock-server/vite-plugin";

// One origin for both apps: the dashboard is served at / and proxies /sim/ to the drone simulator's
// dev server, so both tabs share the in-browser backend (SharedWorker at /si-mock-worker.js).
const SIM_PORT = Number(process.env.SIM_PORT ?? 5181);

/** "/sim" -> "/sim/" (the simulator's base needs the trailing slash). */
const simRedirect: Plugin = {
  name: "sim-redirect",
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      if (req.url !== "/sim") return next();
      res.statusCode = 302;
      res.setHeader("Location", "/sim/");
      res.end();
    });
  },
};

export default defineConfig({
  plugins: [react(), tailwindcss(), mockWorker(), simRedirect],
  resolve: {
    alias: {
      "@si/contracts": path.resolve(__dirname, "../../packages/contracts/src"),
      "@si/twin-core": path.resolve(__dirname, "../../packages/twin-core/src"),
      "@si/mock-server": path.resolve(__dirname, "../../packages/mock-server/src"),
      "@": path.resolve(__dirname, "src"),
    },
  },
  server: {
    port: Number(process.env.PORT ?? 5180),
    strictPort: true,
    proxy: { "^/sim(/|$)": { target: `http://localhost:${SIM_PORT}`, changeOrigin: false } },
  },
  preview: { port: Number(process.env.PORT ?? 5180), strictPort: true },
  build: { outDir: "../../dist", emptyOutDir: true },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.test.{ts,tsx}", "../../packages/twin-core/src/**/*.test.{ts,tsx}"],
    css: false,
  },
});
