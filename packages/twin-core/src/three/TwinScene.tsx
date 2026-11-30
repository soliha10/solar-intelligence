import { OrbitControls } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { runtime } from "@si/twin-core/drone/runtime";
import { useTwinStore } from "@si/twin-core/store/twinStore";
import { CaptureRig } from "./CaptureRig";
import { Drone } from "./Drone";
import { farmBounds, Ground, Inverters, LandingPad, Roads, SITE_BUILDINGS_WIDTH, SiteBuildings, SiteOverlays } from "./Environment";
import { MissionDriver } from "./MissionDriver";
import { TelemetryFollower } from "./TelemetryFollower";
import { DefectMarkers, FlightPath, SelectionOutlines } from "./Overlays";
import { Panels } from "./Panels";

/** Chase distance the camera eases to when following starts (metres from the drone). */
const FOLLOW_DISTANCE = 18;
/** Smoothing times (s): the horizontal path is followed softly, the altitude changes over each panel
 *  (the drone dips to ~4 m to capture, climbs to ~8 m between panels) only very slowly. */
const SMOOTH_XZ = 0.6;
const SMOOTH_Y = 3.0;

/** Critically damped spring (SmoothDamp): no overshoot, continuous velocity, frame-rate independent. */
function smoothDamp(current: number, target: number, vel: { v: number }, smoothTime: number, dt: number): number {
  const omega = 2 / smoothTime;
  const x = omega * dt;
  const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const change = current - target;
  const temp = (vel.v + omega * change) * dt;
  vel.v = (vel.v - omega * temp) * exp;
  return target + (change + temp) * exp;
}

/**
 * "Follow the drone": a smoothed point chases the drone; the camera and its orbit target move with that
 * point, so the operator can still orbit and zoom (the view angle stays theirs). Starting from far away,
 * the camera first eases in to FOLLOW_DISTANCE.
 */
function FollowCamera({ controls }: { controls: React.RefObject<OrbitControlsImpl> }) {
  const follow = useTwinStore((s) => s.followDrone);
  const camera = useThree((s) => s.camera);
  const approach = useRef(false);
  const focus = useRef<THREE.Vector3 | null>(null);
  const vel = useRef({ x: { v: 0 }, y: { v: 0 }, z: { v: 0 }, d: { v: 0 } });
  useEffect(() => {
    approach.current = follow;
    focus.current = null; // restart from the current orbit target
    vel.current = { x: { v: 0 }, y: { v: 0 }, z: { v: 0 }, d: { v: 0 } };
  }, [follow]);
  useFrame((_, rawDt) => {
    const c = controls.current;
    if (!follow || !c) return;
    const dt = Math.min(rawDt, 0.1); // a hidden tab or a slow frame must not make the camera jump
    const [dx, dy, dz] = runtime.pose.position;
    const f = (focus.current ??= c.target.clone());
    const prev = f.clone();
    const v = vel.current;
    f.set(smoothDamp(f.x, dx, v.x, SMOOTH_XZ, dt), smoothDamp(f.y, dy, v.y, SMOOTH_Y, dt), smoothDamp(f.z, dz, v.z, SMOOTH_XZ, dt));
    const shift = f.clone().sub(prev);
    c.target.add(shift);
    camera.position.add(shift);
    if (approach.current) {
      const dir = camera.position.clone().sub(c.target);
      const d = dir.length();
      const next = smoothDamp(d, FOLLOW_DISTANCE, v.d, 1.0, dt);
      camera.position.copy(c.target).addScaledVector(dir.normalize(), next);
      if (Math.abs(next - FOLLOW_DISTANCE) < 0.2) approach.current = false;
    }
    c.update();
  });
  return null;
}

export type TwinSceneMode = "pilot" | "observer";

function Scene({ mode }: { mode: TwinSceneMode }) {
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

  // Stable reference: OrbitControls re-applies `target` whenever the prop changes, and the scene re-renders
  // on every telemetry/panel update - a fresh Vector3 here would snap the camera back to the plant centre.
  // Frame the panels together with the staffed buildings west of the side road (SiteBuildings).
  const cx = (bounds.minX - SITE_BUILDINGS_WIDTH + bounds.maxX) / 2;
  const cz = (bounds.minZ + bounds.maxZ) / 2;
  const centre = useMemo(() => new THREE.Vector3(cx, 0, cz), [cx, cz]);
  const camera = useThree((s) => s.camera);
  const viewSpan = Math.max(bounds.maxX - bounds.minX + SITE_BUILDINGS_WIDTH, bounds.maxZ - bounds.minZ);
  const framedPlant = useRef<number | null>(null);
  useEffect(() => {
    // Initial overview per plant: the whole site (rows, pad, buildings) from the south-west.
    if (!twin || framedPlant.current === twin.plant.id) return;
    framedPlant.current = twin.plant.id;
    camera.position.set(cx - viewSpan * 0.45, viewSpan * 0.55 + 6, cz + viewSpan * 0.75 + 6);
    camera.lookAt(cx, 0, cz);
  }, [twin, camera, cx, cz, viewSpan]);

  if (!twin) return null;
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
        <SiteBuildings bounds={bounds} />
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
      {mode === "pilot" ? (
        <>
          <MissionDriver home={home} />
          <CaptureRig />
        </>
      ) : (
        <TelemetryFollower home={home} />
      )}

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

/**
 * Interactive 3D digital twin. Rendering is deterministic: no shadows, flat tone mapping.
 * `pilot` (apps/drone-sim) flies the mission and renders captures; `observer` (dashboard) only
 * mirrors the drone from telemetry.
 */
export default function TwinScene({ mode = "pilot" }: { mode?: TwinSceneMode }) {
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
      <Scene mode={mode} />
    </Canvas>
  );
}
