import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@si/contracts": path.resolve(__dirname, "../contracts/src"),
      "@si/twin-core": path.resolve(__dirname, "../twin-core/src"),
      "@si/mock-server": path.resolve(__dirname, "src"),
    },
  },
  test: { environment: "node", globals: true, include: ["src/**/*.test.ts"], testTimeout: 30_000 },
});
