import { intlLocale } from "@si/twin-core/i18n";
import { t } from "@/i18n";

// Dates and numbers follow the selected UI language (ru-RU / uz-Latn-UZ / en-GB).

export function formatDate(value: string | null | undefined): string {
  if (!value) return "-";
  const d = new Date(value.length === 10 ? `${value}T00:00:00` : value);
  return Number.isNaN(d.getTime()) ? "-" : d.toLocaleDateString(intlLocale(), { day: "2-digit", month: "short", year: "numeric" });
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "-";
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? "-"
    : d.toLocaleString(intlLocale(), { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function formatRelative(value: string): string {
  const diff = (Date.now() - new Date(value).getTime()) / 1000;
  if (diff < 60) return t("util.relative.justNow");
  if (diff < 3600) return t("util.relative.minAgo", { n: Math.floor(diff / 60) });
  if (diff < 86400) return t("util.relative.hoursAgo", { n: Math.floor(diff / 3600) });
  if (diff < 86400 * 7) return t("util.relative.daysAgo", { n: Math.floor(diff / 86400) });
  return formatDate(value);
}

export function formatNumber(value: number, digits = 0): string {
  return value.toLocaleString(intlLocale(), { maximumFractionDigits: digits, minimumFractionDigits: digits });
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return t("util.bytes.b", { n: bytes });
  if (bytes < 1024 ** 2) return t("util.bytes.kb", { n: formatNumber(bytes / 1024, 1) });
  return t("util.bytes.mb", { n: formatNumber(bytes / 1024 ** 2, 1) });
}

export function formatCoords(lat: number | null, lon: number | null): string {
  if (lat === null || lon === null) return t("util.noData");
  return `${lat.toFixed(6)}, ${lon.toFixed(6)}`;
}

export function todayIso(): string {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}
