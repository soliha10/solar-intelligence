// Dual-pass materials: every scene object that should appear in drone captures stores its
// RGB and THERMAL materials in `userData.materials`. Overlays set `userData.captureHide`.
import * as THREE from "three";
import { drawGround, drawRgbPanel, drawThermalPanel, RGB, TEMP, thermalHex } from "./panelTextures";

export type CapturePass = "rgb" | "thermal";

export interface DualMaterials {
  rgb: THREE.Material;
  thermal: THREE.Material;
}

export function standard(color: string, extra: THREE.MeshStandardMaterialParameters = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.75, metalness: 0.1, ...extra });
}

/** Unlit thermal material: colour is the colormap of a fixed simulated temperature. */
export function thermalSolid(tempC: number) {
  return new THREE.MeshBasicMaterial({ color: thermalHex(tempC), toneMapped: false });
}

export function dual(rgbColor: string, tempC: number, rgbExtra?: THREE.MeshStandardMaterialParameters): DualMaterials {
  return { rgb: standard(rgbColor, rgbExtra), thermal: thermalSolid(tempC) };
}

function canvasTexture(draw: (c: HTMLCanvasElement) => boolean): THREE.Texture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  if (!draw(canvas)) return null;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export function panelTextures(seed: number, defects: Parameters<typeof drawRgbPanel>[2]) {
  return {
    rgb: canvasTexture((c) => drawRgbPanel(c, seed, defects)),
    thermal: canvasTexture((c) => drawThermalPanel(c, seed, defects)),
  };
}

export function panelMaterials(textures: { rgb: THREE.Texture | null; thermal: THREE.Texture | null }): DualMaterials {
  return {
    rgb: new THREE.MeshStandardMaterial({ map: textures.rgb, color: "#ffffff", roughness: 0.55, metalness: 0.15 }),
    thermal: new THREE.MeshBasicMaterial({ map: textures.thermal, color: "#ffffff", toneMapped: false }),
  };
}

export function groundMaterials(repeat: number): DualMaterials {
  const make = (mode: "rgb" | "thermal") => {
    const tex = canvasTexture((c) => drawGround(c, mode));
    if (tex) {
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(repeat, repeat);
    }
    return tex;
  };
  return {
    rgb: new THREE.MeshStandardMaterial({ map: make("rgb"), color: tex0(RGB.ground), roughness: 1 }),
    thermal: new THREE.MeshBasicMaterial({ map: make("thermal"), color: tex0(thermalHex(TEMP.ground)), toneMapped: false }),
  };
}

/** When a texture exists the material colour must be white so the map is not tinted. */
function tex0(fallback: string) {
  return typeof document === "undefined" ? fallback : "#ffffff";
}

/**
 * Swap every object in the scene to the given capture pass. Returns a function restoring the
 * on-screen state. Objects may provide `userData.prepareCapture(pass)` for custom handling.
 */
export function prepareSceneForCapture(scene: THREE.Object3D, pass: CapturePass): () => void {
  const restores: (() => void)[] = [];
  scene.traverse((obj) => {
    const ud = obj.userData as {
      captureHide?: boolean;
      materials?: DualMaterials;
      prepareCapture?: (p: CapturePass) => () => void;
    };
    if (ud.captureHide && obj.visible) {
      obj.visible = false;
      restores.push(() => (obj.visible = true));
    }
    if (ud.prepareCapture) {
      restores.push(ud.prepareCapture(pass));
    } else if (ud.materials && (obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh;
      const prev = mesh.material;
      mesh.material = ud.materials[pass];
      restores.push(() => (mesh.material = prev));
    }
  });
  return () => restores.reverse().forEach((r) => r());
}
