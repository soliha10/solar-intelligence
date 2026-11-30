import { ArrowDown, ArrowUp, Bug } from "lucide-react";
import { useState } from "react";
import { DefectStatusBadge, SeverityBadge, SourceBadge } from "@/components/common/badges";
import { FilterBar, Pagination, SearchInput } from "@/components/common/layout-parts";
import { EmptyState, ErrorState, TableSkeleton } from "@/components/common/states";
import { Button } from "@/components/ui/button";
import { Table, Td, Th, Tr } from "@/components/ui/primitives";
import { Select, toOptions } from "@/components/ui/select";
import { useDefects, useInspections, usePlants } from "@/hooks/queries";
import type { Query } from "@/services/api";
import { useT } from "@/i18n";
import { formatDate } from "@/utils/format";
import {
  DEFECT_STATUSES,
  DEFECT_STATUS_LABEL,
  DEFECT_TYPES,
  DEFECT_TYPE_LABEL,
  SEVERITIES,
  SEVERITY_LABEL,
  SOURCES,
  SOURCE_LABEL,
} from "@si/twin-core/utils/labels";
import { confidenceLabel, DefectDetailModal } from "./DefectDetailModal";

const PAGE_SIZE = 20;
const FILTER_KEYS = ["plant_id", "inspection_id", "severity", "defect_type", "status", "detection_source", "search"] as const;
type FilterKey = (typeof FILTER_KEYS)[number];
type Filters = Record<FilterKey, string>;

function seed(initial?: Record<string, string>): Filters {
  const out = {} as Filters;
  for (const k of FILTER_KEYS) out[k] = initial?.[k] ?? "";
  return out;
}

interface Props {
  fixedFilters?: Query;
  initialFilters?: Record<string, string>;
  hideColumns?: ("plant" | "inspection")[];
}

