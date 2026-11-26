import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, ImagePlus, Loader2, Lock, UploadCloud, X, XCircle } from "lucide-react";
import { useEffect, useRef, useState, type DragEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/primitives";
import { Select } from "@/components/ui/select";
import { inspectionsApi } from "@/services/api";
import { apiErrorMessage } from "@/services/http";
import type { ImageType, InspectionDetail, InspectionType } from "@/types/api";
import { cn } from "@/utils/cn";
import { formatBytes } from "@/utils/format";
import { IMAGE_TYPE_LABEL } from "@/utils/labels";

export const MAX_FILE_BYTES = 25 * 1024 * 1024;
export const MAX_FILES = 20;
const ALLOWED_MIME = ["image/jpeg", "image/png", "image/tiff"];
const ALLOWED_EXT = ["jpg", "jpeg", "png", "tif", "tiff"];

const ALLOWED_TYPES: Record<InspectionType, ImageType[]> = {
  RGB: ["RGB"],
  THERMAL: ["THERMAL"],
  RGB_AND_THERMAL: ["RGB", "THERMAL"],
};

type ItemStatus = "queued" | "uploading" | "done" | "error";

interface QueueItem {
  key: string;
  file: File;
  preview: string | null;
  status: ItemStatus;
  progress: number;
  error?: string;
}

/** Client-side pre-check; the server re-validates by file content. */
export function validateFile(file: File): string | null {
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (!ALLOWED_EXT.includes(ext) || (file.type && !ALLOWED_MIME.includes(file.type))) {
    return "Unsupported file type. Allowed: JPEG, PNG, TIFF";
  }
  if (file.size === 0) return "File is empty";
  if (file.size > MAX_FILE_BYTES) return `File exceeds the ${MAX_FILE_BYTES / 1024 / 1024} MB limit`;
  return null;
}

let seq = 0;

export function ImageUploader({ inspection }: { inspection: InspectionDetail }) {
  const qc = useQueryClient();
  const allowed = ALLOWED_TYPES[inspection.inspection_type];
  const [imageType, setImageType] = useState<ImageType>(allowed[0]);
  const [items, setItems] = useState<QueueItem[]>([]);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const itemsRef = useRef(items);
  itemsRef.current = items;

  const locked = inspection.status === "PROCESSING" || inspection.status === "COMPLETED";

  useEffect(() => {
    if (!allowed.includes(imageType)) setImageType(allowed[0]);
  }, [allowed, imageType]);

  // Revoke object URLs when the component unmounts.
  useEffect(
    () => () => {
      itemsRef.current.forEach((i) => i.preview && URL.revokeObjectURL(i.preview));
    },
    [],
  );

  const update = (key: string, patch: Partial<QueueItem>) =>
    setItems((list) => list.map((i) => (i.key === key ? { ...i, ...patch } : i)));

  const addFiles = (files: FileList | File[]) => {
    const incoming = Array.from(files);
    const pending = items.filter((i) => i.status === "queued").length;
    const room = MAX_FILES - pending;
    if (incoming.length > room) toast.error(`At most ${MAX_FILES} files can be queued at once`);
    const next: QueueItem[] = incoming.slice(0, Math.max(0, room)).map((file) => {
      const error = validateFile(file);
      return {
        key: `f${++seq}`,
        file,
        preview: error ? null : URL.createObjectURL(file),
        status: error ? "error" : "queued",
        progress: 0,
        error: error ?? undefined,
      };
    });
    setItems((list) => [...list, ...next]);
  };

  const remove = (key: string) =>
    setItems((list) => {
      const item = list.find((i) => i.key === key);
      if (item?.preview) URL.revokeObjectURL(item.preview);
      return list.filter((i) => i.key !== key);
    });

  const clearFinished = () =>
    setItems((list) => {
      list.filter((i) => i.status === "done" || i.status === "error").forEach((i) => i.preview && URL.revokeObjectURL(i.preview));
      return list.filter((i) => i.status === "queued" || i.status === "uploading");
    });

  const uploadAll = async () => {
    const queue = items.filter((i) => i.status === "queued");
    if (!queue.length) return;
    setUploading(true);
    let ok = 0;
    for (const item of queue) {
      update(item.key, { status: "uploading", progress: 0 });
      try {
        await inspectionsApi.uploadImage(inspection.id, item.file, imageType, (pct) => update(item.key, { progress: pct }));
        update(item.key, { status: "done", progress: 100 });
        ok += 1;
      } catch (e) {
        update(item.key, { status: "error", error: apiErrorMessage(e, "Upload failed") });
      }
    }
    setUploading(false);
    if (ok) toast.success(`${ok} image${ok > 1 ? "s" : ""} uploaded`);
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["inspections"] }),
      qc.invalidateQueries({ queryKey: ["dashboard"] }),
    ]);
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (!locked && e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
  };

  const queued = items.filter((i) => i.status === "queued").length;
  const finished = items.some((i) => i.status === "done" || i.status === "error");

  return (
    <Card>
      <CardHeader
        title="Upload images"
        description="Drone RGB and/or thermal images. JPEG, PNG or TIFF, up to 25 MB each. GPS is read from EXIF metadata when present."
      />
      <CardBody className="space-y-4">
        {locked ? (
          <div className="flex items-center gap-2 rounded-md border border-border bg-surface-2 px-3 py-2.5 text-sm text-muted">
            <Lock className="h-4 w-4" aria-hidden />
            {inspection.status === "PROCESSING"
              ? "Uploads are paused while diagnostics are running."
              : "This inspection is completed. Its images are kept as part of the inspection record."}
          </div>
        ) : (
          <>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <span className="text-xs font-medium text-muted">Image type</span>
              <Select
                className="sm:w-44"
                aria-label="Image type"
                value={imageType}
                onValueChange={(v) => setImageType(v as ImageType)}
                options={allowed.map((t) => ({ value: t, label: IMAGE_TYPE_LABEL[t] }))}
                disabled={allowed.length === 1 || uploading}
              />
              {allowed.length === 1 && (
                <span className="text-xs text-subtle">Only {IMAGE_TYPE_LABEL[allowed[0]]} images for this inspection type.</span>
              )}
            </div>
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
              className={cn(
                "flex flex-col items-center justify-center rounded-lg border-2 border-dashed px-6 py-8 text-center transition-colors",
                dragging ? "border-primary bg-primary-soft" : "border-border-strong bg-surface-2/50",
              )}
            >
              <UploadCloud className="mb-2 h-7 w-7 text-muted" aria-hidden />
              <p className="text-sm">Drag & drop images here</p>
              <p className="mt-0.5 text-xs text-subtle">Up to {MAX_FILES} files per batch</p>
              <Button variant="outline" size="sm" className="mt-3" onClick={() => inputRef.current?.click()} disabled={uploading}>
                <ImagePlus /> Choose files
              </Button>
              <input
                ref={inputRef}
                type="file"
                multiple
                accept=".jpg,.jpeg,.png,.tif,.tiff,image/jpeg,image/png,image/tiff"
                className="sr-only"
                data-testid="image-file-input"
                aria-label="Choose image files"
                onChange={(e) => {
                  if (e.target.files) addFiles(e.target.files);
                  e.target.value = "";
                }}
              />
            </div>
          </>
        )}

        {items.length > 0 && (
          <ul className="space-y-2" aria-label="Upload queue">
            {items.map((i) => (
              <li key={i.key} className="flex items-center gap-3 rounded-md border border-border bg-surface-2 p-2">
                <div className="h-12 w-16 shrink-0 overflow-hidden rounded bg-surface-3">
                  {i.preview ? (
                    <img src={i.preview} alt={`Preview of ${i.file.name}`} className="h-full w-full object-cover" />
                  ) : (
                    <div className="flex h-full items-center justify-center">
                      <XCircle className="h-4 w-4 text-danger" aria-hidden />
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-sm">{i.file.name}</p>
                    <span className="shrink-0 text-xs text-subtle">{formatBytes(i.file.size)}</span>
                  </div>
                  {i.status === "error" ? (
                    <p className="mt-0.5 text-xs text-danger" role="alert">
                      {i.error}
                    </p>
                  ) : (
                    <div className="mt-1.5 flex items-center gap-2">
                      <div
                        className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-3"
                        role="progressbar"
                        aria-valuenow={i.progress}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-label={`Upload progress for ${i.file.name}`}
                      >
                        <div
                          className={cn("h-full transition-all", i.status === "done" ? "bg-primary" : "bg-info")}
                          style={{ width: `${i.progress}%` }}
                        />
                      </div>
                      <span className="w-16 text-right text-[11px] text-subtle">
                        {i.status === "queued" ? "Queued" : i.status === "uploading" ? `${i.progress}%` : "Uploaded"}
                      </span>
                    </div>
                  )}
                </div>
                {i.status === "uploading" ? (
                  <Loader2 className="h-4 w-4 animate-spin text-info" aria-label="Uploading" />
                ) : i.status === "done" ? (
                  <CheckCircle2 className="h-4 w-4 text-primary" aria-label="Uploaded" />
                ) : (
                  <Button variant="ghost" size="icon-sm" onClick={() => remove(i.key)} aria-label={`Remove ${i.file.name}`}>
                    <X />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}

        {!locked && (queued > 0 || finished) && (
          <div className="flex justify-end gap-2">
            {finished && (
              <Button variant="ghost" size="sm" onClick={clearFinished} disabled={uploading}>
                Clear finished
              </Button>
            )}
            {queued > 0 && (
              <Button size="sm" onClick={uploadAll} loading={uploading}>
                {!uploading && <UploadCloud />}
                Upload {queued} {IMAGE_TYPE_LABEL[imageType]} image{queued > 1 ? "s" : ""}
              </Button>
            )}
          </div>
        )}
      </CardBody>
    </Card>
  );
}
