// Pixel helpers for the drone camera capture (render target → JPEG).

/** Linear [0,1] → sRGB byte. */
export function linearToSrgbByte(c: number): number {
  const v = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(Math.max(0, c), 1 / 2.4) - 0.055;
  return Math.max(0, Math.min(255, Math.round(v * 255)));
}

/**
 * Convert render-target pixels (linear, bottom-up rows) to top-down sRGB RGBA bytes.
 * `src` is Float32Array (0..1) or Uint8Array (0..255, linear).
 */
export function encodePixels(src: Float32Array | Uint8Array, width: number, height: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(width * height * 4);
  const isFloat = src instanceof Float32Array;
  for (let y = 0; y < height; y++) {
    const srcRow = (height - 1 - y) * width * 4;
    const dstRow = y * width * 4;
    for (let x = 0; x < width * 4; x += 4) {
      for (let k = 0; k < 3; k++) {
        const v = src[srcRow + x + k];
        out[dstRow + x + k] = linearToSrgbByte(isFloat ? v : v / 255);
      }
      out[dstRow + x + 3] = 255;
    }
  }
  return out;
}

export function rgbaToJpeg(rgba: Uint8ClampedArray, width: number, height: number, quality = 0.92): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return Promise.reject(new Error("2D canvas unavailable"));
  ctx.putImageData(new ImageData(rgba, width, height), 0, 0);
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("JPEG encoding failed"))), "image/jpeg", quality),
  );
}
