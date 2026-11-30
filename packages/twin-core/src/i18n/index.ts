// Shared i18n core for both apps: Russian (default), Uzbek (Latin) and English.
// - `createTranslator(dicts)` gives each app a typed `tr()` (works anywhere) and `useT()` (re-renders on change).
// - `localized({...})` builds label maps (enum -> text) whose values follow the current locale.
// - The choice is remembered per browser (localStorage "si.locale") and sets <html lang>.
import { useSyncExternalStore } from "react";

export type Locale = "ru" | "uz" | "en";
export const LOCALES: { id: Locale; short: string; name: string; intl: string }[] = [
  { id: "ru", short: "RU", name: "Русский", intl: "ru-RU" },
  { id: "uz", short: "UZ", name: "O'zbekcha", intl: "uz-Latn-UZ" },
  { id: "en", short: "EN", name: "English", intl: "en-GB" },
];
const KEY = "si.locale";

function initial(): Locale {
  try {
    const v = globalThis.localStorage?.getItem(KEY);
    if (v === "ru" || v === "uz" || v === "en") return v;
  } catch {
    /* storage blocked: use the default */
  }
  return "ru";
}

let current: Locale = initial();
const listeners = new Set<() => void>();

function applyHtmlLang() {
  if (typeof document !== "undefined") document.documentElement.lang = current;
}
applyHtmlLang();

export const getLocale = (): Locale => current;
/** BCP-47 tag for Intl / toLocaleString in the current language. */
export const intlLocale = (): string => LOCALES.find((l) => l.id === current)!.intl;

export function setLocale(next: Locale): void {
  if (next === current) return;
  current = next;
  try {
    globalThis.localStorage?.setItem(KEY, next);
  } catch {
    /* ignore */
  }
  applyHtmlLang();
  listeners.forEach((fn) => fn());
}

export function subscribeLocale(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function useLocale(): Locale {
  return useSyncExternalStore(subscribeLocale, getLocale, getLocale);
}

export type Vars = Record<string, string | number>;
export const interpolate = (s: string, vars?: Vars) => (vars ? s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : s);

export interface Translator<K extends string> {
  (key: K, vars?: Vars): string;
  /** Plural form: looks up `${key}_one|few|many|other` by Intl.PluralRules of the current locale; `{n}` is set. */
  plural: (key: string, n: number, vars?: Vars) => string;
}

export function createTranslator<K extends string>(dicts: { ru: Record<K, string>; uz: Partial<Record<K, string>>; en: Partial<Record<K, string>> }) {
  type D = Record<K, string>;
  const all = dicts as unknown as Record<Locale, Record<string, string | undefined>>;
  const lookup = (key: string) => all[current][key] ?? all.ru[key] ?? key;
  const tr = ((key: keyof D & string, vars?: Vars) => interpolate(lookup(key), vars)) as Translator<keyof D & string>;
  tr.plural = (key, n, vars) => {
    const rule = new Intl.PluralRules(intlLocale()).select(n);
    const k = [`${key}_${rule}`, `${key}_other`, key].find((c) => all[current][c] ?? all.ru[c]) ?? key;
    return interpolate(lookup(k), { n, ...vars });
  };
  const useT = (): Translator<keyof D & string> => {
    useLocale();
    return tr;
  };
  return { tr, useT };
}

export type Localized = Record<Locale, string>;

/** Label map whose values follow the current locale: `MAP[key]` -> text. Keys are enumerable as usual. */
export function localized<K extends string>(entries: Record<K, Localized>): Record<K, string> {
  const out = {} as Record<K, string>;
  for (const k of Object.keys(entries) as K[]) {
    Object.defineProperty(out, k, { enumerable: true, get: () => entries[k][current] ?? entries[k].ru });
  }
  return out;
}

/** Pick a text for the current locale inline: `L({ ru, uz, en })`. */
export const L = (t: Localized): string => t[current] ?? t.ru;
