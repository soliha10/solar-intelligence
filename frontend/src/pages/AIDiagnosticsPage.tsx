import { BrainCircuit, Image as ImageIcon, ServerCrash } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Pagination, PageHeader } from "@/components/common/layout-parts";
import { DemoNotice, EmptyState, ErrorState } from "@/components/common/states";
import { Badge, Card, CardBody, CardHeader, Skeleton, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/primitives";
import { Select } from "@/components/ui/select";
import { CaptureViewer } from "@/features/ai/CaptureViewer";
import { ModelMetricsCard } from "@/features/ai/ModelMetrics";
import { useAiMetrics, useAiModels, useAiStatus, useCaptures, useMissions } from "@/hooks/missionQueries";
import type { ImageType } from "@/types/api";
import { formatDateTime } from "@/utils/format";

const PAGE_SIZE = 12;

function CaptureGrid({ imageType, missionId }: { imageType: ImageType; missionId: string }) {
  const [page, setPage] = useState(1);
  const [onlyDetections, setOnlyDetections] = useState(true);
  const { data, isLoading, error, refetch } = useCaptures({
    image_type: imageType,
    mission_id: missionId || undefined,
    with_detections: onlyDetections || undefined,
    page,
    page_size: PAGE_SIZE,
  });
  return (
    <div>
      <label className="mb-3 flex items-center gap-2 text-sm text-muted">
        <input type="checkbox" className="accent-primary" checked={onlyDetections} onChange={(e) => (setOnlyDetections(e.target.checked), setPage(1))} />
        Only captures with detections
      </label>
      {isLoading ? (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} className="aspect-square" />
          ))}
        </div>
      ) : error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : !data?.items.length ? (
        <EmptyState icon={ImageIcon} title="No captures yet" description="Captures appear here when the simulated drone inspects panels during a mission." />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
            {data.items.map((c) => (
              <figure key={c.id} className="space-y-1.5">
                <CaptureViewer capture={c} />
                <figcaption className="text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-foreground">{c.panel_code}</span>
                    <Badge tone={c.status === "FAILED" ? "danger" : "neutral"}>{c.status === "FAILED" ? "Failed" : `${c.detections.filter((d) => d.kept).length} on panel`}</Badge>
                  </div>
                  <div className="text-subtle">
                    {c.model_name ?? "—"} · {c.inference_ms ? `${Math.round(c.inference_ms)} ms` : "—"} · {formatDateTime(c.created_at)}
                  </div>
                  {c.detections.map((d, i) => (
                    <div key={i} className={d.kept ? "text-muted" : "text-subtle line-through"}>
                      {d.class_name} · conf {d.confidence.toFixed(2)}
                      {d.defect_id ? " · defect #" + d.defect_id : !d.kept ? " (neighbour panel)" : ""}
                    </div>
                  ))}
                </figcaption>
              </figure>
            ))}
          </div>
          <Pagination page={page} pageSize={PAGE_SIZE} total={data.total} onPage={setPage} />
        </>
      )}
    </div>
  );
}

export default function AIDiagnosticsPage() {
  const status = useAiStatus();
  const models = useAiModels();
  const metrics = useAiMetrics();
  const missions = useMissions({ page_size: 50 });
  const [missionId, setMissionId] = useState("");
  const rgbModel = models.data?.find((m) => m.modality === "rgb");
  const thermalModel = models.data?.find((m) => m.modality === "thermal");

  return (
    <>
      <PageHeader
        title="AI Diagnostics"
        description="Drone captures analysed by the independent inference service. RGB and thermal pipelines use separate models."
        actions={
          status.data && (
            <Badge tone={status.data.reachable ? "success" : "danger"}>
              {status.data.reachable ? <BrainCircuit className="h-3 w-3" /> : <ServerCrash className="h-3 w-3" />}
              AI service {status.data.reachable ? "online" : "offline"}
            </Badge>
          )
        }
      />
      <DemoNotice className="mb-5">
        <span className="font-semibold text-amber-300">Synthetic data only.</span> Models were trained and evaluated exclusively on procedurally
        generated images, and captures are renders of the simulated digital twin. Thermal colours map simulated temperatures, not radiometric
        measurements. Real-world validation is required before any operational use.
      </DemoNotice>
      {status.data && !status.data.reachable && (
        <Card className="mb-5">
          <CardBody className="text-sm text-muted">
            The AI inference service is not reachable ({status.data.detail}). Start it with{" "}
            <code className="font-mono text-foreground">cd ai-service && .venv/bin/uvicorn inference.app:app --port 8100</code>.
          </CardBody>
        </Card>
      )}

      <Card className="mb-5">
        <CardHeader
          title="Captured images"
          description="Dashed rectangle: target panel. Faded boxes lie on neighbouring panels and are not attributed."
          action={
            <Select
              className="w-64"
              aria-label="Mission"
              value={missionId}
              onValueChange={setMissionId}
              allowAll="All missions"
              options={(missions.data?.items ?? []).map((m) => ({ value: String(m.id), label: `${m.code} — ${m.plant_name}` }))}
            />
          }
        />
        <CardBody>
          <Tabs defaultValue="RGB">
            <TabsList>
              <TabsTrigger value="RGB">RGB</TabsTrigger>
              <TabsTrigger value="THERMAL">Thermal (simulated)</TabsTrigger>
            </TabsList>
            <TabsContent value="RGB">
              <CaptureGrid imageType="RGB" missionId={missionId} />
            </TabsContent>
            <TabsContent value="THERMAL">
              <CaptureGrid imageType="THERMAL" missionId={missionId} />
            </TabsContent>
          </Tabs>
        </CardBody>
      </Card>

      <div className="grid gap-5 xl:grid-cols-2">
        {metrics.error ? (
          <Card className="xl:col-span-2">
            <ErrorState error={metrics.error} onRetry={() => metrics.refetch()} />
          </Card>
        ) : (
          <>
            <ModelMetricsCard title="RGB defect detector" model={rgbModel} metrics={metrics.data?.rgb} />
            <ModelMetricsCard title="Thermal hotspot detector" model={thermalModel} metrics={metrics.data?.thermal} />
          </>
        )}
      </div>
      <p className="mt-4 text-xs text-subtle">
        Severity is assigned by documented rules (class + panel area fraction / simulated ΔT), independent of model confidence — see{" "}
        <Link to="/defects" className="text-primary hover:underline">
          defects
        </Link>
        .
      </p>
    </>
  );
}