export function DefectsTable({ fixedFilters, initialFilters, hideColumns = [] }: Props) {
  const t = useT();
  const [filters, setFilters] = useState<Filters>(() => seed(initialFilters));
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState("-created_at");
  // `?defect=<id>` opens the card directly (links from live alerts, tasks and tests).
  const [openId, setOpenId] = useState<number | null>(() => Number(new URLSearchParams(window.location.search).get("defect")) || null);

  const fixed = (k: string) => fixedFilters?.[k] !== undefined && fixedFilters?.[k] !== null;
  const showPlant = !hideColumns.includes("plant");
  const showInspection = !hideColumns.includes("inspection");
  const scopedPlant = (fixedFilters?.plant_id as number | undefined) ?? (filters.plant_id || undefined);

  const plants = usePlants(fixed("plant_id") ? undefined : { page_size: 100, sort: "name" });
  const inspections = useInspections(fixed("inspection_id") ? undefined : { plant_id: scopedPlant, page_size: 100 });
  const query = useDefects({ ...filters, ...fixedFilters, page, page_size: PAGE_SIZE, sort });

  const set = (key: FilterKey, value: string) => {
    setFilters((f) => ({ ...f, [key]: value, ...(key === "plant_id" ? { inspection_id: "" } : {}) }));
    setPage(1);
  };
  const clear = () => {
    setFilters(seed());
    setPage(1);
  };
  const active = Object.values(filters).some(Boolean);
  const items = query.data?.items ?? [];

  const sortHeader = (field: string, label: string) => {
    const current = sort.replace("-", "") === field;
    const desc = sort.startsWith("-");
    return (
      <button
        type="button"
        className="inline-flex items-center gap-1 uppercase hover:text-foreground cursor-pointer"
        onClick={() => setSort(current && desc ? field : `-${field}`)}
        aria-label={t("defects.table.sortBy", { label })}
      >
        {label}
        {current && (desc ? <ArrowDown className="h-3 w-3" /> : <ArrowUp className="h-3 w-3" />)}
      </button>
    );
  };

  return (
    <div>
      <FilterBar>
        <SearchInput value={filters.search} onChange={(v) => set("search", v)} placeholder={t("defects.table.search")} />
        {!fixed("plant_id") && (
          <Select
            className="sm:w-48"
            aria-label={t("defects.filter.plant")}
            allowAll={t("defects.filter.allPlants")}
            value={filters.plant_id}
            onValueChange={(v) => set("plant_id", v)}
            options={(plants.data?.items ?? []).map((p) => ({ value: String(p.id), label: p.name }))}
          />
        )}
        {!fixed("inspection_id") && (
          <Select
            className="sm:w-48"
            aria-label={t("defects.filter.inspection")}
            allowAll={t("defects.filter.allInspections")}
            value={filters.inspection_id}
            onValueChange={(v) => set("inspection_id", v)}
            options={(inspections.data?.items ?? []).map((i) => ({ value: String(i.id), label: i.title }))}
          />
        )}
        <Select
          className="sm:w-36"
          aria-label={t("defects.filter.severity")}
          allowAll={t("defects.filter.anySeverity")}
          value={filters.severity}
          onValueChange={(v) => set("severity", v)}
          options={toOptions(SEVERITIES, SEVERITY_LABEL)}
        />
        <Select
          className="sm:w-48"
          aria-label={t("defects.filter.category")}
          allowAll={t("defects.filter.allCategories")}
          value={filters.defect_type}
          onValueChange={(v) => set("defect_type", v)}
          options={toOptions(DEFECT_TYPES, DEFECT_TYPE_LABEL)}
        />
        <Select
          className="sm:w-36"
          aria-label={t("defects.filter.status")}
          allowAll={t("defects.filter.allStatuses")}
          value={filters.status}
          onValueChange={(v) => set("status", v)}
          options={toOptions(DEFECT_STATUSES, DEFECT_STATUS_LABEL)}
        />
        <Select
          className="sm:w-40"
          aria-label={t("defects.filter.source")}
          allowAll={t("defects.filter.allSources")}
          value={filters.detection_source}
          onValueChange={(v) => set("detection_source", v)}
          options={toOptions(SOURCES, SOURCE_LABEL)}
        />
        {active && (
          <Button variant="ghost" size="sm" onClick={clear}>
            {t("defects.filter.reset")}
          </Button>
        )}
      </FilterBar>

      {query.isLoading ? (
        <TableSkeleton cols={8} />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => query.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={Bug}
          title={active ? t("defects.empty.filtered") : t("defects.empty.none")}
          description={
            active ? t("defects.empty.filteredHint") : t("defects.empty.noneHint")
          }
        />
      ) : (
        <>
          <Table>
            <thead>
              <tr>
                <Th>ID</Th>
                <Th>{t("defects.table.defect")}</Th>
                {showPlant && <Th>{t("defects.table.plant")}</Th>}
                {showInspection && <Th>{t("defects.table.inspection")}</Th>}
                <Th>{t("defects.table.category")}</Th>
                <Th>
                  {sortHeader("severity", t("defects.table.severity"))}
                </Th>
                <Th>{t("defects.table.confidence")}</Th>
                <Th>{t("defects.table.status")}</Th>
                <Th>{t("defects.table.source")}</Th>
                <Th>
                  {sortHeader("created_at", t("defects.table.detected"))}
                </Th>
              </tr>
            </thead>
            <tbody>
              {items.map((d) => (
                <Tr key={d.id} onClick={() => setOpenId(d.id)} data-testid={`defect-row-${d.id}`}>
                  <Td className="font-mono text-xs text-subtle">#{d.id}</Td>
                  <Td className="max-w-64 truncate font-medium" title={d.title}>
                    {d.title}
                  </Td>
                  {showPlant && <Td className="max-w-48 truncate text-muted">{d.plant.name}</Td>}
                  {showInspection && <Td className="max-w-48 truncate text-muted">{d.inspection.title}</Td>}
                  <Td className="whitespace-nowrap text-muted">{DEFECT_TYPE_LABEL[d.defect_type]}</Td>
                  <Td>
                    <SeverityBadge severity={d.severity} />
                  </Td>
                  <Td className="whitespace-nowrap text-xs text-muted">{confidenceLabel(d)}</Td>
                  <Td>
                    <DefectStatusBadge status={d.status} />
                  </Td>
                  <Td>
                    <SourceBadge source={d.detection_source} />
                  </Td>
                  <Td className="whitespace-nowrap text-muted">{formatDate(d.created_at)}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
          <Pagination page={page} pageSize={PAGE_SIZE} total={query.data?.total ?? 0} onPage={setPage} />
        </>
      )}

      <DefectDetailModal defectId={openId} onClose={() => setOpenId(null)} />
    </div>
  );
}
