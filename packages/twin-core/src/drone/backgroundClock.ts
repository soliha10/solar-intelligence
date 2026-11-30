/**
 * A ~20 Hz tick from a dedicated Web Worker. Browsers pause requestAnimationFrame in hidden tabs (for
 * example the drone simulator behind the dashboard tab), but keep worker timers running, so the
 * simulated flight, captures and telemetry continue at the normal pace.
 */
export function startBackgroundClock(onTick: () => void, intervalMs = 50): () => void {
  if (typeof Worker === "undefined" || typeof Blob === "undefined" || typeof URL.createObjectURL !== "function") return () => undefined;
  const url = URL.createObjectURL(new Blob([`setInterval(() => postMessage(0), ${intervalMs});`], { type: "text/javascript" }));
  const worker = new Worker(url);
  worker.onmessage = () => onTick();
  return () => {
    worker.terminate();
    URL.revokeObjectURL(url);
  };
}
