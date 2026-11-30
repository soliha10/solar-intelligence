/**
 * Outcome tone of KPI / stat cards: positive results green, negative ones red, attention amber.
 * A tone colours the whole card (border, soft background) and the value, not only the icon.
 * Neutral measures (and AI confidence) stay "default".
 */
export type OutcomeTone = "default" | "success" | "danger" | "warning";

export const OUTCOME_TONE: Record<OutcomeTone, { card: string; icon: string; value: string }> = {
  default: { card: "border-border bg-surface", icon: "bg-surface-3 text-primary", value: "" },
  success: { card: "border-success/45 bg-success-soft", icon: "bg-success/15 text-success", value: "text-green-400" },
  danger: { card: "border-danger/45 bg-danger-soft", icon: "bg-danger/15 text-danger", value: "text-red-400" },
  warning: { card: "border-warning/45 bg-warning-soft", icon: "bg-warning/15 text-warning", value: "text-amber-400" },
};

/** Red while something negative is counted (open defects, open work orders), green when there is none. */
export const countTone = (n: number | null | undefined): OutcomeTone => (n == null ? "default" : n > 0 ? "danger" : "success");
