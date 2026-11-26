import { useCallback, useMemo } from "react";
import { useSearchParams } from "react-router-dom";

/**
 * Keeps list filters, sorting and the page number in the URL so views are
 * shareable and survive reloads. Changing any filter resets `page` to 1.
 */
export function useUrlFilters<K extends string>(keys: readonly K[], defaults: Partial<Record<K | "sort", string>> = {}) {
  const [params, setParams] = useSearchParams();

  const filters = useMemo(() => {
    const out = {} as Record<K, string>;
    for (const k of keys) out[k] = params.get(k) ?? defaults[k] ?? "";
    return out;
  }, [params, keys.join(",")]);

  const page = Number(params.get("page") ?? "1") || 1;
  const sort = params.get("sort") ?? defaults.sort ?? "";

  const update = useCallback(
    (changes: Record<string, string | number>) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          for (const [k, v] of Object.entries(changes)) {
            if (v === "" || v === undefined || v === null) next.delete(k);
            else next.set(k, String(v));
          }
          if (!("page" in changes)) next.delete("page");
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  const setFilter = useCallback((key: K, value: string) => update({ [key]: value }), [update]);
  const setPage = useCallback((p: number) => update({ page: p }), [update]);
  const setSort = useCallback((s: string) => update({ sort: s }), [update]);
  const reset = useCallback(() => setParams(new URLSearchParams(), { replace: true }), [setParams]);
  const active = keys.some((k) => params.get(k));

  return { filters, page, sort, setFilter, setPage, setSort, reset, active };
}
