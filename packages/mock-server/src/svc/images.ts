// Image upload validation and metadata (app/services/images.py): the format is detected from the
// file content, never from the name; size and EXIF GPS / capture time are read from the headers.
import type { ImageType } from "@si/contracts/api";
import { IMAGE_TYPE, INSPECTION_STATUS, INSPECTION_TYPE, label, quoted } from "../catalog";
import type { Ctx } from "../context";
import type { ImageRow, InspectionRow } from "../types";
import { byId, conflict, invalid, nextId, notFound, nowIso, sha256Hex } from "../util";
import { logActivity } from "./twin";

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
const MAX_PIXELS = 80_000_000;

export interface ImageProbe {
  mime: string;
  ext: string;
  width: number | null;
  height: number | null;
  latitude: number | null;
  longitude: number | null;
  captured_at: string | null;
}

/** TIFF structure reader (used for TIFF files and for the EXIF block inside JPEG). */
function readTiff(view: DataView, start: number) {
  const le = view.getUint16(start) === 0x4949;
  const u16 = (o: number) => view.getUint16(start + o, le);
  const u32 = (o: number) => view.getUint32(start + o, le);
  const ifd = (offset: number) => {
    const tags = new Map<number, { type: number; count: number; valueOffset: number }>();
    if (offset <= 0 || start + offset + 2 > view.byteLength) return tags;
    const n = u16(offset);
    for (let i = 0; i < n; i++) {
      const e = offset + 2 + i * 12;
      if (start + e + 12 > view.byteLength) break;
      tags.set(u16(e), { type: u16(e + 2), count: u32(e + 4), valueOffset: e + 8 });
    }
    return tags;
  };
  const value = (t: { type: number; count: number; valueOffset: number } | undefined): number[] | string | null => {
    if (!t) return null;
    const size = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8 }[t.type as 1 | 2 | 3 | 4 | 5];
    if (!size) return null;
    const ptr = size * t.count > 4 ? u32(t.valueOffset) : t.valueOffset;
    if (start + ptr + size * t.count > view.byteLength) return null;
    if (t.type === 2) {
      let s = "";
      for (let i = 0; i < t.count - 1; i++) s += String.fromCharCode(view.getUint8(start + ptr + i));
      return s;
    }
    const out: number[] = [];
    for (let i = 0; i < t.count; i++) {
      const o = ptr + i * size;
      if (t.type === 1) out.push(view.getUint8(start + o));
      else if (t.type === 3) out.push(u16(o));
      else if (t.type === 4) out.push(u32(o));
      else out.push(u32(o) / (u32(o + 4) || 1));
    }
    return out;
  };
  return { ifd0: ifd(u32(4)), ifd, value };
}

