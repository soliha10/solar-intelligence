import { FlaskConical } from "lucide-react";
import { StatTile } from "@/components/common/layout-parts";
import { EmptyState } from "@/components/common/states";
import { Card, CardBody, CardHeader, Table, Td, Th, Tr } from "@/components/ui/primitives";
import type { AIModelInfo, ModalityMetrics } from "@si/contracts/twin";
import { useT } from "@/i18n";
import { formatDateTime } from "@/utils/format";
import { aiClassLabel } from "./CaptureViewer";

const pct = (v: number) => `${(v * 100).toFixed(1)}%`;

/** Confusion matrix as a single-hue sequential heatmap; every cell carries its count as text. */
function ConfusionMatrix({ labels, matrix }: { labels: string[]; matrix: number[][] }) {
  const tr = useT();
  const max = Math.max(1, ...matrix.flat());
  return (
    <div className="overflow-x-auto">
      <table className="border-separate border-spacing-0.5 text-xs" aria-label={tr("ai.matrix.aria")}>
        <thead>
          <tr>
            <th className="px-2 py-1 text-left font-normal text-subtle">{tr("ai.matrix.corner")}</th>
            {labels.map((l) => (
              <th key={l} className="px-2 py-1 font-medium text-muted">
                {aiClassLabel(l)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {matrix.map((row, i) => (
            <tr key={labels[i]}>
              <th className="px-2 py-1 text-left font-medium text-muted">{aiClassLabel(labels[i])}</th>
              {row.map((v, j) => {
                const t = v / max;
                return (
                  <td
                    key={j}
                    className="h-9 min-w-14 rounded-sm text-center tabular-nums"
                    style={{ background: `rgb(79 124 255 / ${0.06 + t * 0.8})`, color: t > 0.55 ? "#ffffff" : "#e6ebf2" }}
                    title={tr("ai.matrix.cell", { pred: aiClassLabel(labels[i]), actual: aiClassLabel(labels[j]), v })}
                  >
                    {Math.round(v)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-xs text-subtle">{tr("ai.matrix.note")}</p>
    </div>
  );
}

export function ModelMetricsCard({ title, model, metrics }: { title: string; model?: AIModelInfo; metrics: ModalityMetrics | null | undefined }) {
  const t = useT();
  return (
    <Card>
      <CardHeader
        title={title}
        description={model ? t("ai.metrics.modelDesc", { name: model.name, version: model.version, classes: model.classes.join(", "), imgsz: model.imgsz }) : t("ai.metrics.noModel")}
        action={
          <span className="inline-flex items-center gap-1 rounded-full border border-warning/30 bg-warning-soft px-2 py-0.5 text-[11px] font-semibold text-amber-300">
            <FlaskConical className="h-3 w-3" /> {t("ai.metrics.synthetic")}
          </span>
        }
      />
      <CardBody className="space-y-5">
        {!metrics ? (
          <EmptyState title={t("ai.metrics.noEval")} description={t("ai.metrics.noEvalHint")} />
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <StatTile label="Precision" value={pct(metrics.precision)} />
              <StatTile label="Recall" value={pct(metrics.recall)} />
              <StatTile label="mAP@50" value={pct(metrics.map50)} />
              <StatTile label="mAP@50-95" value={pct(metrics.map50_95)} />
            </div>
            <p className="text-xs text-subtle">
              {t("ai.metrics.note", { images: metrics.images, split: metrics.dataset_split, date: formatDateTime(metrics.evaluated_at) })}
            </p>
            <Table>
              <thead>
                <tr>
                  <Th>{t("ai.metrics.class")}</Th>
                  <Th>{t("ai.metrics.instances")}</Th>
                  <Th>Precision</Th>
                  <Th>Recall</Th>
                  <Th>mAP@50</Th>
                  <Th>mAP@50-95</Th>
                </tr>
              </thead>
              <tbody>
                {metrics.per_class.map((c) => (
                  <Tr key={c.class_name}>
                    <Td className="font-medium">{aiClassLabel(c.class_name)}</Td>
                    <Td className="tabular-nums text-muted">{c.instances ?? "-"}</Td>
                    <Td className="tabular-nums">{pct(c.precision)}</Td>
                    <Td className="tabular-nums">{pct(c.recall)}</Td>
                    <Td className="tabular-nums">{pct(c.map50)}</Td>
                    <Td className="tabular-nums">{pct(c.map50_95)}</Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
            {metrics.confusion_matrix?.labels?.length > 0 && <ConfusionMatrix {...metrics.confusion_matrix} />}
          </>
        )}
      </CardBody>
    </Card>
  );
}
