/**
 * Dashboard translations: Russian (reference, default), Uzbek (Latin) and English.
 * Dictionaries are split by area so they can be edited independently:
 *   shell.*   - navigation and layout
 *   pages.*   - pages/, layouts/, routes/, components/, hooks/, utils/
 *   features.* - features/**
 * Use `const t = useT()` inside components (re-renders on language change) or `t()` elsewhere.
 * Plurals: keys `x_one`, `x_few`, `x_many`, `x_other` + `t.plural("x", n)`.
 */
import { createTranslator } from "@si/twin-core/i18n";
import { features_en } from "./features.en";
import { features_ru } from "./features.ru";
import { features_uz } from "./features.uz";
import { pages_en } from "./pages.en";
import { pages_ru } from "./pages.ru";
import { pages_uz } from "./pages.uz";
import { shellEn } from "./shell.en";
import { shellRu } from "./shell.ru";
import { shellUz } from "./shell.uz";

const ru = { ...shellRu, ...pages_ru, ...features_ru };
export type MessageKey = keyof typeof ru;

export const { tr: t, useT } = createTranslator<MessageKey>({
  ru,
  uz: { ...shellUz, ...pages_uz, ...features_uz },
  en: { ...shellEn, ...pages_en, ...features_en },
});
