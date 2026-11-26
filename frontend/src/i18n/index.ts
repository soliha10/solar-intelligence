/**
 * Minimal i18n layer. English is the only bundled locale; add `uz.ts` / `ru.ts`
 * with the same keys and register them in `dictionaries` to localise the shell.
 * Page-level copy can migrate to `t()` incrementally.
 */
import { en, type MessageKey } from "./en";

const dictionaries: Record<string, Record<MessageKey, string>> = { en };
let locale = "en";

export function setLocale(next: string) {
  if (dictionaries[next]) locale = next;
}

export function t(key: MessageKey): string {
  return dictionaries[locale]?.[key] ?? en[key];
}
