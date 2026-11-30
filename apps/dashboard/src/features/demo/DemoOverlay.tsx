import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Circle, Download, FileText, Loader2, Minimize2, Plane, ScanSearch, Users, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { DemoBadge, SeverityBadge } from "@/components/common/badges";
import { OUTCOME_TONE, type OutcomeTone } from "@/components/common/tone";
import { Button } from "@/components/ui/button";
import { reportsApi } from "@/services/api";
import { useT } from "@/i18n";
import { formatNumber } from "@/utils/format";
import { cn } from "@/utils/cn";
import { localized } from "@si/twin-core/i18n";
import { DEFECT_TYPE_LABEL } from "@si/twin-core/utils/labels";
import { useTwinStore } from "@si/twin-core/store/twinStore";
import { scenarioApi } from "./api";
import { demoStore, useDemo, type StepId } from "./demoStore";
import { formatEnergy, formatSum } from "./format";
import { liveLine, scadaIndex } from "./liveLine";
import { ScadaStream } from "./ScadaStream";

const STEP_TITLE = localized<StepId>({
  scada: { ru: "SCADA: мониторинг генерации", uz: "SCADA: ishlab chiqarish monitoringi", en: "SCADA: generation monitoring" },
  anomaly: { ru: "Падение мощности инвертора", uz: "Invertor quvvatining pasayishi", en: "Inverter power drop" },
  mission: { ru: "Автоматическая миссия", uz: "Avtomatik missiya", en: "Automatic mission" },
  flight: { ru: "Облёт ряда дроном", uz: "Qatorni dron bilan aylanib uchish", en: "Drone flies the row" },
  landed: { ru: "Посадка в DJI Dock 3", uz: "DJI Dock 3 ga qo'nish", en: "Landing in the DJI Dock 3" },
  task: { ru: "Заявка передана бригаде", uz: "Ariza brigadaga topshirildi", en: "Work order sent to the crew" },
  report: { ru: "Отчёт сформирован", uz: "Hisobot tayyorlandi", en: "Report generated" },
  done: { ru: "Итог", uz: "Yakun", en: "Summary" },
});
const FALLBACK_STEPS: { t: number; id: StepId; title: string }[] = [
  { t: 0, id: "scada", title: "SCADA: мониторинг генерации" },
  { t: 12, id: "anomaly", title: "Падение мощности инвертора" },
  { t: 22, id: "mission", title: "Автоматическая миссия" },
  { t: 32, id: "flight", title: "Облёт ряда дроном" },
  { t: 67, id: "landed", title: "Посадка в DJI Dock 3" },
  { t: 78, id: "task", title: "Заявка передана бригаде" },
  { t: 91, id: "report", title: "Отчёт сформирован" },
  { t: 102, id: "done", title: "Итог" },
];
const mmss = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/** Scenario clock; the 0.5 s tick also refreshes the live "Now:" line. */
function useElapsed(startedAt: number, running: boolean, duration: number) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, [running]);
  return { now, elapsed: Math.min(duration, Math.max(0, (now - startedAt) / 1000)) };
}

/** While the drone flies and lands, the twin camera follows it; the operator's setting comes back afterwards. */
function useFollowDuringFlight(step: StepId | null, active: boolean) {
  const flying = active && (step === "flight" || step === "landed");
  useEffect(() => {
    if (!flying) return;
    const before = useTwinStore.getState().followDrone;
    useTwinStore.getState().setFollowDrone(true);
    return () => useTwinStore.getState().setFollowDrone(before);
  }, [flying]);
}

