// Upload of drone captures to the backend with retries and a sequential queue.
import { missionsApi } from "@si/twin-core/services/twinApi";
import { apiErrorMessage } from "@si/twin-core/services/http";
import type { CaptureResult } from "@si/contracts/twin";
import type { CaptureShot } from "./runtime";

export interface RetryOptions {
  attempts?: number;
  baseDelayMs?: number;
  timeoutMs?: number;
  onAttempt?: (attempt: number, error?: unknown) => void;
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`Upload timed out after ${Math.round(ms / 1000)} s`)), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

/** Status codes for which a retry cannot help (validation / auth / state conflicts). */
function isPermanent(error: unknown): boolean {
  const status = (error as { response?: { status?: number } })?.response?.status;
  return status !== undefined && status >= 400 && status < 500 && status !== 408 && status !== 429;
}

/** Retry with exponential backoff (500 ms, 1 s, 2 s…). The backend is idempotent per waypoint. */
export async function withRetry<T>(fn: () => Promise<T>, opts: RetryOptions = {}): Promise<T> {
  const attempts = opts.attempts ?? 3;
  const base = opts.baseDelayMs ?? 500;
  const sleep = opts.sleep ?? defaultSleep;
  let lastError: unknown;
  for (let i = 1; i <= attempts; i++) {
    opts.onAttempt?.(i, lastError);
    try {
      return await withTimeout(fn(), opts.timeoutMs ?? 60_000);
    } catch (e) {
      lastError = e;
      if (isPermanent(e) || i === attempts) break;
      await sleep(base * 2 ** (i - 1));
    }
  }
  throw lastError;
}

export function uploadCapture(missionId: number, waypointId: number, shot: CaptureShot, opts?: RetryOptions): Promise<CaptureResult> {
  return withRetry(
    () => missionsApi.capture(missionId, { waypointId, rgb: shot.rgb, thermal: shot.thermal, panelBbox: shot.panelBbox, meta: shot.meta }),
    opts,
  );
}

export { apiErrorMessage as captureErrorMessage };

/** Runs async jobs one at a time; `drain()` resolves when everything queued so far has settled. */
export class SerialQueue {
  private tail: Promise<unknown> = Promise.resolve();
  private pending = 0;

  push<T>(job: () => Promise<T>): Promise<T> {
    this.pending += 1;
    const run = this.tail.then(job, job);
    this.tail = run.then(
      () => undefined,
      () => undefined,
    ).finally(() => {
      this.pending -= 1;
    });
    return run;
  }

  get size() {
    return this.pending;
  }

  drain(): Promise<void> {
    return this.tail.then(() => undefined);
  }
}
