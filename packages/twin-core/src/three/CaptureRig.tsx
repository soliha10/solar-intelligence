import { useThree } from "@react-three/fiber";
import { useEffect } from "react";
import * as THREE from "three";
import { registerCapture, type CaptureShot } from "@si/twin-core/drone/runtime";
import { useTwinStore } from "@si/twin-core/store/twinStore";
import type { Waypoint } from "@si/contracts/twin";
import { encodePixels, rgbaToJpeg } from "./captureImage";
import { MODULE, ndcToPixelBbox, PANEL_UPSLOPE, panelCorners } from "./geometry";
import { prepareSceneForCapture, type CapturePass } from "./materials";
import { RGB, TEMP, thermalHex } from "./panelTextures";

const SIZE = MODULE.captureSizePx;

/**
 * Simulated drone camera (spec §3): renders the actual 3D scene from the INSPECT waypoint into an
 * offscreen render target - once with RGB materials, once with simulated thermal materials.
 */
export function CaptureRig() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);

  useEffect(() => {
    const floatOk = gl.capabilities.isWebGL2 && gl.extensions.has("EXT_color_buffer_float");
    const rt = new THREE.WebGLRenderTarget(SIZE, SIZE, {
      type: floatOk ? THREE.FloatType : THREE.UnsignedByteType,
      samples: 4,
      depthBuffer: true,
    });
    const buffer = floatOk ? new Float32Array(SIZE * SIZE * 4) : new Uint8Array(SIZE * SIZE * 4);
    const camera = new THREE.PerspectiveCamera(MODULE.captureFovDeg, 1, 0.05, 300);
    const up = new THREE.Vector3(...PANEL_UPSLOPE);

    const renderPass = async (pass: CapturePass): Promise<Blob> => {
      const restore = prepareSceneForCapture(scene, pass);
      const prevBg = scene.background;
      scene.background = new THREE.Color(pass === "rgb" ? RGB.ground : thermalHex(TEMP.ground));
      const prevTarget = gl.getRenderTarget();
      try {
        gl.setRenderTarget(rt);
        gl.clear();
        gl.render(scene, camera);
        gl.readRenderTargetPixels(rt, 0, 0, SIZE, SIZE, buffer);
      } finally {
        gl.setRenderTarget(prevTarget);
        scene.background = prevBg;
        restore();
      }
      return rgbaToJpeg(encodePixels(buffer, SIZE, SIZE), SIZE, SIZE, 0.92);
    };

    const capture = async (wp: Waypoint): Promise<CaptureShot> => {
      if (!wp.look_at || wp.panel_id === null) throw new Error(`Waypoint ${wp.seq} is not an inspection waypoint`);
      const panel = useTwinStore.getState().panels[wp.panel_id];
      if (!panel) throw new Error(`Unknown panel ${wp.panel_id}`);
      camera.position.set(...wp.position);
      camera.up.copy(up);
      camera.lookAt(new THREE.Vector3(...wp.look_at));
      camera.updateMatrixWorld();
      camera.updateProjectionMatrix();
      const ndc = panelCorners(panel.position).map((c) => {
        const v = new THREE.Vector3(...c).project(camera);
        return [v.x, v.y] as [number, number];
      });
      const panelBbox = ndcToPixelBbox(ndc, SIZE);
      const rgb = await renderPass("rgb");
      const thermal = await renderPass("thermal");
      return {
        rgb,
        thermal,
        panelBbox,
        meta: {
          simulated: true,
          camera_position: wp.position,
          look_at: wp.look_at,
          fov_deg: MODULE.captureFovDeg,
          size_px: SIZE,
          render_target: floatOk ? "float32" : "uint8",
          captured_at: new Date().toISOString(),
        },
      };
    };

    registerCapture(capture);
    return () => {
      registerCapture(null);
      rt.dispose();
    };
  }, [gl, scene]);

  return null;
}
