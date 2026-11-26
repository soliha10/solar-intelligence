import { Images, MapPin, Trash2 } from "lucide-react";
import { useState } from "react";
import { DetailList } from "@/components/common/layout-parts";
import { EmptyState, ErrorState } from "@/components/common/states";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, Modal } from "@/components/ui/dialog";
import { Badge, Card, CardBody, CardHeader, Skeleton } from "@/components/ui/primitives";
import { AnnotatedImage } from "@/features/defects/AnnotatedImage";
import { useAuth } from "@/features/auth/AuthContext";
import { useDefects, useDeleteImage, useInspectionImages } from "@/hooks/queries";
import type { InspectionDetail, InspectionImage } from "@/types/api";
import { formatBytes, formatCoords, formatDateTime } from "@/utils/format";
import { IMAGE_TYPE_LABEL } from "@/utils/labels";

export function ImageGallery({ inspection }: { inspection: InspectionDetail }) {
  const { can } = useAuth();
  const images = useInspectionImages(inspection.id);
  const defects = useDefects({ inspection_id: inspection.id, page_size: 100 });
  const remove = useDeleteImage();
  const [selected, setSelected] = useState<InspectionImage | null>(null);
  const [toDelete, setToDelete] = useState<InspectionImage | null>(null);
  const deletable = can("image:upload") && inspection.status !== "PROCESSING" && inspection.status !== "COMPLETED";

  const annotationsFor = (imageId: number) =>
    (defects.data?.items ?? [])
      .filter((d) => d.image_id === imageId && d.bounding_box)
      .map((d) => ({ id: d.id, severity: d.severity, box: d.bounding_box!, source: d.detection_source }));

  const list = images.data ?? [];

  return (
    <Card>
      <CardHeader title="Uploaded images" description={`${list.length} image${list.length === 1 ? "" : "s"}`} />
      <CardBody>
        {images.isLoading ? (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="aspect-[4/3]" />
            ))}
          </div>
        ) : images.isError ? (
          <ErrorState error={images.error} onRetry={() => images.refetch()} />
        ) : list.length === 0 ? (
          <EmptyState
            icon={Images}
            title="No images uploaded"
            description="Upload RGB and/or thermal drone images to run diagnostics on this inspection."
          />
        ) : (
          <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
            {list.map((img) => {
              const count = annotationsFor(img.id).length;
              return (
                <li key={img.id} className="group overflow-hidden rounded-md border border-border bg-surface-2">
                  <button
                    type="button"
                    className="relative block aspect-[4/3] w-full overflow-hidden bg-black cursor-pointer"
                    onClick={() => setSelected(img)}
                    aria-label={`Open ${img.original_file_name}`}
                  >
                    <img src={img.url} alt={img.original_file_name} loading="lazy" className="h-full w-full object-cover transition-transform group-hover:scale-[1.02]" />
                    <span className="absolute left-2 top-2 flex gap-1">
                      <Badge tone={img.image_type === "THERMAL" ? "orange" : "info"}>{IMAGE_TYPE_LABEL[img.image_type]}</Badge>
                      {count > 0 && <Badge tone="danger">{count} defect{count > 1 ? "s" : ""}</Badge>}
                    </span>
                  </button>
                  <div className="flex items-start justify-between gap-2 p-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium" title={img.original_file_name}>
                        {img.original_file_name}
                      </p>
                      <p className="mt-0.5 flex items-center gap-1 text-[11px] text-subtle">
                        {formatBytes(img.file_size)} ·
                        {img.latitude !== null ? (
                          <>
                            <MapPin className="h-3 w-3" /> GPS
                          </>
                        ) : (
                          " No GPS"
                        )}
                      </p>
                      <p className="text-[11px] text-subtle">{img.captured_at ? formatDateTime(img.captured_at) : "Capture time unknown"}</p>
                    </div>
                    {deletable && (
                      <Button variant="ghost" size="icon-sm" onClick={() => setToDelete(img)} aria-label={`Delete ${img.original_file_name}`}>
                        <Trash2 />
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </CardBody>

      <Modal open={!!selected} onOpenChange={(o) => !o && setSelected(null)} title={selected?.original_file_name ?? "Image"} size="xl">
        {selected && (
          <div className="space-y-4">
            <AnnotatedImage
              src={selected.url}
              alt={selected.original_file_name}
              width={selected.width}
              height={selected.height}
              annotations={annotationsFor(selected.id)}
            />
            <DetailList
              items={[
                { label: "Image type", value: IMAGE_TYPE_LABEL[selected.image_type] },
                { label: "Format", value: selected.mime_type },
                { label: "File size", value: formatBytes(selected.file_size) },
                { label: "Resolution", value: selected.width && selected.height ? `${selected.width} × ${selected.height} px` : "—" },
                { label: "GPS coordinates", value: formatCoords(selected.latitude, selected.longitude) },
                { label: "Captured", value: formatDateTime(selected.captured_at) },
                { label: "Uploaded", value: formatDateTime(selected.uploaded_at) },
                { label: "Linked defects", value: annotationsFor(selected.id).map((a) => `#${a.id}`).join(", ") || "None" },
              ]}
            />
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={!!toDelete}
        onOpenChange={(o) => !o && setToDelete(null)}
        title="Delete image?"
        description={
          <>
            <span className="font-medium text-foreground">{toDelete?.original_file_name}</span> will be removed from this inspection.
            This cannot be undone.
          </>
        }
        confirmLabel="Delete image"
        loading={remove.isPending}
        onConfirm={() => toDelete && remove.mutate(toDelete.id, { onSuccess: () => setToDelete(null) })}
      />
    </Card>
  );
}
