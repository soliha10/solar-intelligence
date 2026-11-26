import { Html, Line } from "@react-three/drei";
import { useMemo } from "react";
import * as THREE from "three";
import { useTwinStore } from "@/store/twinStore";
import type { Panel, Vec3 } from "@/types/twin";
import { MODULE } from "./geometry";
import { dual, groundMaterials, type DualMaterials } from "./materials";

export interface FarmBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export function farmBounds(panels: Panel[], home: Vec3): FarmBounds {
  const xs = [...panels.map((p) => p.position[0]), home[0]];
  const zs = [...panels.map((p) => p.position[2]), home[2]];
  return {
    minX: Math.min(...xs) - MODULE.width,
    maxX: Math.max(...xs) + MODULE.width,
    minZ: Math.min(...zs) - MODULE.length,
    maxZ: Math.max(...zs) + MODULE.length,
  };
}

function useDual(rgb: string, temp: number, extra?: THREE.MeshStandardMaterialParameters): DualMaterials {
  // `extra` is a literal at call sites; materials only depend on colour and temperature.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => dual(rgb, temp, extra), [rgb, temp]);
}

/** Mesh that switches material with the view mode and exposes both passes to the capture rig. */
function DualMesh({
  mats,
  children,
  ...props
}: { mats: DualMaterials; children: React.ReactNode } & JSX.IntrinsicElements["mesh"]) {
  const thermal = useTwinStore((s) => s.viewMode === "thermal");
  return (
    <mesh {...props} material={thermal ? mats.thermal : mats.rgb} userData={{ materials: mats }}>
      {children}
    </mesh>
  );
}

export function Ground({ bounds }: { bounds: FarmBounds }) {
  const size = Math.max(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ) * 3 + 60;
  const mats = useMemo(() => groundMaterials(Math.max(4, size / 12)), [size]);
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cz = (bounds.minZ + bounds.maxZ) / 2;
  return (
    <>
      <DualMesh mats={mats} rotation-x={-Math.PI / 2} position={[cx, 0, cz]} receiveShadow>
        <planeGeometry args={[size, size]} />
      </DualMesh>
      {/* Survey grid overlay — hidden in drone captures */}
      <gridHelper args={[size, Math.round(size / 4), "#3b4252", "#2a3140"]} position={[cx, 0.01, cz]} userData={{ captureHide: true }} />
    </>
  );
}

export function Roads({ bounds, home }: { bounds: FarmBounds; home: Vec3 }) {
  const mats = useDual("#8d8a83", 33, { roughness: 0.95 });
  const width = 3;
  const frontZ = bounds.maxZ + 2.5;
  const sideX = bounds.minX - 2.5;
  const lenX = bounds.maxX - sideX + 4;
  const lenZ = frontZ - bounds.minZ + 4;
  return (
    <group>
      <DualMesh mats={mats} rotation-x={-Math.PI / 2} position={[(sideX + bounds.maxX + 4) / 2, 0.02, frontZ]}>
        <planeGeometry args={[lenX, width]} />
      </DualMesh>
      <DualMesh mats={mats} rotation-x={-Math.PI / 2} position={[sideX, 0.021, (frontZ + bounds.minZ - 4) / 2]}>
        <planeGeometry args={[width, lenZ]} />
      </DualMesh>
      {/* access to the pad */}
      <DualMesh mats={mats} rotation-x={-Math.PI / 2} position={[(home[0] + sideX) / 2, 0.022, home[2]]}>
        <planeGeometry args={[Math.abs(home[0] - sideX) + width, width]} />
      </DualMesh>
    </group>
  );
}

