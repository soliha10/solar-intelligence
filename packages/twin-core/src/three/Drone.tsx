import { useFrame } from "@react-three/fiber";
import { useRef } from "react";
import * as THREE from "three";
import { runtime } from "@si/twin-core/drone/runtime";

const ARM = 0.42;
const MOTORS: [number, number][] = [
  [ARM, ARM],
  [-ARM, ARM],
  [ARM, -ARM],
  [-ARM, -ARM],
];

/** Procedural quadcopter (SIMULATED). Pose comes from the runtime written by the mission runner. */
export function Drone({ scale = 1.6 }: { scale?: number }) {
  const group = useRef<THREE.Group>(null);
  const props = useRef<(THREE.Mesh | null)[]>([]);
  const navRed = useRef<THREE.MeshStandardMaterial>(null);
  const navGreen = useRef<THREE.MeshStandardMaterial>(null);
  const strobe = useRef<THREE.MeshStandardMaterial>(null);

  useFrame((state, dt) => {
    const g = group.current;
    if (!g) return;
    const { position, headingDeg, flying } = runtime.pose;
    g.position.set(position[0], position[1] + 0.12, position[2]);
    const target = -THREE.MathUtils.degToRad(headingDeg);
    g.rotation.y += Math.atan2(Math.sin(target - g.rotation.y), Math.cos(target - g.rotation.y)) * Math.min(1, dt * 6);
    const spin = flying ? 60 : 0;
    props.current.forEach((p, i) => p && (p.rotation.y += (i % 2 ? -spin : spin) * dt));
    const t = state.clock.elapsedTime;
    const blink = flying && Math.floor(t * 2) % 2 === 0 ? 2.5 : 0.4;
    if (navRed.current) navRed.current.emissiveIntensity = blink;
    if (navGreen.current) navGreen.current.emissiveIntensity = blink;
    if (strobe.current) strobe.current.emissiveIntensity = flying && t % 1 < 0.08 ? 4 : 0.2;
  });

  return (
    <group ref={group} scale={scale} userData={{ captureHide: true }}>
      {/* body */}
      <mesh castShadow>
        <boxGeometry args={[0.32, 0.1, 0.42]} />
        <meshStandardMaterial color="#e5e7eb" roughness={0.4} metalness={0.2} />
      </mesh>
      <mesh position={[0, 0.07, 0.02]}>
        <boxGeometry args={[0.2, 0.04, 0.26]} />
        <meshStandardMaterial color="#111827" roughness={0.3} />
      </mesh>
      {/* arms */}
      {[Math.PI / 4, -Math.PI / 4].map((r) => (
        <mesh key={r} rotation-y={r}>
          <boxGeometry args={[ARM * 2 * Math.SQRT2, 0.04, 0.05]} />
          <meshStandardMaterial color="#374151" />
        </mesh>
      ))}
      {/* motors + propellers */}
      {MOTORS.map(([x, z], i) => (
        <group key={i} position={[x, 0.05, z]}>
          <mesh>
            <cylinderGeometry args={[0.045, 0.05, 0.08, 16]} />
            <meshStandardMaterial color="#1f2937" metalness={0.6} roughness={0.3} />
          </mesh>
          <mesh ref={(m) => (props.current[i] = m)} position-y={0.05}>
            <boxGeometry args={[0.46, 0.006, 0.04]} />
            <meshStandardMaterial color="#9ca3af" transparent opacity={0.85} />
          </mesh>
        </group>
      ))}
      {/* gimbal camera (front, underneath) */}
      <group position={[0, -0.09, -0.15]}>
        <mesh>
          <sphereGeometry args={[0.045, 16, 12]} />
          <meshStandardMaterial color="#111827" />
        </mesh>
        <mesh position={[0, -0.03, -0.02]}>
          <boxGeometry args={[0.08, 0.06, 0.07]} />
          <meshStandardMaterial color="#0f172a" />
        </mesh>
        <mesh position={[0, -0.03, -0.06]} rotation-x={Math.PI / 2}>
          <cylinderGeometry args={[0.018, 0.018, 0.01, 16]} />
          <meshStandardMaterial color="#38bdf8" emissive="#38bdf8" emissiveIntensity={0.6} />
        </mesh>
      </group>
      {/* landing gear */}
      {[-0.13, 0.13].map((x) => (
        <group key={x}>
          <mesh position={[x, -0.11, 0]}>
            <boxGeometry args={[0.015, 0.12, 0.015]} />
            <meshStandardMaterial color="#4b5563" />
          </mesh>
          <mesh position={[x, -0.17, 0]}>
            <boxGeometry args={[0.02, 0.015, 0.42]} />
            <meshStandardMaterial color="#4b5563" />
          </mesh>
        </group>
      ))}
      {/* navigation lights: red port (left), green starboard (right), white strobe aft */}
      <mesh position={[-ARM, 0.02, -ARM]}>
        <sphereGeometry args={[0.025, 8, 8]} />
        <meshStandardMaterial ref={navRed} color="#ef4444" emissive="#ef4444" />
      </mesh>
      <mesh position={[ARM, 0.02, -ARM]}>
        <sphereGeometry args={[0.025, 8, 8]} />
        <meshStandardMaterial ref={navGreen} color="#22c55e" emissive="#22c55e" />
      </mesh>
      <mesh position={[0, 0.03, 0.22]}>
        <sphereGeometry args={[0.02, 8, 8]} />
        <meshStandardMaterial ref={strobe} color="#ffffff" emissive="#ffffff" />
      </mesh>
    </group>
  );
}
