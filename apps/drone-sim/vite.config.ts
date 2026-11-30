import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";
import { defineConfig } from "vitest/config";

// Drone simulator: a separate app from the dashboard; shares code only through packages/.
// Served under /sim/ of the dashboard origin (the dashboard dev server proxies /sim/ here), so both
// apps use the same in-browser backend. HMR connects to this server directly.
const PORT = Number(process.env.SIM_PORT ?? 5181);
const DASHBOARD = `http://localhost:${Number(process.env.PORT ?? 5180)}`;

/**
 * Opened on its own port the simulator has no backend (the worker lives on the dashboard origin), so
 * sign-in fails; send page loads to the dashboard's /sim/ instead. Proxied requests keep Host :5180.
 */
const dashboardOnly: Plugin = {
  name: "sim-dashboard-only",
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      const ownHost = req.headers.host?.endsWith(`:${PORT}`);
      if (!ownHost || req.method !== "GET" || !req.headers.accept?.includes("text/html")) return next();
      res.statusCode = 302;
      res.setHeader("Location", `${DASHBOARD}${req.url?.startsWith("/sim") ? req.url : "/sim/"}`);
      res.end();
    });
  },
};

export default defineConfig({
  base: "/sim/",
  plugins: [react(), tailwindcss(), dashboardOnly],
  resolve: {
    alias: {
      "@si/contracts": path.resolve(__dirname, "../../packages/contracts/src"),
      "@si/twin-core": path.resolve(__dirname, "../../packages/twin-core/src"),
      "@si/mock-server": path.resolve(__dirname, "../../packages/mock-server/src"),
      "@": path.resolve(__dirname, "src"),
    },
  },
  server: { port: PORT, strictPort: true, hmr: { clientPort: PORT } },
  build: { outDir: "../../dist/sim", emptyOutDir: true },
  test: { environment: "jsdom", globals: true, css: false, setupFiles: ["./src/test/setup.ts"] },
});
