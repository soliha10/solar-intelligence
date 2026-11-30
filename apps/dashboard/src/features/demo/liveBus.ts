import type { TwinEvent } from "@si/contracts/twin";

type Listener = (event: TwinEvent, plantId: number) => void;
const listeners = new Set<Listener>();

/** In-app fan-out of plant-channel events (one subscription per plant, many consumers). */
export const liveBus = {
  subscribe(fn: Listener): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  publish(event: TwinEvent, plantId: number) {
    listeners.forEach((fn) => fn(event, plantId));
  },
};
