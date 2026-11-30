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
import type { InspectionDetail, InspectionImage } from "@si/contracts/api";
import { useT } from "@/i18n";
import { formatBytes, formatCoords, formatDateTime } from "@/utils/format";
import { IMAGE_TYPE_LABEL } from "@si/twin-core/utils/labels";

export function ImageGallery({ inspection }: { inspection: InspectionDetail }) {
  const t = useT();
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
      <CardHeader title={t("inspections.gallery.title")} description={t("inspections.gallery.count", { n: list.length })} />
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
            title={t("inspections.gallery.empty")}
            description={t("inspections.gallery.emptyHint")}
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
                    aria-label={t("inspections.gallery.open", { name: img.original_file_name })}
                  >
                    <img src={img.url} alt={img.original_file_name} loading="lazy" className="h-full w-full object-cover transition-transform group-hover:scale-[1.02]" />
                    <span className="absolute left-2 top-2 flex gap-1">
                      <Badge tone={img.image_type === "THERMAL" ? "orange" : "info"}>{IMAGE_TYPE_LABEL[img.image_type]}</Badge>
                      {count > 0 && <Badge tone="danger">{t("inspections.gallery.defects", { n: count })}</Badge>}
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
                          t("inspections.gallery.noGps")
                        )}
                      </p>
                      <p className="text-[11px] text-subtle">{img.captured_at ? formatDateTime(img.captured_at) : t("inspections.gallery.noTime")}</p>
                    </div>
                    {deletable && (
                      <Button variant="ghost" size="icon-sm" onClick={() => setToDelete(img)} aria-label={t("inspections.gallery.delete", { name: img.original_file_name })}>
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

      <Modal open={!!selected} onOpenChange={(o) => !o && setSelected(null)} title={selected?.original_file_name ?? t("inspections.gallery.image")} size="xl">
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
                { label: t("inspections.gallery.type"), value: IMAGE_TYPE_LABEL[selected.image_type] },
                { label: t("inspections.gallery.format"), value: selected.mime_type },
                { label: t("inspections.gallery.size"), value: formatBytes(selected.file_size) },
                { label: t("inspections.gallery.resolution"), value: selected.width && selected.height ? t("inspections.gallery.pixels", { w: selected.width, h: selected.height }) : "-" },
                { label: t("inspections.gallery.gps"), value: formatCoords(selected.latitude, selected.longitude) },
                { label: t("inspections.gallery.captured"), value: formatDateTime(selected.captured_at) },
                { label: t("inspections.gallery.uploaded"), value: formatDateTime(selected.uploaded_at) },
                { label: t("inspections.gallery.linked"), value: annotationsFor(selected.id).map((a) => `#${a.id}`).join(", ") || t("inspections.gallery.none") },
              ]}
            />
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={!!toDelete}
        onOpenChange={(o) => !o && setToDelete(null)}
        title={t("inspections.gallery.deleteTitle")}
        description={
          <>
            <span className="font-medium text-foreground">{toDelete?.original_file_name}</span> {t("inspections.gallery.deleteDesc")}
          </>
        }
        confirmLabel={t("inspections.gallery.deleteConfirm")}
        loading={remove.isPending}
        onConfirm={() => toDelete && remove.mutate(toDelete.id, { onSuccess: () => setToDelete(null) })}
      />
    </Card>
  );
}