function exifMeta(view: DataView, start: number): Pick<ImageProbe, "latitude" | "longitude" | "captured_at"> & { width?: number; height?: number } {
  const meta: Pick<ImageProbe, "latitude" | "longitude" | "captured_at"> & { width?: number; height?: number } = { latitude: null, longitude: null, captured_at: null };
  try {
    const t = readTiff(view, start);
    const num = (v: number[] | string | null) => (Array.isArray(v) ? v[0] : undefined);
    meta.width = num(t.value(t.ifd0.get(256)));
    meta.height = num(t.value(t.ifd0.get(257)));
    const exifPtr = num(t.value(t.ifd0.get(0x8769)));
    const exif = exifPtr ? t.ifd(exifPtr) : new Map();
    const raw = t.value(exif.get(0x9003)) ?? t.value(t.ifd0.get(0x0132));
    if (typeof raw === "string") {
      const m = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(raw.trim());
      if (m) meta.captured_at = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z`;
    }
    const gpsPtr = num(t.value(t.ifd0.get(0x8825)));
    if (gpsPtr) {
      const gps = t.ifd(gpsPtr);
      const dms = (v: number[] | string | null, ref: number[] | string | null) => {
        if (!Array.isArray(v) || v.length < 3) return null;
        const dec = v[0] + v[1] / 60 + v[2] / 3600;
        return ref === "S" || ref === "W" ? -dec : dec;
      };
      const lat = dms(t.value(gps.get(2)), t.value(gps.get(1)));
      const lon = dms(t.value(gps.get(4)), t.value(gps.get(3)));
      if (lat !== null && lon !== null && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
        meta.latitude = Math.round(lat * 1e7) / 1e7;
        meta.longitude = Math.round(lon * 1e7) / 1e7;
      }
    }
  } catch {
    // Malformed EXIF must not break uploads.
  }
  return meta;
}

/** Detect JPEG / PNG / TIFF from the bytes and read size and metadata, or throw a 422. */
export async function probeImage(blob: Blob): Promise<ImageProbe> {
  if (!blob.size) throw invalid("Файл пуст");
  if (blob.size > MAX_UPLOAD_BYTES) throw invalid(`Файл превышает лимит ${MAX_UPLOAD_BYTES / 1024 / 1024} МБ`);
  const buf = await blob.slice(0, Math.min(blob.size, 512 * 1024)).arrayBuffer();
  const v = new DataView(buf);
  const b = new Uint8Array(buf);
  const base = { latitude: null, longitude: null, captured_at: null };
  let probe: ImageProbe | null = null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) {
    probe = { mime: "image/jpeg", ext: "jpg", width: null, height: null, ...base };
    let o = 2;
    while (o + 4 <= b.length) {
      if (b[o] !== 0xff) break;
      const marker = b[o + 1];
      const len = v.getUint16(o + 2);
      if (marker === 0xe1 && String.fromCharCode(...b.slice(o + 4, o + 8)) === "Exif") Object.assign(probe, exifMeta(v, o + 10), { width: null, height: null });
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        probe.height = v.getUint16(o + 5);
        probe.width = v.getUint16(o + 7);
        break;
      }
      o += 2 + len;
    }
  } else if (b[0] === 0x89 && String.fromCharCode(...b.slice(1, 4)) === "PNG") {
    probe = { mime: "image/png", ext: "png", width: v.getUint32(16), height: v.getUint32(20), ...base };
  } else if ((b[0] === 0x49 && b[1] === 0x49 && b[2] === 0x2a) || (b[0] === 0x4d && b[1] === 0x4d && b[3] === 0x2a)) {
    const meta = exifMeta(v, 0);
    probe = { mime: "image/tiff", ext: "tif", ...base, ...meta, width: meta.width ?? null, height: meta.height ?? null };
  }
  if (!probe) throw invalid("Неподдерживаемый тип файла. Допустимы: JPEG, PNG, TIFF");
  if (probe.width !== null && probe.height !== null && probe.width * probe.height > MAX_PIXELS) throw invalid("Слишком большое разрешение изображения");
  return probe;
}

const UPLOADABLE = ["PLANNED", "IN_PROGRESS", "FAILED"];
const ALLOWED_TYPES: Record<string, ImageType[]> = { RGB: ["RGB"], THERMAL: ["THERMAL"], RGB_AND_THERMAL: ["RGB", "THERMAL"] };

const sanitizeName = (name: string | undefined) => {
  const base = (name || "image").replace(/\\/g, "/").split("/").pop() ?? "image";
  // eslint-disable-next-line no-control-regex
  const cleaned = base.replace(/[<>:"|?*\u0000-\u001f]/g, "").trim();
  return (cleaned || "image").slice(0, 200);
};

export function refreshImageCount(ctx: Ctx, inspection: InspectionRow) {
  inspection.total_images = ctx.db.images.filter((m) => m.inspection_id === inspection.id).length;
}

export async function uploadImage(ctx: Ctx, inspection: InspectionRow, file: Blob, name: string | undefined, imageType: ImageType): Promise<ImageRow> {
  if (!UPLOADABLE.includes(inspection.status))
    throw conflict(`Нельзя загружать изображения, пока инспекция в статусе ${quoted(INSPECTION_STATUS, inspection.status)}`);
  if (!ALLOWED_TYPES[inspection.inspection_type].includes(imageType))
    throw invalid(`${label(IMAGE_TYPE, imageType)}-изображения недопустимы для инспекции типа ${quoted(INSPECTION_TYPE, inspection.inspection_type)}`);
  const probe = await probeImage(file);
  const sha256 = await sha256Hex(await file.arrayBuffer());
  const key = `inspections/${inspection.id}/${crypto.randomUUID().replace(/-/g, "")}.${probe.ext}`;
  await ctx.files.put(key, file);
  const image: ImageRow = {
    id: nextId(ctx.db, "images"),
    inspection_id: inspection.id,
    file_key: key,
    original_file_name: sanitizeName(name),
    image_type: imageType,
    mime_type: probe.mime,
    file_size: file.size,
    width: probe.width,
    height: probe.height,
    sha256,
    latitude: probe.latitude,
    longitude: probe.longitude,
    captured_at: probe.captured_at,
    uploaded_by: ctx.userId,
    uploaded_at: nowIso(),
  };
  ctx.db.images.push(image);
  if (inspection.status === "PLANNED") inspection.status = "IN_PROGRESS"; // first upload: field work started
  refreshImageCount(ctx, inspection);
  inspection.updated_at = nowIso();
  logActivity(ctx, "IMAGE", image.id, "uploaded", { inspection_id: inspection.id, image_type: imageType, file: image.original_file_name });
  return image;
}

export async function deleteImage(ctx: Ctx, imageId: number) {
  const image = byId(ctx.db.images, imageId);
  if (!image) throw notFound("Image");
  const inspection = byId(ctx.db.inspections, image.inspection_id)!;
  if (inspection.status === "PROCESSING" || inspection.status === "COMPLETED")
    throw conflict("Изображения обработанной инспекции хранятся как часть её записи и не удаляются");
  ctx.db.images = ctx.db.images.filter((m) => m.id !== imageId);
  for (const d of ctx.db.defects) if (d.image_id === imageId) d.image_id = null;
  refreshImageCount(ctx, inspection);
  logActivity(ctx, "IMAGE", imageId, "deleted", { inspection_id: inspection.id });
  await ctx.files.remove(image.file_key);
}
