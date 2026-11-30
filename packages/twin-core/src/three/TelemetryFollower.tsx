import { useFrame } from "@react-three/fiber";
import { useRef } from "react";
import * as THREE from "three";
import { setDronePose } from "@si/twin-core/drone/runtime";
import { useTwinStore } from "@si/twin-core/store/twinStore";
import type { Vec3 } from "@si/contracts/twin";

const FLYING = ["RUNNING", "PAUSED", "RETURNING"];

/**
 * Observer mode (dashboard): the drone is flown by apps/drone-sim; this only follows the 1 Hz
 * telemetry from the API, interpolating between samples so the model moves smoothly.
 */
export function TelemetryFollower({ home }: { home: Vec3 }) {
  const pos = useRef(new THREE.Vector3(...home));
  const heading = useRef(0);
  useFrame((_, dt) => {
    const { telemetry, mission } = useTwinStore.getState();
    const flying = !!mission && FLYING.includes(mission.status) && telemetry !== null;
    const target = flying ? new THREE.Vector3(...telemetry!.position) : new THREE.Vector3(...home);
    const k = 1 - Math.exp(-dt * 3.5);
    pos.current.lerp(target, k);
    if (flying) heading.current += (((telemetry!.heading_deg - heading.current + 540) % 360) - 180) * k;
    setDronePose({ position: pos.current.toArray() as Vec3, headingDeg: heading.current, flying });
  });
  return null;
}
