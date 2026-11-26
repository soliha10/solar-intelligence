import { useState } from "react";
import type { BoundingBox, DetectionSource, Severity } from "@/types/api";
import { cn } from "@/utils/cn";
import { SEVERITY_COLOR } from "@/utils/labels";

export interface ImageAnnotation {
  id: number;
  severity: Severity;
  box: BoundingBox;
  source: DetectionSource;
}

interface Props {
  src: string;
  alt: string;
  /** Natural image size from metadata; falls back to the loaded image's size. */
  width?: number | null;
  height?: number | null;
  annotations?: ImageAnnotation[];
  className?: string;
}

export function AnnotatedImage({ src, alt, width, height, annotations = [], className }: Props) {
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const w = width ?? natural?.w;
  const h = height ?? natural?.h;
  const hasDemo = annotations.some((a) => a.source === "DEMO");

  if (failed) {
    return (
      <div className={cn("flex h-48 items-center justify-center rounded-md border border-border bg-surface-2 text-sm text-muted", className)}>
        Image could not be loaded (the link may have expired — reopen to refresh).
      </div>
    );
  }

  return (
    <figure className={className}>
      <div className="relative overflow-hidden rounded-md border border-border bg-black">
        <img
          src={src}
          alt={alt}
          className="block h-auto w-full"
          onLoad={(e) => setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
          onError={() => setFailed(true)}
        />
        {w && h
          ? annotations.map((a) => (
              <div
                key={a.id}
                className="pointer-events-none absolute border-2"
                style={{
                  left: `${(a.box.x / w) * 100}%`,
                  top: `${(a.box.y / h) * 100}%`,
                  width: `${(a.box.width / w) * 100}%`,
                  height: `${(a.box.height / h) * 100}%`,
                  borderColor: SEVERITY_COLOR[a.severity],
                  borderStyle: a.source === "DEMO" ? "dashed" : "solid",
                }}
                data-testid={`bbox-${a.id}`}
              >
                <span
                  className="absolute left-0 top-0 px-1 text-[10px] font-semibold text-black"
                  style={{ backgroundColor: SEVERITY_COLOR[a.severity] }}
                >
                  #{a.id}
                </span>
              </div>
            ))
          : null}
      </div>
      {hasDemo && (
        <figcaption className="mt-1.5 text-xs text-subtle">
          Dashed boxes: illustrative placement (demo) — not a model detection.
        </figcaption>
      )}
    </figure>
  );
}
