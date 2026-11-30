import { describe, expect, it } from "vitest";
import { createTranslator, getLocale, L, localized, setLocale } from "./index";

describe("i18n core", () => {
  const { tr } = createTranslator({
    ru: { hello: "Привет, {name}", rows_one: "{n} ряд", rows_few: "{n} ряда", rows_many: "{n} рядов", rows_other: "{n} ряда", only_ru: "только" },
    uz: { hello: "Salom, {name}", rows_other: "{n} ta qator" },
    en: { hello: "Hello, {name}", rows_one: "{n} row", rows_other: "{n} rows" },
  });
  const LABEL = localized({ HOTSPOT: { ru: "Перегрев", uz: "Qizib ketish", en: "Hotspot" } });

  it("switches language, interpolates, falls back to Russian, handles plurals", () => {
    setLocale("ru");
    expect(tr("hello", { name: "Азиз" })).toBe("Привет, Азиз");
    expect(tr.plural("rows", 2)).toBe("2 ряда");
    expect(tr.plural("rows", 5)).toBe("5 рядов");
    setLocale("en");
    expect(getLocale()).toBe("en");
    expect(tr.plural("rows", 1)).toBe("1 row");
    expect(LABEL.HOTSPOT).toBe("Hotspot");
    expect(tr("only_ru")).toBe("только");
    setLocale("uz");
    expect(tr.plural("rows", 3)).toBe("3 ta qator");
    expect(L({ ru: "да", uz: "ha", en: "yes" })).toBe("ha");
    expect(Object.keys(LABEL)).toEqual(["HOTSPOT"]);
    setLocale("ru");
  });
});
