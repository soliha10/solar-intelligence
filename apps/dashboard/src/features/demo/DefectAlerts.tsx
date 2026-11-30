import { ScanSearch, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { SeverityBadge } from "@/components/common/badges";
import type { Severity } from "@si/contracts/api";
import { useT } from "@/i18n";
import { formatNumber } from "@/utils/format";
import { DEFECT_TYPE_LABEL } from "@si/twin-core/utils/labels";
import type { DefectType } from "@si/contracts/api";
import { liveBus } from "./liveBus";

interface Alert {
  id: number;
  plantId: number;
  title: string;
  type: DefectType;
  severity: Severity;
  panel: string;
  demo: boolean;
  confidence: number | null;
}

const SHOW_MS = 9000;

/** New defect -> a card slides in at the bottom right (any page). */
export function DefectAlerts() {
  const t = useT();
  const [alerts, setAlerts] = useState<Alert[]>([]);
  useEffect(
    () =>
      liveBus.subscribe((e, plantId) => {
        if (e.type !== "defect.created") return;
        const d = e.data as unknown as { id: number; title: string; defect_type: DefectType; severity: Severity; panel_code: string; detection_source?: string; confidence_score: number | null };
        const alert: Alert = { id: d.id, plantId, title: d.title, type: d.defect_type, severity: d.severity, panel: d.panel_code, demo: d.detection_source === "DEMO", confidence: d.confidence_score };
        setAlerts((a) => [alert, ...a.filter((x) => x.id !== d.id)].slice(0, 3));
        setTimeout(() => setAlerts((a) => a.filter((x) => x.id !== d.id)), SHOW_MS);
      }),
    [],
  );
  if (!alerts.length) return null;
  return (
    <div className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-[340px] flex-col gap-2" aria-live="polite">
      {alerts.map((a) => (
        <div key={a.id} className="defect-slide pointer-events-auto rounded-lg border border-danger/55 bg-surface-2/95 p-3 shadow-2xl backdrop-blur" role="status">
          <div className="flex items-start gap-2">
            <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-danger/15 text-danger">
              <ScanSearch className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-semibold tracking-wider text-red-400">{t("demo.alert.newDefect")} · {a.demo ? t("demo.alert.demo") : t("demo.alert.ai")}</p>
              <p className="truncate text-sm font-semibold">{DEFECT_TYPE_LABEL[a.type] ?? a.title}</p>
              <p className="mt-0.5 flex items-center gap-2 text-xs text-muted">
                <SeverityBadge severity={a.severity} /> {a.panel}
                {a.confidence != null && <span>{t("demo.alert.confidence", { v: formatNumber(a.confidence, 2) })}</span>}
              </p>
              <Link to={`/defects?plant_id=${a.plantId}`} className="mt-1 inline-block text-xs font-medium text-primary hover:underline">
                {t("demo.alert.open")}
              </Link>
            </div>
            <button className="cursor-pointer rounded p-0.5 text-subtle hover:text-foreground" onClick={() => setAlerts((x) => x.filter((y) => y.id !== a.id))} aria-label={t("demo.close")}>
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
