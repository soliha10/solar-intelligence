// Vite plugin of the dashboard: serves the backend SharedWorker as one classic script at
// /si-mock-worker.js (bundled with esbuild, rebuilt on request in dev) and emits it in production builds.
// A fixed URL at the origin root lets the dashboard (/) and the drone simulator (/sim/) share one worker.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build, context, type BuildContext, type BuildOptions } from "esbuild";
import type { Plugin } from "vite";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
export const WORKER_FILE = "si-mock-worker.js";

function options(production: boolean): BuildOptions {
  return {
    entryPoints: [path.join(ROOT, "src/worker.ts")],
    bundle: true,
    format: "iife",
    platform: "browser",
    target: "es2022",
    write: false,
    tsconfig: path.join(ROOT, "tsconfig.json"),
    minify: production,
    sourcemap: production ? false : "inline",
    // Optional jsPDF features (HTML rendering) are never used.
    external: ["html2canvas", "dompurify", "canvg"],
    define: { "process.env.NODE_ENV": JSON.stringify(production ? "production" : "development") },
    logLevel: "warning",
  };
}

export function mockWorker(): Plugin {
  let dev: BuildContext | undefined;
  return {
    name: "si-mock-worker",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (req.url?.split("?")[0] !== `/${WORKER_FILE}`) return next();
        try {
          dev ??= await context(options(false));
          const result = await dev.rebuild();
          res.setHeader("Content-Type", "text/javascript; charset=utf-8");
          res.setHeader("Cache-Control", "no-store");
          res.end(result.outputFiles?.[0]?.text ?? "");
        } catch (e) {
          next(e);
        }
      });
      server.httpServer?.on("close", () => void dev?.dispose());
    },
    async generateBundle() {
      const result = await build(options(true));
      this.emitFile({ type: "asset", fileName: WORKER_FILE, source: result.outputFiles?.[0]?.text ?? "" });
    },
  };
}
