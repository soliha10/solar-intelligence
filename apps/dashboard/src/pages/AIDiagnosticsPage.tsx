import { BrainCircuit, Image as ImageIcon, ServerCrash } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Pagination, PageHeader } from "@/components/common/layout-parts";
import { DemoNotice, EmptyState, ErrorState } from "@/components/common/states";
import { Badge, Card, CardBody, CardHeader, Skeleton, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/primitives";
import { Select } from "@/components/ui/select";
import { CaptureViewer, aiClassLabel } from "@/features/ai/CaptureViewer";
import { ModelMetricsCard } from "@/features/ai/ModelMetrics";
import { useAiMetrics, useAiModels, useAiStatus, useCaptures, useMissions } from "@/hooks/missionQueries";
import type { ImageType } from "@si/contracts/api";
import { formatDateTime, formatNumber } from "@/utils/format";
import { useT } from "@/i18n";

const PAGE_SIZE = 12;

function CaptureGrid({ imageType, missionId }: { imageType: ImageType; missionId: string }) {
  const t = useT();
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
        {t("page.ai.onlyWithDetections")}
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
        <EmptyState icon={ImageIcon} title={t("page.ai.empty.title")} description={t("page.ai.empty.description")} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
            {data.items.map((c) => (
              <figure key={c.id} className="space-y-1.5">
                <CaptureViewer capture={c} />
                <figcaption className="text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-foreground">{c.panel_code}</span>
                    <Badge tone={c.status === "FAILED" ? "danger" : "neutral"}>{c.status === "FAILED" ? t("page.ai.captureFailed") : t("page.ai.onPanel", { n: c.detections.filter((d) => d.kept).length })}</Badge>
                  </div>
                  <div className="text-subtle">
                    {c.model_name ?? "-"} · {c.inference_ms ? t("page.ai.ms", { n: Math.round(c.inference_ms) }) : "-"} · {formatDateTime(c.created_at)}
                  </div>
                  {c.detections.map((d, i) => (
                    <div key={i} className={d.kept ? "text-muted" : "text-subtle line-through"}>
                      {aiClassLabel(d.class_name)} · {t("page.ai.confidence", { value: formatNumber(d.confidence, 2) })}
                      {d.defect_id ? " · " + t("page.ai.defectRef", { id: d.defect_id }) : !d.kept ? " " + t("page.ai.neighbourPanel") : ""}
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
  const t = useT();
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
        title={t("nav.ai")}
        description={t("page.ai.description")}
        actions={
          status.data && (
            <Badge tone={status.data.reachable ? "success" : "danger"}>
              {status.data.reachable ? <BrainCircuit className="h-3 w-3" /> : <ServerCrash className="h-3 w-3" />}
              {status.data.simulated ? t("page.ai.serviceSimulated") : status.data.reachable ? t("page.ai.serviceOnline") : t("page.ai.serviceOffline")}
            </Badge>
          )
        }
      />
      <DemoNotice className="mb-5">
        <span className="font-semibold text-amber-300">{t("page.ai.synthetic.title")}</span> {t("page.ai.synthetic.body")}
      </DemoNotice>
      {status.data?.simulated && (
        <DemoNotice className="mb-5">
          <span className="font-semibold text-amber-300">{t("page.ai.browser.title")}</span> {t("page.ai.browser.body")}
        </DemoNotice>
      )}
      {status.data && !status.data.reachable && (
        <Card className="mb-5">
          <CardBody className="text-sm text-muted">
            {t("page.ai.unreachable", { detail: status.data.detail ?? "" })}{" "}
            <code className="font-mono text-foreground">cd ai-service && .venv/bin/uvicorn inference.app:app --port 8100</code>.
          </CardBody>
        </Card>
      )}

      <Card className="mb-5">
        <CardHeader
          title={t("page.ai.captures.title")}
          description={t("page.ai.captures.description")}
          action={
            <Select
              className="w-64"
              aria-label={t("page.missions.col.mission")}
              value={missionId}
              onValueChange={setMissionId}
              allowAll={t("page.ai.allMissions")}
              options={(missions.data?.items ?? []).map((m) => ({ value: String(m.id), label: `${m.code} - ${m.plant_name}` }))}
            />
          }
        />
        <CardBody>
          <Tabs defaultValue="RGB">
            <TabsList>
              <TabsTrigger value="RGB">RGB</TabsTrigger>
              <TabsTrigger value="THERMAL">{t("page.ai.tabThermal")}</TabsTrigger>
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
            <ModelMetricsCard title={t("page.ai.model.rgb")} model={rgbModel} metrics={metrics.data?.rgb} />
            <ModelMetricsCard title={t("page.ai.model.thermal")} model={thermalModel} metrics={metrics.data?.thermal} />
          </>
        )}
      </div>
      <p className="mt-4 text-xs text-subtle">
        {t("page.ai.severityNote")}{" "}
        <Link to="/defects" className="text-primary hover:underline">
          {t("page.ai.severityNoteLink")}
        </Link>
        .
      </p>
    </>
  );
}
