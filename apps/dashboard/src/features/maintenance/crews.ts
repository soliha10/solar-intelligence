import { localized } from "@si/twin-core/i18n";

// Demo O&M crew catalog codes (data/mock/catalog.json -> crews).
export const CREW_LABEL: Record<string, string> = localized({
  "OM-1": { ru: "Бригада O&M №1", uz: "O&M brigadasi №1", en: "O&M crew No. 1" },
  "OM-2": { ru: "Бригада O&M №2", uz: "O&M brigadasi №2", en: "O&M crew No. 2" },
  "OM-3": { ru: "Бригада O&M №3", uz: "O&M brigadasi №3", en: "O&M crew No. 3" },
  "CLN-1": { ru: "Бригада очистки", uz: "Tozalash brigadasi", en: "Cleaning crew" },
});
export const crewLabel = (code: string) => CREW_LABEL[code] ?? code;
