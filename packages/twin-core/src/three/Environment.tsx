import { L, useLocale } from "@si/twin-core/i18n";
import { Html, Line } from "@react-three/drei";
import { useMemo } from "react";
import * as THREE from "three";
import { useTwinStore } from "@si/twin-core/store/twinStore";
import type { Panel, Vec3 } from "@si/contracts/twin";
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
      {/* Survey grid overlay - hidden in drone captures */}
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
  useLocale(); // re-render the label on language change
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
        <div className="pointer-events-none select-none whitespace-nowrap rounded bg-black/60 px-1.5 py-0.5 text-[10px] text-amber-300">{L({ ru: "Станция дрона", uz: "Dron stansiyasi", en: "Drone station" })}</div>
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
  useLocale(); // re-render the labels on language change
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
            <div className="pointer-events-none select-none whitespace-nowrap rounded bg-black/60 px-1.5 py-0.5 font-mono text-[11px] text-emerald-300">{L({ ru: "Ряд", uz: "Qator", en: "Row" })} {z.label}</div>
          </Html>
        </group>
      ))}
    </group>
  );
}

/** Facade window strip: dark glass panes with frames along one wall (x-axis length `len`). */
function WindowRow({ len, y, z, count, glass, frame, h = 1.1 }: { len: number; y: number; z: number; count: number; glass: DualMaterials; frame: DualMaterials; h?: number }) {
  const step = len / count;
  return (
    <group>
      {Array.from({ length: count }, (_, i) => {
        const x = -len / 2 + step * (i + 0.5);
        return (
          <group key={i} position={[x, y, z]}>
            <DualMesh mats={frame}>
              <boxGeometry args={[step * 0.72, h + 0.12, 0.06]} />
            </DualMesh>
            <DualMesh mats={glass} position-z={Math.sign(z) * 0.02}>
              <boxGeometry args={[step * 0.62, h, 0.06]} />
            </DualMesh>
          </group>
        );
      })}
    </group>
  );
}

function BuildingLabel({ y, text, tone }: { y: number; text: string; tone: string }) {
  return (
    <Html position={[0, y, 0]} center distanceFactor={34} zIndexRange={[10, 0]}>
      <div className={`pointer-events-none select-none whitespace-nowrap rounded bg-black/65 px-1.5 py-0.5 text-[10px] ${tone}`}>{text}</div>
    </Html>
  );
}

/** How far the buildings reach west of the panel field (m); the default camera frames them too. */
export const SITE_BUILDINGS_WIDTH = 16;

/**
 * The plant's two staffed buildings, west of the side road:
 * - control building (operators / dispatch, where the platform screens run);
 * - O&M crew building (workshop with a roll-up door, crew room, the crew's pickup).
 * Placed away from the panel rows, so they never appear in the drone's capture frames.
 */
