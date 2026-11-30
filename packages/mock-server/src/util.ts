// Small helpers shared by the in-browser backend: errors, ids, time, paging, sorting, hashing.
import type { Page, UserRole } from "@si/contracts/api";
import type { State, Table } from "./types";

/** An HTTP error with a FastAPI-style `detail` (string or validation list). */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly detail: unknown,
  ) {
    super(typeof detail === "string" ? detail : `HTTP ${status}`);
  }
}

// Russian "<entity> not found" messages (same wording as the former API, app/core/errors.py).
const NOT_FOUND: Record<string, string> = {
  Capture: "Снимок не найден",
  Defect: "Дефект не найден",
  Image: "Изображение не найдено",
  Inspection: "Инспекция не найдена",
  "Maintenance task": "Задача обслуживания не найдена",
  Mission: "Миссия не найдена",
  Panel: "Панель не найдена",
  Report: "Отчёт не найден",
  "Solar plant": "СЭС не найдена",
  User: "Пользователь не найден",
  Waypoint: "Точка маршрута не найдена",
  File: "Сохранённый файл недоступен",
};

export const notFound = (entity: string) => new HttpError(404, NOT_FOUND[entity] ?? `Не найдено: ${entity}`);
export const conflict = (detail: string) => new HttpError(409, detail);
export const invalid = (detail: string) => new HttpError(422, detail);
export const validationError = (issues: { loc: (string | number)[]; msg: string }[]) => new HttpError(422, issues);
export const forbidden = (detail = "Недостаточно прав для выполнения этого действия") => new HttpError(403, detail);

export function nextId(db: State, table: Table): number {
  const id = (db.seq[table] ?? 0) + 1;
  db.seq[table] = id;
  return id;
}

export const nowIso = () => new Date().toISOString();
export const todayIso = () => nowIso().slice(0, 10);

export function round(value: number, digits = 0): number {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}

export function byId<T extends { id: number }>(rows: T[], id: number | null | undefined): T | undefined {
  return id == null ? undefined : rows.find((r) => r.id === id);
}

export function countBy<T>(rows: T[], key: (r: T) => string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of rows) out[key(r)] = (out[key(r)] ?? 0) + 1;
  return out;
}

// --- Query parameters ------------------------------------------------------------------------

export type Params = Record<string, string | undefined>;

export function intParam(params: Params, name: string): number | undefined {
  const raw = params[name];
  if (raw === undefined || raw === "") return undefined;
  const n = Number(raw);
  if (!Number.isInteger(n)) throw new HttpError(422, [{ loc: ["query", name], msg: "Input should be a valid integer" }]);
  return n;
}

export function boolParam(params: Params, name: string): boolean {
  const raw = params[name];
  return raw === "true" || raw === "1";
}

export function strParam(params: Params, name: string): string | undefined {
  const raw = params[name];
  return raw === undefined || raw === "" ? undefined : raw;
}

export interface Paging {
  page: number;
  page_size: number;
  sort: string | undefined;
}

export function paging(params: Params): Paging {
  const page = intParam(params, "page") ?? 1;
  const page_size = intParam(params, "page_size") ?? 20;
  if (page < 1) throw new HttpError(422, [{ loc: ["query", "page"], msg: "Input should be greater than or equal to 1" }]);
  if (page_size < 1 || page_size > 100)
    throw new HttpError(422, [{ loc: ["query", "page_size"], msg: "Input should be between 1 and 100" }]);
  return { page, page_size, sort: strParam(params, "sort") };
}

type SortValue = string | number | null | undefined;

/**
 * Sort by an allowed field (prefix "-" for descending, NULLs last) like repositories/base.apply_sort,
 * with the id as a stable tie-breaker, then slice one page.
 */
export function sortAndPage<T extends { id: number }>(
  rows: T[],
  p: Paging,
  fields: Record<string, (r: T) => SortValue>,
  fallback: string,
): Page<T> {
  const key = p.sort ?? fallback;
  const desc = key.startsWith("-");
  const name = key.replace(/^-/, "");
  const get = fields[name];
  if (!get) throw invalid(`Неподдерживаемое поле сортировки '${name}'. Допустимые: ${Object.keys(fields).sort().join(", ")}`);
  const sorted = [...rows].sort((a, b) => {
    const va = get(a);
    const vb = get(b);
    if (va == null && vb == null) return desc ? b.id - a.id : a.id - b.id;
    if (va == null) return 1;
    if (vb == null) return -1;
    const c = typeof va === "number" && typeof vb === "number" ? va - vb : String(va).localeCompare(String(vb), "ru");
    if (c !== 0) return desc ? -c : c;
    return desc ? b.id - a.id : a.id - b.id;
  });
  const start = (p.page - 1) * p.page_size;
  return { items: sorted.slice(start, start + p.page_size), total: rows.length, page: p.page, page_size: p.page_size };
}

export const rank = (order: string[]) => (value: string) => {
  const i = order.indexOf(value);
  return i < 0 ? order.length : i;
};

export const contains = (value: string | null | undefined, needle: string | undefined) =>
  !needle || (value ?? "").toLocaleLowerCase("ru").includes(needle.trim().toLocaleLowerCase("ru"));

// --- Permissions (app/core/permissions.py) ------------------------------------------------------

export type Action =
  | "plant:write"
  | "plant:delete"
  | "inspection:write"
  | "image:upload"
  | "diagnostics:run"
  | "defect:write"
  | "task:create"
  | "task:manage"
  | "task:work"
  | "report:generate"
  | "user:manage"
  | "mission:run";

export const PERMISSIONS: Record<Action, UserRole[]> = {
  "plant:write": ["ADMIN", "PLANT_MANAGER"],
  "plant:delete": ["ADMIN", "PLANT_MANAGER"],
  "inspection:write": ["ADMIN", "PLANT_MANAGER", "DRONE_OPERATOR"],
  "image:upload": ["ADMIN", "PLANT_MANAGER", "DRONE_OPERATOR"],
  "diagnostics:run": ["ADMIN", "PLANT_MANAGER", "DIAGNOSTIC_ENGINEER"],
  "defect:write": ["ADMIN", "PLANT_MANAGER", "DIAGNOSTIC_ENGINEER"],
  "task:create": ["ADMIN", "PLANT_MANAGER", "DIAGNOSTIC_ENGINEER"],
  "task:manage": ["ADMIN", "PLANT_MANAGER"],
  "task:work": ["ADMIN", "PLANT_MANAGER", "OM_SPECIALIST"],
  "report:generate": ["ADMIN", "PLANT_MANAGER", "DIAGNOSTIC_ENGINEER"],
  "user:manage": ["ADMIN"],
  "mission:run": ["ADMIN", "PLANT_MANAGER", "DRONE_OPERATOR"],
};

export const can = (role: UserRole, action: Action) => PERMISSIONS[action].includes(role);

// --- Hashing ----------------------------------------------------------------------------------

/** FNV-1a 32-bit hash of a string (deterministic seeds for the simulation). */
export function hash32(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Deterministic value in [0, 1) for a key. */
export const unit = (key: string) => hash32(key) / 2 ** 32;

export async function sha256Hex(data: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function randomToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return "mock." + [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Python-style `datetime(day, hour) - 5 h` in UTC: local plant time (UTC+5) to an ISO timestamp. */
export function localAt(day: string, hour: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCHours(hour - 5);
  return d.toISOString();
}

export function addMinutes(iso: string, minutes: number): string {
  return new Date(new Date(iso).getTime() + minutes * 60_000).toISOString();
}
