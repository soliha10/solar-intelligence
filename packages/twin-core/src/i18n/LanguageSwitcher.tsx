import { LOCALES, setLocale, useLocale } from "./index";

/** RU / UZ / EN segmented switch (shared by the dashboard and the drone simulator). */
export function LanguageSwitcher({ className = "" }: { className?: string }) {
  const locale = useLocale();
  return (
    <div role="radiogroup" aria-label="Language / Til / Язык" className={`inline-flex rounded-md border border-white/15 bg-black/20 p-0.5 text-[11px] font-semibold ${className}`}>
      {LOCALES.map((l) => (
        <button
          key={l.id}
          type="button"
          role="radio"
          aria-checked={locale === l.id}
          title={l.name}
          onClick={() => setLocale(l.id)}
          className={`cursor-pointer rounded px-2 py-1 tracking-wide transition-colors ${locale === l.id ? "bg-[#3b6cf6] text-white" : "text-white/60 hover:text-white"}`}
        >
          {l.short}
        </button>
      ))}
    </div>
  );
}