export function SiteBuildings({ bounds }: { bounds: FarmBounds }) {
  useLocale(); // labels follow the language
  const wall = useDual("#e4e1da", 36, { roughness: 0.85 });
  const wall2 = useDual("#cfd6dc", 37, { roughness: 0.8 });
  const roof = useDual("#6b7280", 44, { roughness: 0.9 });
  const trim = useDual("#3f4652", 35);
  const glass = useDual("#1e3a5f", 30, { metalness: 0.6, roughness: 0.15 });
  const door = useDual("#2c5aa0", 33, { roughness: 0.5 });
  const shutter = useDual("#9aa3ad", 34, { metalness: 0.4, roughness: 0.5 });
  const ac = useDual("#d1d5db", 48, { metalness: 0.3 });
  const asphalt = useDual("#8d8a83", 33, { roughness: 0.95 });
  const truck = useDual("#f3f4f6", 41, { metalness: 0.4, roughness: 0.35 });
  const tyre = useDual("#1f2937", 34);
  const accent = useDual("#3b6cf6", 36);

  const roadX = bounds.minX - 2.5; // side road centre (see Roads)
  const x = roadX - 9.5; // buildings stand west of the road, entrances facing it (+x)
  const zMid = (bounds.minZ + bounds.maxZ) / 2;
  const control = { x, z: zMid + 4.5, w: 5, d: 8, h: 3.4 }; // w along x, d along z
  const om = { x: x - 0.5, z: zMid - 6, w: 6, d: 10, h: 4.2 };

  return (
    <group>
      {/* --- control building: operators / dispatch ------------------------------------ */}
      <group position={[control.x, 0, control.z]} rotation-y={Math.PI / 2}>
        <DualMesh mats={wall} position-y={control.h / 2}>
          <boxGeometry args={[control.d, control.h, control.w]} />
        </DualMesh>
        <DualMesh mats={roof} position-y={control.h + 0.08}>
          <boxGeometry args={[control.d + 0.3, 0.16, control.w + 0.3]} />
        </DualMesh>
        <DualMesh mats={accent} position={[0, control.h - 0.25, control.w / 2 + 0.01]}>
          <boxGeometry args={[control.d, 0.18, 0.04]} />
        </DualMesh>
        {/* front (road side) and back windows, door */}
        <WindowRow len={control.d - 2.2} y={1.75} z={control.w / 2 + 0.02} count={4} glass={glass} frame={trim} />
        <WindowRow len={control.d - 1} y={1.75} z={-control.w / 2 - 0.02} count={4} glass={glass} frame={trim} />
        <DualMesh mats={door} position={[control.d / 2 - 0.9, 1.05, control.w / 2 + 0.04]}>
          <boxGeometry args={[1.0, 2.1, 0.08]} />
        </DualMesh>
        <DualMesh mats={trim} position={[control.d / 2 - 0.9, 2.3, control.w / 2 + 0.45]}>
          <boxGeometry args={[1.6, 0.08, 0.9]} />
        </DualMesh>
        {/* roof: AC units and the comms mast */}
        {[-2, 0.5].map((ax) => (
          <DualMesh key={ax} mats={ac} position={[ax, control.h + 0.45, -0.8]}>
            <boxGeometry args={[1.1, 0.6, 0.8]} />
          </DualMesh>
        ))}
        <DualMesh mats={trim} position={[2.8, control.h + 1.6, -1.2]}>
          <cylinderGeometry args={[0.04, 0.06, 3.2, 8]} />
        </DualMesh>
        <BuildingLabel y={control.h + 1.2} tone="text-sky-300" text={L({ ru: "Пункт управления СЭС · операторы", uz: "QES boshqaruv punkti · operatorlar", en: "Plant control building · operators" })} />
      </group>

      {/* --- O&M crew building: workshop + crew room ------------------------------------ */}
      <group position={[om.x, 0, om.z]} rotation-y={Math.PI / 2}>
        <DualMesh mats={wall2} position-y={om.h / 2}>
          <boxGeometry args={[om.d, om.h, om.w]} />
        </DualMesh>
        <DualMesh mats={roof} position-y={om.h + 0.1}>
          <boxGeometry args={[om.d + 0.4, 0.2, om.w + 0.4]} />
        </DualMesh>
        {/* roll-up workshop door and the crew room windows + door on the road side */}
        <DualMesh mats={shutter} position={[-1.8, 1.5, om.w / 2 + 0.04]}>
          <boxGeometry args={[3.4, 3.0, 0.08]} />
        </DualMesh>
        {Array.from({ length: 7 }, (_, i) => (
          <DualMesh key={i} mats={trim} position={[-1.8, 0.35 + i * 0.4, om.w / 2 + 0.09]}>
            <boxGeometry args={[3.4, 0.03, 0.02]} />
          </DualMesh>
        ))}
        <group position={[2.6, 0, 0]}>
          <WindowRow len={3.2} y={2.1} z={om.w / 2 + 0.02} count={2} glass={glass} frame={trim} h={1.0} />
        </group>
        <DualMesh mats={door} position={[om.d / 2 - 0.7, 1.05, om.w / 2 + 0.04]}>
          <boxGeometry args={[0.9, 2.1, 0.08]} />
        </DualMesh>
        <WindowRow len={om.d - 1.5} y={2.6} z={-om.w / 2 - 0.02} count={5} glass={glass} frame={trim} h={0.7} />
        <BuildingLabel y={om.h + 1.1} tone="text-amber-300" text={L({ ru: "Здание бригады O&M · мастерская", uz: "O&M brigadasi binosi · ustaxona", en: "O&M crew building · workshop" })} />
      </group>

      {/* crew pickup parked by the workshop door */}
      <group position={[om.x + om.w / 2 + 2.4, 0, om.z - 3.2]}>
        <DualMesh mats={truck} position={[0, 0.75, 0]}>
          <boxGeometry args={[1.8, 0.7, 4.6]} />
        </DualMesh>
        <DualMesh mats={truck} position={[0, 1.4, 0.6]}>
          <boxGeometry args={[1.7, 0.7, 1.8]} />
        </DualMesh>
        <DualMesh mats={glass} position={[0, 1.45, 1.52]}>
          <boxGeometry args={[1.5, 0.5, 0.04]} />
        </DualMesh>
        {[-1.5, 1.5].flatMap((zz) => [-0.85, 0.85].map((xx) => (
          <DualMesh key={`${xx}${zz}`} mats={tyre} position={[xx, 0.38, zz]} rotation-z={Math.PI / 2}>
            <cylinderGeometry args={[0.38, 0.38, 0.28, 16]} />
          </DualMesh>
        )))}
      </group>

      {/* forecourt and access lanes from the side road */}
      <DualMesh mats={asphalt} rotation-x={-Math.PI / 2} position={[(x + roadX) / 2 + 1.2, 0.02, (control.z + om.z) / 2]}>
        <planeGeometry args={[roadX - x - 1, control.z - om.z + 9]} />
      </DualMesh>
    </group>
  );
}
