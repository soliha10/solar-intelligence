import { FlaskConical } from "lucide-react";
import { StatTile } from "@/components/common/layout-parts";
import { EmptyState } from "@/components/common/states";
import { Card, CardBody, CardHeader, Table, Td, Th, Tr } from "@/components/ui/primitives";
import type { AIModelInfo, ModalityMetrics } from "@/types/twin";
import { formatDateTime } from "@/utils/format";

const pct = (v: number) => `${(v * 100).toFixed(1)}%`;

/** Confusion matrix as a single-hue sequential heatmap; every cell carries its count as text. */
function ConfusionMatrix({ labels, matrix }: { labels: string[]; matrix: number[][] }) {
  const max = Math.max(1, ...matrix.flat());
  return (
    <div className="overflow-x-auto">
      <table className="border-separate border-spacing-0.5 text-xs" aria-label="Confusion matrix (rows: predicted, columns: true)">
        <thead>
          <tr>
            <th className="px-2 py-1 text-left font-normal text-subtle">pred \ true</th>
            {labels.map((l) => (
              <th key={l} className="px-2 py-1 font-medium text-muted">
                {l}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {matrix.map((row, i) => (
            <tr key={labels[i]}>
              <th className="px-2 py-1 text-left font-medium text-muted">{labels[i]}</th>
              {row.map((v, j) => {
                const t = v / max;
                return (
                  <td
                    key={j}
                    className="h-9 min-w-14 rounded-sm text-center tabular-nums"
                    style={{ background: `rgb(34 197 94 / ${0.06 + t * 0.8})`, color: t > 0.55 ? "#04150a" : "#e6ebf2" }}
                    title={`predicted ${labels[i]}, true ${labels[j]}: ${v}`}
                  >
                    {Math.round(v)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-xs text-subtle">Rows = predicted class, columns = ground truth. "background" = missed / spurious detections.</p>
    </div>
  );
}

export function ModelMetricsCard({ title, model, metrics }: { title: string; model?: AIModelInfo; metrics: ModalityMetrics | null | undefined }) {
  return (
    <Card>
      <CardHeader
        title={title}
        description={model ? `${model.name} · v${model.version} · ${model.classes.join(", ")} · imgsz ${model.imgsz}` : "Model not loaded"}
        action={
          <span className="inline-flex items-center gap-1 rounded-full border border-warning/30 bg-warning-soft px-2 py-0.5 text-[11px] font-semibold text-amber-300">
            <FlaskConical className="h-3 w-3" /> SYNTHETIC-TRAINED
          </span>
        }
      />
      <CardBody className="space-y-5">
        {!metrics ? (
          <EmptyState title="No evaluation results" description="Run ai-service/evaluation/evaluate.py to compute metrics on the validation split." />
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <StatTile label="Precision" value={pct(metrics.precision)} />
              <StatTile label="Recall" value={pct(metrics.recall)} />
              <StatTile label="mAP@50" value={pct(metrics.map50)} />
              <StatTile label="mAP@50-95" value={pct(metrics.map50_95)} />
            </div>
            <p className="text-xs text-subtle">
              Computed on {metrics.images} synthetic {metrics.dataset_split} images · {formatDateTime(metrics.evaluated_at)}. These numbers
              describe performance on synthetic data only and say nothing about real-world accuracy.
            </p>
            <Table>
              <thead>
                <tr>
                  <Th>Class</Th>
                  <Th>Instances</Th>
                  <Th>Precision</Th>
                  <Th>Recall</Th>
                  <Th>mAP@50</Th>
                  <Th>mAP@50-95</Th>
                </tr>
              </thead>
              <tbody>
                {metrics.per_class.map((c) => (
                  <Tr key={c.class_name}>
                    <Td className="font-medium">{c.class_name}</Td>
                    <Td className="tabular-nums text-muted">{c.instances ?? "—"}</Td>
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