function Body({ step, elapsed }: { step: StepId | null; elapsed: number }) {
  const t = useT();
  const demo = useDemo();
  const telemetry = useTwinStore((s) => s.telemetry);
  const mission = useTwinStore((s) => s.mission);
  const a = demo.details.anomaly as { inverter?: string; time?: string; expected_kw?: number; actual_kw?: number } | undefined;
  const m = demo.details.mission as { mission_code?: string; rows?: string[] } | undefined;
  const task = demo.details.task as { crew?: { name: string; base: string; members: number; vehicle: string } } | undefined;
  const report = demo.details.report as { report_id?: number; report_number?: string } | undefined;
  const r = demo.result;
  const finding = demo.live.defects[demo.live.defects.length - 1];

  if (!step || step === "scada" || step === "anomaly" || step === "mission")
    return (
      <div>
        {demo.plantId && <ScadaStream plantId={demo.plantId} index={scadaIndex(elapsed)} compact />}
        {a?.expected_kw && a.actual_kw != null && (
          <p className="demo-pop mt-2 text-sm">
            <b className="text-warning">{a.inverter}</b> {t("demo.overlay.anomaly", { time: a.time ?? "", actual: formatNumber(a.actual_kw / 1000, 2), expected: formatNumber(a.expected_kw / 1000, 2) })}
            {" "}(<b className="text-warning">-{formatNumber((1 - a.actual_kw / a.expected_kw) * 100, 1)} %</b>)
            {m?.mission_code && <> {t("demo.overlay.missionPrefix")} <b>{m.mission_code}</b> {t("demo.overlay.missionSuffix", { rows: m.rows?.join(", ") ?? "" })}</>}
          </p>
        )}
      </div>
    );
  if (step === "flight" || step === "landed") {
    const total = mission?.total_panels ?? 0;
    const scanned = telemetry?.scanned_panels ?? 0;
    return (
      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-3">
        <Plane className="h-7 w-7 shrink-0 text-primary" />
        <div className="flex-1">
          <p className="text-sm">
            {step === "landed" ? t("demo.overlay.landed") : t("demo.overlay.flying")}{" "}
            {t("demo.overlay.checked")} <b className="tabular-nums">{scanned}</b>{total ? t("demo.overlay.ofTotal", { n: total }) : ""} {t("demo.overlay.modules")}
            {telemetry && step === "flight" && <> {t("demo.overlay.battery", { v: Math.round(telemetry.battery_pct) })}</>}
          </p>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-3">
            <div className="h-full rounded-full bg-[linear-gradient(90deg,#2a52e6,#7fe3ff)] transition-all" style={{ width: `${total ? (scanned / total) * 100 : 0}%` }} />
          </div>
          {step === "landed" && <p className="mt-1 text-xs text-muted">{t("demo.overlay.defectsFound", { n: (demo.details.landed as { defects?: number } | undefined)?.defects ?? 0 })}</p>}
        </div>
        </div>
        {finding && (
          <div className="demo-pop flex items-start gap-2 rounded-md border border-danger/45 bg-danger-soft px-3 py-2" data-testid="demo-finding">
            <ScanSearch className="mt-0.5 h-4 w-4 shrink-0 text-danger" />
            <div className="min-w-0 text-xs">
              <p className="font-semibold text-red-400">{t("demo.overlay.finding")} · {finding.panel_code}</p>
              <p className="truncate">{DEFECT_TYPE_LABEL[finding.defect_type] ?? finding.defect_type}</p>
              <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-muted">
                <SeverityBadge severity={finding.severity} />
                {finding.confidence == null && <span>{t("demo.overlay.noConfidence")}</span>}
              </p>
            </div>
          </div>
        )}
      </div>
    );
  }
  if (step === "task")
    return (
      <div className={cn("demo-pop flex items-center gap-4 rounded-md border p-3", OUTCOME_TONE.success.card)} data-tone="success">
        <Users className="h-8 w-8 shrink-0 text-success" />
        <p className="text-sm">
          {t("demo.overlay.taskAssigned")} <b>{task?.crew?.name ?? t("demo.overlay.crewFallback")}</b> {t("demo.overlay.crewDetails", { base: task?.crew?.base ?? "", members: task?.crew?.members ?? "", vehicle: task?.crew?.vehicle ?? "" })}
          {" "}<Link className="text-primary hover:underline" to="/maintenance">{t("demo.overlay.openTasks")}</Link>
        </p>
      </div>
    );
  if (step === "report")
    return (
      <div className={cn("demo-pop flex items-center gap-4 rounded-md border p-3", OUTCOME_TONE.success.card)} data-tone="success">
        <FileText className="h-8 w-8 shrink-0 text-success" />
        <p className="flex-1 text-sm">{t("demo.overlay.reportReady")} <b>{report?.report_number}</b></p>
        {report?.report_id && report.report_number && (
          <Button size="sm" variant="secondary" onClick={() => void reportsApi.download({ id: report.report_id!, report_number: report.report_number! })}>
            <Download /> PDF
          </Button>
        )}
      </div>
    );
  // done
  const est = r?.estimate;
  return (
    <div className="demo-pop grid grid-cols-2 gap-2">
      <Summary tone="danger" label={t("demo.summary.drop")} value={r?.drop_pct != null ? `-${formatNumber(r.drop_pct, 1)} %` : "-"} hint={t("demo.summary.dropHint")} />
      <Summary tone="danger" label={t("demo.summary.found")} value={r?.defects?.[0]?.title.split(" · ")[0] ?? "-"} hint={r?.defects?.[0]?.panel_code} />
      <Summary tone="danger" label={t("demo.summary.lostToday")} value={est ? formatEnergy(est.lost_today_kwh, 1) : "-"} hint={t("demo.summary.lostTodayHint")} />
      <Summary tone="danger" label={t("demo.summary.unrepaired")} value={est ? formatSum(est.unrepaired_30d_sum) : "-"} hint={est ? `${formatEnergy(est.unrepaired_30d_kwh)} · ${est.note}` : undefined} />
      <Summary
        tone={r?.task_ids?.length && r.report_number ? "success" : "default"}
        label={t("demo.summary.response")}
        value={r?.task_ids?.length ? `#${r.task_ids.join(", #")}` : "-"}
        hint={[task?.crew?.name, r?.report_number].filter(Boolean).join(" · ") || t("demo.summary.responseHint")}
      />
    </div>
  );
}

