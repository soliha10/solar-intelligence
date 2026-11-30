import { Line } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { useTwinStore } from "@si/twin-core/store/twinStore";
import type { Panel, Vec3, Waypoint } from "@si/contracts/twin";
import { MODULE, PANEL_NORMAL, PANEL_ROTATION_X, uvToWorld } from "./geometry";
import { SEVERITY_COLOR } from "@si/twin-core/utils/labels";

/** Planned route (dim, dashed) and the flown part (bright), plus the current target marker. */
export function FlightPath({ waypoints, targetSeq }: { waypoints: Waypoint[]; targetSeq: number }) {
  const sorted = useMemo(() => [...waypoints].sort((a, b) => a.seq - b.seq), [waypoints]);
  const idx = Math.max(0, sorted.findIndex((w) => w.seq === targetSeq));
  const done = sorted.slice(0, idx + 1).map((w) => w.position);
  const all = sorted.map((w) => w.position);
  const target = sorted[idx];
  const marker = useRef<THREE.Mesh>(null);
  useFrame((s) => {
    if (marker.current) marker.current.scale.setScalar(1 + 0.25 * Math.sin(s.clock.elapsedTime * 4));
  });
  if (all.length < 2) return null;
  return (
    <group userData={{ captureHide: true }}>
      <Line points={all} color="#64748b" lineWidth={1} dashed dashSize={0.6} gapSize={0.4} transparent opacity={0.7} />
      {done.length > 1 && <Line points={done} color="#22c55e" lineWidth={2.5} />}
      {sorted
        .filter((w) => w.kind === "INSPECT")
        .map((w) => (
          <mesh key={w.id} position={w.position}>
            <sphereGeometry args={[0.06, 8, 8]} />
            <meshBasicMaterial color={w.status === "CAPTURED" ? "#22c55e" : w.status === "FAILED" ? "#ef4444" : "#94a3b8"} />
          </mesh>
        ))}
      {target && (
        <mesh ref={marker} position={target.position}>
          <torusGeometry args={[0.25, 0.03, 8, 24]} />
          <meshBasicMaterial color="#38bdf8" />
        </mesh>
      )}
    </group>
  );
}

const NORMAL = new THREE.Vector3(...PANEL_NORMAL);
const PIN_Q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), NORMAL);

/** Markers at the exact panel UV of backend defect records. */
export function DefectMarkers({ panels }: { panels: Record<number, Panel> }) {
  const defects = useTwinStore((s) => s.defects);
  const visible = useTwinStore((s) => s.visibleConditions);
  const select = useTwinStore((s) => s.select);
  const items = Object.values(defects).filter(
    (d) => d.panel_u !== null && d.panel_v !== null && panels[d.panel_id] && visible.includes(d.severity),
  );
  return (
    <group userData={{ captureHide: true }}>
      {items.map((d) => {
        const surface = uvToWorld(panels[d.panel_id].position, d.panel_u as number, d.panel_v as number);
        const pos = new THREE.Vector3(...surface).addScaledVector(NORMAL, MODULE.thickness / 2 + 0.01);
        const color = SEVERITY_COLOR[d.severity];
        return (
          <group
            key={d.id}
            position={pos}
            quaternion={PIN_Q}
            onClick={(e) => {
              e.stopPropagation();
              select(d.panel_id);
            }}
          >
            <mesh rotation-x={-Math.PI / 2}>
              <ringGeometry args={[0.06, 0.09, 24]} />
              <meshBasicMaterial color={color} side={THREE.DoubleSide} />
            </mesh>
            <mesh position-y={0.22}>
              <cylinderGeometry args={[0.012, 0.012, 0.44, 6]} />
              <meshBasicMaterial color={color} />
            </mesh>
            <mesh position-y={0.47}>
              <sphereGeometry args={[0.06, 12, 10]} />
              <meshBasicMaterial color={color} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}

const outlineGeometry = new THREE.EdgesGeometry(new THREE.BoxGeometry(MODULE.width + 0.06, MODULE.length + 0.06, 0.08));
const OUTLINE_ROT = new THREE.Euler(PANEL_ROTATION_X, 0, 0);

export function PanelHighlight({ position, color }: { position: Vec3; color: string }) {
  return (
    <lineSegments geometry={outlineGeometry} position={position} rotation={OUTLINE_ROT} userData={{ captureHide: true }}>
      <lineBasicMaterial color={color} />
    </lineSegments>
  );
}

export function SelectionOutlines({ panels }: { panels: Record<number, Panel> }) {
  const selected = useTwinStore((s) => s.selectedPanelId);
  const hovered = useTwinStore((s) => s.hoveredPanelId);
  return (
    <>
      {hovered !== null && hovered !== selected && panels[hovered] && <PanelHighlight position={panels[hovered].position} color="#94a3b8" />}
      {selected !== null && panels[selected] && <PanelHighlight position={panels[selected].position} color="#38bdf8" />}
    </>
  );
}
