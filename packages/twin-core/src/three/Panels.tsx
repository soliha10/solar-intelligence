import type { ThreeEvent } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useTwinStore, type ViewMode } from "@si/twin-core/store/twinStore";
import type { Panel, PanelCondition } from "@si/contracts/twin";
import { CONDITION_COLOR, MODULE, PANEL_ROTATION_X, PANEL_UPSLOPE } from "./geometry";
import { dual, panelMaterials, panelTextures, type CapturePass, type DualMaterials } from "./materials";
import { panelBrightness, RGB, TEMP } from "./panelTextures";
import { hashString } from "./random";

const SURFACE_OFFSET = MODULE.thickness / 2 + 0.002;
const DIM = new THREE.Color("#1f2633");

export function panelSeed(plantSeed: number, code: string): number {
  return (hashString(code) ^ plantSeed) >>> 0;
}

function panelMatrix(p: Panel, out: THREE.Matrix4, offsetAlongNormal = 0) {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(PANEL_ROTATION_X, 0, 0));
  const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
  const pos = new THREE.Vector3(...p.position).addScaledVector(normal, offsetAlongNormal);
  return out.compose(pos, q, new THREE.Vector3(1, 1, 1));
}

function displayColor(p: Panel, mode: ViewMode, visible: PanelCondition[], brightness: number): THREE.Color {
  if (mode === "inspection") return visible.includes(p.condition) ? new THREE.Color(CONDITION_COLOR[p.condition]) : DIM;
  if (mode === "thermal") return new THREE.Color(1, 1, 1);
  return new THREE.Color(brightness, brightness, brightness);
}

interface Props {
  panels: Panel[];
  plantSeed: number;
}

const topGeometry = new THREE.PlaneGeometry(MODULE.width, MODULE.length);
const bodyGeometry = new THREE.BoxGeometry(MODULE.width, MODULE.length, MODULE.thickness);
const legGeometry = new THREE.BoxGeometry(0.06, 1, 0.06);

/** All panel tops, bodies and supports. Normal panels are instanced; defective ones get own textures. */
export function Panels({ panels, plantSeed }: Props) {
  const viewMode = useTwinStore((s) => s.viewMode);
  const visible = useTwinStore((s) => s.visibleConditions);
  const select = useTwinStore((s) => s.select);
  const hover = useTwinStore((s) => s.hover);

  const normal = useMemo(() => panels.filter((p) => !p.sim_condition?.defects?.length), [panels]);
  const special = useMemo(() => panels.filter((p) => p.sim_condition?.defects?.length), [panels]);

  const onClick = (id: number | undefined) => (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (id !== undefined) select(id);
  };
  const onOver = (id: number | undefined) => (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    hover(id ?? null);
    document.body.style.cursor = "pointer";
  };
  const onOut = () => {
    hover(null);
    document.body.style.cursor = "";
  };

  return (
    <group>
      <NormalPanelTops panels={normal} plantSeed={plantSeed} viewMode={viewMode} visible={visible} onClick={onClick} onOver={onOver} onOut={onOut} />
      {special.map((p) => (
        <SpecialPanelTop key={p.id} panel={p} plantSeed={plantSeed} viewMode={viewMode} visible={visible} onClick={onClick(p.id)} onOver={onOver(p.id)} onOut={onOut} />
      ))}
      <PanelBodies panels={panels} />
      <Supports panels={panels} />
    </group>
  );
}

type Handler<E> = (id: number | undefined) => (e: ThreeEvent<E>) => void;

function NormalPanelTops({
  panels,
  plantSeed,
  viewMode,
  visible,
  onClick,
  onOver,
  onOut,
}: {
  panels: Panel[];
  plantSeed: number;
  viewMode: ViewMode;
  visible: PanelCondition[];
  onClick: Handler<MouseEvent>;
  onOver: Handler<PointerEvent>;
  onOut: () => void;
}) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const mats = useMemo(() => panelMaterials(panelTextures(1, [])), []);
  const inspectionMat = useMemo(() => new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.6 }), []);
  const brightness = useMemo(() => panels.map((p) => panelBrightness(panelSeed(plantSeed, p.code))), [panels, plantSeed]);

  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const m = new THREE.Matrix4();
    panels.forEach((p, i) => mesh.setMatrixAt(i, panelMatrix(p, m, SURFACE_OFFSET)));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [panels]);

  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    panels.forEach((p, i) => mesh.setColorAt(i, displayColor(p, viewMode, visible, brightness[i])));
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.material = viewMode === "inspection" ? inspectionMat : viewMode === "thermal" ? mats.thermal : mats.rgb;
  }, [panels, viewMode, visible, brightness, mats, inspectionMat]);

  // Capture: RGB pass uses per-panel brightness, thermal pass white tint; restore on-screen colours after.
  useEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    mesh.userData.prepareCapture = (pass: CapturePass) => {
      const prevMat = mesh.material;
      const prevColors = mesh.instanceColor ? mesh.instanceColor.array.slice() : null;
      mesh.material = mats[pass];
      panels.forEach((_, i) => {
        const b = pass === "rgb" ? brightness[i] : 1;
        mesh.setColorAt(i, new THREE.Color(b, b, b));
      });
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      return () => {
        mesh.material = prevMat;
        if (prevColors && mesh.instanceColor) {
          mesh.instanceColor.array.set(prevColors);
          mesh.instanceColor.needsUpdate = true;
        }
      };
    };
  }, [panels, brightness, mats]);

  if (!panels.length) return null;
  return (
    <instancedMesh
      key={panels.length}
      ref={ref}
      args={[topGeometry, mats.rgb, panels.length]}
      onClick={(e) => onClick(e.instanceId !== undefined ? panels[e.instanceId]?.id : undefined)(e)}
      onPointerMove={(e) => onOver(e.instanceId !== undefined ? panels[e.instanceId]?.id : undefined)(e)}
      onPointerOut={onOut}
    />
  );
}

