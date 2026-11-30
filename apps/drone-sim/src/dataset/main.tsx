// Dataset renderer (dev tool): window.__renderSample(i) renders RGB + simulated thermal captures of a
// deterministic sample with the simulator's own scene, materials and camera, plus YOLO labels.
// Driven headlessly by services/ai/dataset_generator/render_scene.mjs.
import { Canvas, useThree } from "@react-three/fiber";
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import * as THREE from "three";
import { encodePixels } from "@si/twin-core/three/captureImage";
import { farmBounds, Ground, Inverters } from "@si/twin-core/three/Environment";
import { MODULE, PANEL_UPSLOPE } from "@si/twin-core/three/geometry";
import { prepareSceneForCapture, type CapturePass } from "@si/twin-core/three/materials";
import { Panels } from "@si/twin-core/three/Panels";
import { RGB, TEMP, thermalHex } from "@si/twin-core/three/panelTextures";
import { labelsFor } from "./labels";
import { makeSample, type Sample } from "./sampler";

const SIZE = MODULE.captureSizePx;
const PLANT_SEED = 42;

declare global {
  interface Window {
    __datasetReady?: boolean;
    __renderSample?: (seed: number, index: number) => Promise<unknown>;
  }
}

function toJpeg(rgba: Uint8ClampedArray): string {
  const c = document.createElement("canvas");
  c.width = SIZE;
  c.height = SIZE;
  c.getContext("2d")!.putImageData(new ImageData(rgba, SIZE, SIZE), 0, 0);
  return c.toDataURL("image/jpeg", 0.92);
}

function Rig({ sample, onCommit }: { sample: Sample | null; onCommit: React.MutableRefObject<(() => void) | null> }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const sun = useRef<THREE.DirectionalLight>(null);
  const hemi = useRef<THREE.HemisphereLight>(null);
  useEffect(() => {
    if (sample) onCommit.current?.();
  }, [sample, onCommit]);
  useEffect(() => {
    const floatOk = gl.capabilities.isWebGL2 && gl.extensions.has("EXT_color_buffer_float");
    const rt = new THREE.WebGLRenderTarget(SIZE, SIZE, { type: floatOk ? THREE.FloatType : THREE.UnsignedByteType, samples: 4, depthBuffer: true });
    const buffer = floatOk ? new Float32Array(SIZE * SIZE * 4) : new Uint8Array(SIZE * SIZE * 4);
    const camera = new THREE.PerspectiveCamera(MODULE.captureFovDeg, 1, 0.05, 300);
    const pass = (p: CapturePass) => {
      const restore = prepareSceneForCapture(scene, p);
      scene.background = new THREE.Color(p === "rgb" ? RGB.ground : thermalHex(TEMP.ground));
      gl.setRenderTarget(rt);
      gl.clear();
      gl.render(scene, camera);
      gl.readRenderTargetPixels(rt, 0, 0, SIZE, SIZE, buffer);
      gl.setRenderTarget(null);
      restore();
      return toJpeg(encodePixels(buffer, SIZE, SIZE));
    };
    (window as unknown as { __capture: (s: Sample) => unknown }).__capture = (s: Sample) => {
      sun.current?.position.set(...s.light.position);
      if (sun.current) sun.current.intensity = s.light.intensity;
      if (hemi.current) hemi.current.intensity = s.light.hemi;
      camera.position.set(...s.camera.position);
      camera.up.set(...PANEL_UPSLOPE);
      camera.lookAt(new THREE.Vector3(...s.camera.lookAt));
      camera.updateMatrixWorld();
      camera.updateProjectionMatrix();
      return { rgb: pass("rgb"), thermal: pass("thermal"), labels: labelsFor(s.panels, camera, SIZE) };
    };
    window.__datasetReady = true;
    return () => rt.dispose();
  }, [gl, scene]);
  return (
    <>
      <hemisphereLight ref={hemi} args={["#dbe7ff", "#6b5b45", 0.9]} />
      <directionalLight ref={sun} position={[20, 40, 25]} intensity={1.8} />
      <ambientLight intensity={0.25} />
    </>
  );
}

function App() {
  const [sample, setSample] = useState<Sample | null>(null);
  const commit = useRef<(() => void) | null>(null);
  useEffect(() => {
    window.__renderSample = (seed: number, index: number) =>
      new Promise((resolve) => {
        const s = makeSample(seed, index);
        commit.current = () => requestAnimationFrame(() => requestAnimationFrame(() => {
          const shot = (window as unknown as { __capture: (s: Sample) => { labels: unknown } }).__capture(s);
          resolve({ ...shot, defects: s.panels.flatMap((p) => p.sim_condition.defects.map((d) => ({ panel: p.code, type: d.type }))) });
        }));
        setSample(s);
      });
  }, []);
  const panels = sample?.panels ?? makeSample(0, 0).panels;
  return (
    <Canvas flat gl={{ antialias: true }} camera={{ position: [0, 10, 10] }} style={{ width: 320, height: 320 }}>
      <Ground bounds={farmBounds(panels, [0, 0, 8])} />
      <Inverters panels={panels} />
      <Panels panels={panels} plantSeed={PLANT_SEED} />
      <Rig sample={sample} onCommit={commit} />
    </Canvas>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
