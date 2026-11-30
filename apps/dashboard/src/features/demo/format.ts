import { t } from "@/i18n";
import { formatNumber } from "@/utils/format";

export function formatEnergy(kwh: number, digits = 1): string {
  if (Math.abs(kwh) >= 1e6) return `${formatNumber(kwh / 1e6, digits)} ${t("demo.unit.gwh")}`;
  if (Math.abs(kwh) >= 1e3) return `${formatNumber(kwh / 1e3, digits)} ${t("demo.unit.mwh")}`;
  return `${formatNumber(kwh)} ${t("demo.unit.kwh")}`;
}

export function formatSum(sum: number): string {
  if (Math.abs(sum) >= 1e9) return `${formatNumber(sum / 1e9, 2)} ${t("demo.unit.bnSum")}`;
  if (Math.abs(sum) >= 1e6) return `${formatNumber(sum / 1e6, 1)} ${t("demo.unit.mlnSum")}`;
  return `${formatNumber(sum)} ${t("demo.unit.sum")}`;
}

export const formatPct = (v: number | null | undefined, digits = 1) => (v == null ? "-" : `${formatNumber(v * 100, digits)} %`);
