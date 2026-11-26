import { Camera, Loader2 } from "lucide-react";
import { SeverityBadge } from "@/components/common/badges";
import { EmptyState } from "@/components/common/states";
import { Badge } from "@/components/ui/primitives";
import { useTwinStore, type CaptureFeedItem } from "@/store/twinStore";
import type { CaptureDetection } from "@/types/twin";
import { DEFECT_TYPE_LABEL, SEVERITY_COLOR } from "@/utils/labels";

const SIZE = 640;

function Thumb({ url, label, boxes, panelBbox }: { url: string | null; label: string; boxes: CaptureDetection[]; panelBbox: CaptureFeedItem["panelBbox"] }) {
  return (
    <figure className="relative aspect-square overflow-hidden rounded-md border border-border bg-surface-3">
      {url ? <img src={url} alt={`${label} capture`} className="h-full w-full object-cover" /> : <div className="h-full w-full" />}
      {panelBbox && (
        <div
          className="absolute border border-dashed border-sky-400/60"
          style={{
            left: `${(panelBbox[0] / SIZE) * 100}%`,
            top: `${(panelBbox[1] / SIZE) * 100}%`,
            width: `${((panelBbox[2] - panelBbox[0]) / SIZE) * 100}%`,
            height: `${((panelBbox[3] - panelBbox[1]) / SIZE) * 100}%`,
          }}
        />
      )}
      {boxes.map((b) => (
        <div
          key={b.defect_id}
          className="absolute border-2"
          style={{
            borderColor: SEVERITY_COLOR[b.severity],
            left: `${(b.bbox[0] / SIZE) * 100}%`,
            top: `${(b.bbox[1] / SIZE) * 100}%`,
            width: `${((b.bbox[2] - b.bbox[0]) / SIZE) * 100}%`,
            height: `${((b.bbox[3] - b.bbox[1]) / SIZE) * 100}%`,
          }}
        />
      ))}
      <figcaption className="absolute left-1 top-1 rounded bg-black/60 px-1 text-[9px] font-medium uppercase text-white">{label}</figcaption>
    </figure>
  );
}

function FeedItem({ item }: { item: CaptureFeedItem }) {
  const rgbBoxes = item.detections.filter((d) => d.image_type === "RGB");
  const thermalBoxes = item.detections.filter((d) => d.image_type === "THERMAL");
  return (
    <li className="rounded-lg border border-border p-2.5">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="font-mono text-xs">{item.panelCode}</span>
        {item.status === "uploading" ? (
          <Badge tone="info">
            <Loader2 className="h-3 w-3 animate-spin" /> AI inference{item.attempts > 1 ? ` · retry ${item.attempts - 1}` : ""}
          </Badge>
        ) : item.status === "failed" ? (
          <Badge tone="danger">Failed</Badge>
        ) : item.detections.length ? (
          <Badge tone="warning">{item.detections.length} detection{item.detections.length > 1 ? "s" : ""}</Badge>
        ) : (
          <Badge tone="success">No defect detected</Badge>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Thumb url={item.rgbUrl} label="RGB" boxes={rgbBoxes} panelBbox={item.panelBbox} />
        <Thumb url={item.thermalUrl} label="Thermal (sim.)" boxes={thermalBoxes} panelBbox={item.panelBbox} />
      </div>
      {item.error && <p className="mt-1.5 text-xs text-red-300">{item.error}</p>}
      {item.detections.length > 0 && (
        <ul className="mt-2 space-y-1">
          {item.detections.map((d) => (
            <li key={d.defect_id} className="flex items-center justify-between gap-2 text-xs">
              <span className="truncate">{DEFECT_TYPE_LABEL[d.defect_type]}</span>
              <span className="flex shrink-0 items-center gap-1.5">
                <span className="tabular-nums text-muted">conf. {(d.confidence * 100).toFixed(0)}%</span>
                <SeverityBadge severity={d.severity} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

/** Live feed of frames rendered by the simulated drone camera and the AI results for each. */
export function CaptureFeed() {
  const captures = useTwinStore((s) => s.captures);
  if (!captures.length)
    return (
      <EmptyState
        icon={Camera}
        title="No captures yet"
        description="Start a mission: at every inspection waypoint the drone camera renders an RGB and a simulated thermal frame of the panel."
      />
    );
  return (
    <div>
      <p className="mb-2 text-[11px] text-subtle">
        Frames rendered from the 3D scene (synthetic). Dashed box = projected panel area; coloured boxes = model detections. Confidence is
        model output, not damage severity.
      </p>
      <ul className="space-y-2">
        {captures.map((c) => (
          <FeedItem key={c.waypointId} item={c} />
        ))}
      </ul>
    </div>
  );
}
