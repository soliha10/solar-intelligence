import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Circle, Loader2, Plane, ScanSearch } from "lucide-react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/features/auth/AuthContext";
import { useT } from "@/i18n";
import { defectsApi } from "@/services/api";
import { cn } from "@/utils/cn";
import { formatDateTime } from "@/utils/format";
import { apiErrorMessage } from "@si/twin-core/services/http";
import type { DefectDetail } from "@si/contracts/api";

/**
 * Storyboard scenario 3: the work order is done, the drone re-surveys the panel, before/after are compared
 * and only the re-inspection result confirms the fix (never the work order alone).
 */
export function RepairControl({ defect }: { defect: DefectDetail }) {
  const t = useT();
  const { can } = useAuth();
  const qc = useQueryClient();
  const repair = defect.repair;
  const reinspect = useMutation({
    mutationFn: () => defectsApi.reinspect(defect.id),
    onSuccess: (m) => {
      toast.success(t("defects.repair.sent", { code: m.code }));
      ["defects", "missions"].forEach((k) => void qc.invalidateQueries({ queryKey: [k] }));
    },
    onError: (e) => toast.error(apiErrorMessage(e)),
  });
  if (!repair) return null;

  const worked = ["IN_REPAIR", "UNDER_REVIEW", "RESOLVED"].includes(defect.status) || defect.tasks.some((x) => x.status === "IN_PROGRESS" || x.status === "COMPLETED");
  const confirmed = repair.result === "CLEARED";
  const checking = defect.status === "UNDER_REVIEW" || !!repair.result;
  const steps = [
    { key: "detected", done: true, active: false },
    { key: "work", done: worked, active: !worked },
    { key: "check", done: confirmed || repair.result === "PERSISTS", active: worked && !repair.result },
    { key: "confirmed", done: confirmed, active: false },
  ] as const;
  const note =
    repair.result === "CLEARED"
      ? t("defects.repair.cleared", { code: repair.mission_code ?? "" })
      : repair.result === "PERSISTS"
        ? t("defects.repair.persists", { code: repair.mission_code ?? "" })
        : defect.status === "UNDER_REVIEW"
          ? t("defects.repair.awaiting")
          : t("defects.repair.open");

  return (
    <section
      className={cn("rounded-lg border p-3", confirmed ? "border-success/45 bg-success-soft" : repair.result === "PERSISTS" ? "border-danger/45 bg-danger-soft" : "border-border bg-surface-2")}
      aria-label={t("defects.repair.title")}
      data-testid="repair-control"
      data-result={repair.result ?? undefined}
    >
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-subtle">{t("defects.repair.title")}</h4>
        <div className="ml-auto flex gap-2">
          {defect.plant_id && repair.panel_id && (
            <Button asChild size="sm" variant="ghost">
              <Link to={`/plants/${defect.plant_id}/twin`}>
                <ScanSearch /> {t("defects.repair.openTwin")}
              </Link>
            </Button>
          )}
          {repair.can_reinspect && can("mission:run") && (
            <Button size="sm" onClick={() => reinspect.mutate()} disabled={reinspect.isPending || !checking && !worked}>
              {reinspect.isPending ? <Loader2 className="animate-spin" /> : <Plane />} {t("defects.repair.reinspect")}
            </Button>
          )}
        </div>
      </div>
      <ol className="mb-3 grid grid-cols-4 gap-2 text-xs" data-testid="repair-steps">
        {steps.map((s) => (
          <li key={s.key} className={cn("flex items-center gap-1.5", s.done ? "text-foreground" : s.active ? "text-primary" : "text-subtle")}>
            {s.done ? <CheckCircle2 className={cn("h-4 w-4 shrink-0", s.key === "confirmed" || confirmed ? "text-success" : "text-primary")} /> : <Circle className="h-4 w-4 shrink-0" />}
            {t(`defects.repair.step.${s.key}`)}
          </li>
        ))}
      </ol>
      <div className="grid gap-3 sm:grid-cols-2">
        {([["before", repair.before_url], ["after", repair.after_url]] as const).map(([kind, url]) => (
          <figure key={kind} className="overflow-hidden rounded-md border border-border bg-background">
            {url ? (
              <img src={url} alt={t(`defects.repair.${kind}`)} className="aspect-square w-full object-cover" />
            ) : (
              <div className="flex aspect-square items-center justify-center p-4 text-center text-xs text-muted">
                {kind === "before" ? t("defects.repair.noBefore") : t("defects.repair.noAfter")}
              </div>
            )}
            <figcaption className="flex justify-between border-t border-border px-2 py-1 text-[11px] text-muted">
              <span className="font-medium text-foreground">{t(`defects.repair.${kind}`)}</span>
              {kind === "after" && repair.verified_at && <span>{formatDateTime(repair.verified_at)} · {repair.mission_code}</span>}
              {kind === "before" && <span>{formatDateTime(defect.created_at)}</span>}
            </figcaption>
          </figure>
        ))}
      </div>
      <p className={cn("mt-2 text-xs", repair.result === "PERSISTS" ? "font-medium text-red-400" : confirmed ? "font-medium text-green-400" : "text-muted")}>{note}</p>
    </section>
  );
}
