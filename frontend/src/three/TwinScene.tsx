import { OrbitControls } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { runtime } from "@/drone/runtime";
import { useTwinStore } from "@/store/twinStore";
import { CaptureRig } from "./CaptureRig";
import { Drone } from "./Drone";
import { farmBounds, Ground, Inverters, LandingPad, Roads, SiteOverlays } from "./Environment";
import { MissionDriver } from "./MissionDriver";
import { DefectMarkers, FlightPath, SelectionOutlines } from "./Overlays";
import { Panels } from "./Panels";

function FollowCamera({ controls }: { controls: React.RefObject<OrbitControlsImpl> }) {
  const follow = useTwinStore((s) => s.followDrone);
  const camera = useThree((s) => s.camera);
  const offset = useRef(new THREE.Vector3(-10, 9, 12));
  useFrame((_, dt) => {
    if (!follow || !controls.current) return;
    const target = new THREE.Vector3(...runtime.pose.position);
    const k = Math.min(1, dt * 2.5);
    controls.current.target.lerp(target, k);
    camera.position.lerp(target.clone().add(offset.current), k);
    controls.current.update();
  });
  return null;
}

function Scene() {
  const twin = useTwinStore((s) => s.twin);
  const panelsById = useTwinStore((s) => s.panels);
  const order = useTwinStore((s) => s.panelOrder);
  const mission = useTwinStore((s) => s.mission);
  const telemetry = useTwinStore((s) => s.telemetry);
  const viewMode = useTwinStore((s) => s.viewMode);
  const select = useTwinStore((s) => s.select);
  const controls = useRef<OrbitControlsImpl>(null);
  const panels = useMemo(() => order.map((id) => panelsById[id]).filter(Boolean), [order, panelsById]);
  const home = twin?.home ?? [0, 0, 0];
  const bounds = useMemo(() => farmBounds(panels, home), [panels, home]);
  const scene = useThree((s) => s.scene);

  useEffect(() => {
    scene.background = new THREE.Color(viewMode === "thermal" ? "#120a2a" : "#0b1220");
    scene.fog = viewMode === "thermal" ? null : new THREE.Fog("#0b1220", 90, 220);
  }, [scene, viewMode]);

  if (!twin) return null;
  const centre = new THREE.Vector3((bounds.minX + bounds.maxX) / 2, 0, (bounds.minZ + bounds.maxZ) / 2);
  const span = Math.max(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ);

  return (
    <>
      <hemisphereLight args={["#dbe7ff", "#6b5b45", 0.9]} />
      <directionalLight position={[20, 40, 25]} intensity={1.8} />
      <ambientLight intensity={0.25} />

      <group onPointerMissed={() => select(null)}>
        <Ground bounds={bounds} />
        <Roads bounds={bounds} home={home} />
        <LandingPad home={home} />
        <Inverters panels={panels} />
        <Panels panels={panels} plantSeed={twin.plant.sim_seed} />
        <SiteOverlays bounds={bounds} panels={panels} rowLabels={twin.layout.row_labels} />
        <SelectionOutlines panels={panelsById} />
        <DefectMarkers panels={panelsById} />
      </group>

      {mission && mission.waypoints.length > 0 && (
        <FlightPath waypoints={mission.waypoints} targetSeq={telemetry?.waypoint_seq ?? mission.current_waypoint_seq} />
      )}
      <Drone />
      <MissionDriver home={home} />
      <CaptureRig />

      <OrbitControls
        ref={controls}
        makeDefault
        target={centre}
        maxPolarAngle={Math.PI / 2.15}
        minDistance={3}
        maxDistance={Math.max(60, span * 3)}
        enableDamping
      />
      <FollowCamera controls={controls} />
    </>
  );
}

/** Interactive 3D digital twin. Rendering is deterministic: no shadows, flat tone mapping. */
export default function TwinScene() {
  const twin = useTwinStore((s) => s.twin);
  const span = twin ? Math.max(twin.layout.panels_per_row * 1.1, twin.layout.rows * 4) : 20;
  return (
    <Canvas
      flat
      dpr={[1, 2]}
      camera={{ position: [-span * 0.6, span * 0.55 + 6, span * 0.8 + 8], fov: 45, near: 0.1, far: 600 }}
      gl={{ antialias: true, preserveDrawingBuffer: false }}
      data-testid="twin-canvas"
    >
      <Scene />
    </Canvas>
  );
}