function SpecialPanelTop({
  panel,
  plantSeed,
  viewMode,
  visible,
  onClick,
  onOver,
  onOut,
}: {
  panel: Panel;
  plantSeed: number;
  viewMode: ViewMode;
  visible: PanelCondition[];
  onClick: (e: ThreeEvent<MouseEvent>) => void;
  onOver: (e: ThreeEvent<PointerEvent>) => void;
  onOut: () => void;
}) {
  const seed = panelSeed(plantSeed, panel.code);
  const defectsKey = JSON.stringify(panel.sim_condition.defects);
  const mats = useMemo<DualMaterials>(
    () => panelMaterials(panelTextures(seed, panel.sim_condition.defects)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [seed, defectsKey],
  );
  const inspection = useMemo(() => new THREE.MeshStandardMaterial({ roughness: 0.6 }), []);
  inspection.color.copy(displayColor(panel, "inspection", visible, 1));
  const material = viewMode === "inspection" ? inspection : viewMode === "thermal" ? mats.thermal : mats.rgb;
  const matrix = useMemo(() => panelMatrix(panel, new THREE.Matrix4(), SURFACE_OFFSET), [panel]);
  const ref = useRef<THREE.Mesh>(null);
  useLayoutEffect(() => {
    if (!ref.current) return;
    matrix.decompose(ref.current.position, ref.current.quaternion, ref.current.scale);
    ref.current.userData.materials = mats;
  }, [matrix, mats]);

  return <mesh ref={ref} geometry={topGeometry} material={material} onClick={onClick} onPointerMove={onOver} onPointerOut={onOut} />;
}

function PanelBodies({ panels }: { panels: Panel[] }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const viewMode = useTwinStore((s) => s.viewMode);
  const mats = useMemo(() => dual("#2a2f38", TEMP.frame), []);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const m = new THREE.Matrix4();
    panels.forEach((p, i) => mesh.setMatrixAt(i, panelMatrix(p, m)));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.userData.materials = mats;
  }, [panels, mats]);
  if (!panels.length) return null;
  return <instancedMesh key={panels.length} ref={ref} args={[bodyGeometry, viewMode === "thermal" ? mats.thermal : mats.rgb, panels.length]} material={viewMode === "thermal" ? mats.thermal : mats.rgb} />;
}

/** Two legs per panel (low and high edge) plus two rails per row. */
function Supports({ panels }: { panels: Panel[] }) {
  const legs = useRef<THREE.InstancedMesh>(null);
  const rails = useRef<THREE.InstancedMesh>(null);
  const viewMode = useTwinStore((s) => s.viewMode);
  const mats = useMemo(() => dual(RGB.structure, TEMP.structure, { metalness: 0.5, roughness: 0.5 }), []);
  const rows = useMemo(() => {
    const byRow = new Map<number, Panel[]>();
    panels.forEach((p) => byRow.set(p.row_index, [...(byRow.get(p.row_index) ?? []), p]));
    return [...byRow.values()];
  }, [panels]);

  useLayoutEffect(() => {
    const half = MODULE.length / 2 - 0.1;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    if (legs.current) {
      let i = 0;
      for (const p of panels) {
        for (const sign of [-1, 1]) {
          // edge point along the slope; leg from ground to just under the module
          const ex = p.position[0];
          const ey = p.position[1] + sign * half * PANEL_UPSLOPE[1] - 0.05;
          const ez = p.position[2] + sign * half * PANEL_UPSLOPE[2];
          m.compose(new THREE.Vector3(ex, ey / 2, ez), q, new THREE.Vector3(1, Math.max(0.1, ey), 1));
          legs.current.setMatrixAt(i++, m);
        }
      }
      legs.current.instanceMatrix.needsUpdate = true;
      legs.current.userData.materials = mats;
    }
    if (rails.current) {
      let i = 0;
      for (const row of rows) {
        const xs = row.map((p) => p.position[0]);
        const len = Math.max(...xs) - Math.min(...xs) + MODULE.width;
        const cx = (Math.max(...xs) + Math.min(...xs)) / 2;
        const p = row[0];
        for (const sign of [-1, 1]) {
          const y = p.position[1] + sign * half * PANEL_UPSLOPE[1] - 0.06;
          const z = p.position[2] + sign * half * PANEL_UPSLOPE[2];
          m.compose(new THREE.Vector3(cx, y, z), q, new THREE.Vector3(len, 1, 1));
          rails.current.setMatrixAt(i++, m);
        }
      }
      rails.current.instanceMatrix.needsUpdate = true;
      rails.current.userData.materials = mats;
    }
  }, [panels, rows, mats]);

  const material = viewMode === "thermal" ? mats.thermal : mats.rgb;
  return (
    <>
      {panels.length > 0 && <instancedMesh key={panels.length} ref={legs} args={[legGeometry, material, panels.length * 2]} material={material} />}
      {rows.length > 0 && (
        <instancedMesh key={rows.length} ref={rails} args={[new THREE.BoxGeometry(1, 0.06, 0.08), material, rows.length * 2]} material={material} />
      )}
    </>
  );
}