export function LandingPad({ home }: { home: Vec3 }) {
  const pad = useDual("#3a3f47", 31);
  const mark = useDual("#e5e7eb", 31);
  const ring = useDual("#facc15", 31);
  return (
    <group position={[home[0], 0.03, home[2]]}>
      <DualMesh mats={pad} rotation-x={-Math.PI / 2}>
        <circleGeometry args={[2.6, 48]} />
      </DualMesh>
      <DualMesh mats={ring} rotation-x={-Math.PI / 2} position-y={0.005}>
        <ringGeometry args={[2.2, 2.4, 48]} />
      </DualMesh>
      {/* "H" marking */}
      <DualMesh mats={mark} rotation-x={-Math.PI / 2} position={[-0.6, 0.006, 0]}>
        <planeGeometry args={[0.25, 1.6]} />
      </DualMesh>
      <DualMesh mats={mark} rotation-x={-Math.PI / 2} position={[0.6, 0.006, 0]}>
        <planeGeometry args={[0.25, 1.6]} />
      </DualMesh>
      <DualMesh mats={mark} rotation-x={-Math.PI / 2} position={[0, 0.006, 0]}>
        <planeGeometry args={[1.2, 0.25]} />
      </DualMesh>
      <Html position={[0, 0.2, 3.2]} center distanceFactor={30} zIndexRange={[10, 0]}>
        <div className="pointer-events-none whitespace-nowrap rounded bg-black/60 px-1.5 py-0.5 text-[10px] text-amber-300">Drone station</div>
      </Html>
    </group>
  );
}

export function Inverters({ panels }: { panels: Panel[] }) {
  const body = useDual("#d7dbe0", 45, { metalness: 0.3, roughness: 0.4 });
  const vent = useDual("#4b5563", 40);
  const rows = useMemo(() => {
    const ends = new Map<number, Vec3>();
    for (const p of panels) {
      const cur = ends.get(p.row_index);
      if (!cur || p.position[0] > cur[0]) ends.set(p.row_index, p.position);
    }
    return [...ends.entries()];
  }, [panels]);
  return (
    <group>
      {rows.map(([r, pos]) => (
        <group key={r} position={[pos[0] + 2.2, 0, pos[2]]}>
          <DualMesh mats={body} position-y={0.8} castShadow>
            <boxGeometry args={[0.9, 1.6, 0.7]} />
          </DualMesh>
          <DualMesh mats={vent} position={[0.451, 0.9, 0]}>
            <boxGeometry args={[0.01, 0.6, 0.45]} />
          </DualMesh>
        </group>
      ))}
    </group>
  );
}

/** Fence around the site and per-row inspection-zone outlines (overlays, not captured). */
export function SiteOverlays({ bounds, panels, rowLabels }: { bounds: FarmBounds; panels: Panel[]; rowLabels: string[] }) {
  const fence: Vec3[] = [
    [bounds.minX - 7, 0.05, bounds.minZ - 4],
    [bounds.maxX + 5, 0.05, bounds.minZ - 4],
    [bounds.maxX + 5, 0.05, bounds.maxZ + 6],
    [bounds.minX - 7, 0.05, bounds.maxZ + 6],
    [bounds.minX - 7, 0.05, bounds.minZ - 4],
  ];
  const zones = useMemo(() => {
    const byRow = new Map<number, Panel[]>();
    panels.forEach((p) => byRow.set(p.row_index, [...(byRow.get(p.row_index) ?? []), p]));
    return [...byRow.entries()].map(([r, ps]) => {
      const xs = ps.map((p) => p.position[0]);
      const z = ps[0].position[2];
      const x0 = Math.min(...xs) - 0.8;
      const x1 = Math.max(...xs) + 0.8;
      const hz = 1.1;
      return {
        r,
        label: rowLabels[r] ?? String(r),
        labelPos: [x0 - 0.8, 0.3, z] as Vec3,
        points: [
          [x0, 0.04, z - hz],
          [x1, 0.04, z - hz],
          [x1, 0.04, z + hz],
          [x0, 0.04, z + hz],
          [x0, 0.04, z - hz],
        ] as Vec3[],
      };
    });
  }, [panels, rowLabels]);

  return (
    <group userData={{ captureHide: true }}>
      <Line points={fence} color="#64748b" lineWidth={1.5} dashed dashSize={1} gapSize={0.6} />
      {zones.map((z) => (
        <group key={z.r}>
          <Line points={z.points} color="#22c55e" lineWidth={1} transparent opacity={0.35} />
          <Html position={z.labelPos} center distanceFactor={40} zIndexRange={[10, 0]}>
            <div className="pointer-events-none whitespace-nowrap rounded bg-black/60 px-1.5 py-0.5 font-mono text-[11px] text-emerald-300">Row {z.label}</div>
          </Html>
        </group>
      ))}
    </group>
  );
}