/** Outcome card of the summary: negative results red, the response (work order + report) green. */
function Summary({ label, value, hint, tone = "default" }: { label: string; value: string; hint?: string; tone?: OutcomeTone }) {
  const c = OUTCOME_TONE[tone];
  return (
    <div className={cn("rounded-md border p-3", c.card)} data-tone={tone}>
      <p className="text-[11px] text-muted">{label}</p>
      <p className={cn("mt-1 text-lg font-semibold [overflow-wrap:anywhere]", c.value)}>{value}</p>
      {hint && <p className="text-[11px] text-subtle">{hint}</p>}
    </div>
  );
}

/**
 * Caption column of the 2-minute demo scenario, docked to the right of the page so it never covers the
 * 3D twin; survives navigation (mounted in AppLayout).
 * It shows "step n / N", the step title and its explanation, a live "Now:" line refreshed every
 * 0.5 s from the events and telemetry, and the step's widget (SCADA chart, flight, cards).
 */
export function DemoOverlay() {
  const t = useT();
  const demo = useDemo();
  const qc = useQueryClient();
  const twinMission = useTwinStore((s) => s.mission);
  const telemetry = useTwinStore((s) => s.telemetry);
  // The clock keeps running after the last step: the summary is held until the end of the 2 minutes.
  const { now, elapsed } = useElapsed(demo.startedAt, demo.active && !demo.error, demo.duration);
  useFollowDuringFlight(demo.step, demo.active && !demo.finished);

  // Restore a running scenario after a page reload.
  useEffect(() => {
    scenarioApi.status().then((s) => s.running && demoStore.begin(s)).catch(() => undefined);
  }, []);
  useEffect(() => {
    if (demo.finished) ["defects", "maintenance", "reports", "dashboard", "inspections", "missions"].forEach((k) => void qc.invalidateQueries({ queryKey: [k] }));
  }, [demo.finished, qc]);

  if (!demo.active || !demo.visible) return null;
  const steps = demo.steps.length ? demo.steps : FALLBACK_STEPS;
  const currentIdx = Math.max(0, steps.findIndex((s) => s.id === demo.step));
  const current = steps[currentIdx];
  const live = liveLine(demo, { mission: twinMission, telemetry }, elapsed, now);
  return (
    <aside className="demo-overlay flex h-full w-[380px] shrink-0 flex-col overflow-y-auto border-l border-[#3b6cf6]/40 bg-surface shadow-2xl max-lg:fixed max-lg:inset-y-0 max-lg:right-0 max-lg:z-40" role="region" aria-label={t("demo.overlay.aria")}>
      <div className="flex h-14 shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-border px-4">
        <span className="rounded-md bg-[linear-gradient(90deg,#2a52e6,#3b6cf6)] px-2 py-0.5 text-xs font-bold tracking-wider text-white">{t("demo.overlay.badge")}</span>
        <DemoBadge label={t("demo.badge.label")} tooltip={t("demo.overlay.badgeTooltip")} />
        <span className="text-xs font-semibold tabular-nums text-foreground" data-testid="demo-step-n">{t("demo.stepN", { n: currentIdx + 1, N: steps.length })}</span>
        <span className="font-mono text-sm tabular-nums text-muted" data-testid="demo-clock">{mmss(elapsed)} / {mmss(demo.duration)}</span>
        <div className="ml-auto flex gap-1">
          <button className="cursor-pointer rounded p-1 text-subtle hover:bg-surface-3 hover:text-foreground" onClick={demoStore.hide} aria-label={t("demo.overlay.minimize")}>
            <Minimize2 className="h-4 w-4" />
          </button>
          {demo.finished && (
            <button className="cursor-pointer rounded p-1 text-subtle hover:bg-surface-3 hover:text-foreground" onClick={demoStore.close} aria-label={t("demo.close")}>
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
      <div className="h-1 bg-surface-3">
        <div className="h-full bg-[linear-gradient(90deg,#2a52e6,#7fe3ff)] transition-[width] duration-500 ease-linear" style={{ width: `${(elapsed / demo.duration) * 100}%` }} />
      </div>
      <ol className="grid grid-cols-2 gap-x-3 gap-y-2 px-4 pt-3" data-testid="demo-steps">
        {steps.map((s, i) => {
          const done = demo.finished || i < currentIdx;
          const active = !demo.finished && i === currentIdx;
          return (
            <li key={s.id} className={cn("flex min-w-0 items-start gap-1.5 text-[11px] leading-tight [overflow-wrap:anywhere]", done ? "text-foreground" : active ? "font-semibold text-primary" : "text-subtle")} data-state={done ? "done" : active ? "active" : "pending"}>
              {done ? <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-success" /> : active ? <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" /> : <Circle className="h-3.5 w-3.5 shrink-0" />}
              <span>{STEP_TITLE[s.id] ?? s.title}</span>
            </li>
          );
        })}
      </ol>
      {!demo.error && current && (
        <div className="px-4 pt-3" data-testid="demo-caption">
          <p className="text-sm leading-snug text-foreground/90">
            <b className="text-foreground">{STEP_TITLE[current.id] ?? current.title}.</b> {t(`demo.caption.${current.id}`)}
          </p>
          {live && (
            <p className="mt-2 flex items-start gap-2 rounded-md border border-amber-300/25 bg-amber-300/5 px-2.5 py-1.5 text-sm leading-snug" data-testid="demo-live" aria-live="polite">
              <span className="mt-1.5 size-2 shrink-0 animate-pulse rounded-full bg-amber-300" aria-hidden />
              <span className="font-semibold text-amber-200">{t("demo.live.now")}</span>
              <span className="tabular-nums text-foreground">{t(live.key, live.vars)}</span>
            </p>
          )}
        </div>
      )}
      <div className="px-4 pt-3 pb-4">
        {demo.error ? <p className="text-sm text-danger">{t("demo.overlay.stopped", { error: demo.error })}</p> : <Body step={demo.step} elapsed={elapsed} />}
      </div>
    </aside>
  );
}
