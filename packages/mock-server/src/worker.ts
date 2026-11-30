// SharedWorker entry: one backend for every tab of the origin (dashboard at /, drone simulator at /sim/).
// Bundled to /si-mock-worker.js by the dashboard's Vite plugin (packages/mock-server/vite-plugin.ts).
import { createHost, type PortLike } from "./host";

const scope = self as unknown as { onconnect: ((e: MessageEvent) => void) | null };
const host = createHost();

scope.onconnect = (e) => {
  const port = e.ports[0] as unknown as PortLike;
  void host.then((h) => h.connect(port));
};
