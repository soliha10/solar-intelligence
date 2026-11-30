import { L } from "@si/twin-core/i18n";
import { mockAdapter } from "@si/mock-server/client";
import axios, { AxiosError } from "axios";

// The dashboard (/) and the drone simulator (/sim/) share one origin, so each app keeps its own key.
let TOKEN_KEY = "sip.access_token";

/** Use a separate token key for this app (the drone simulator signs in with its service account). */
export function setTokenNamespace(name: string) {
  TOKEN_KEY = `sip.${name}.access_token`;
}

/**
 * Token storage. "Remember me" keeps the token in localStorage (survives restarts);
 * otherwise sessionStorage is used (cleared when the browser session ends).
 */
export const tokenStore = {
  get(): string | null {
    return sessionStorage.getItem(TOKEN_KEY) ?? localStorage.getItem(TOKEN_KEY);
  },
  set(token: string, remember: boolean) {
    this.clear();
    (remember ? localStorage : sessionStorage).setItem(TOKEN_KEY, token);
  },
  clear() {
    sessionStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(TOKEN_KEY);
  },
};

// Every /api/v1 request is served by the in-browser backend (packages/mock-server, a SharedWorker).
export const http = axios.create({ baseURL: "/api/v1", adapter: mockAdapter });

http.interceptors.request.use((config) => {
  const token = tokenStore.get();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

let onUnauthorized: (() => void) | null = null;
export function setUnauthorizedHandler(handler: (() => void) | null) {
  onUnauthorized = handler;
}

http.interceptors.response.use(
  (r) => r,
  (error: AxiosError) => {
    if (error.response?.status === 401 && !error.config?.url?.includes("/auth/login")) {
      tokenStore.clear();
      onUnauthorized?.();
    }
    return Promise.reject(error);
  },
);

interface ValidationIssue {
  loc?: (string | number)[];
  msg?: string;
}

/** Human-readable message from an API error (FastAPI `detail` string or validation list). */
export function apiErrorMessage(error: unknown, fallback?: string): string {
  fallback ??= L({ ru: "Что-то пошло не так. Попробуйте ещё раз.", uz: "Nimadir xato ketdi. Qaytadan urinib ko'ring.", en: "Something went wrong. Please try again." });
  if (axios.isAxiosError(error)) {
    const detail = (error.response?.data as { detail?: unknown } | undefined)?.detail;
    if (typeof detail === "string") return detail;
    if (Array.isArray(detail) && detail.length) {
      return (detail as ValidationIssue[])
        .map((d) => {
          const field = d.loc?.filter((p) => p !== "body").join(".");
          return field ? `${field}: ${d.msg}` : d.msg;
        })
        .join("; ");
    }
    if (!error.response) return L({ ru: "Сервер недоступен. Проверьте подключение.", uz: "Server mavjud emas. Ulanishni tekshiring.", en: "Server unavailable. Check the connection." });
  }
  return fallback;
}
