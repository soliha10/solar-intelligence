import { ArrowDown, ArrowUp, ScanSearch } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { DemoBadge, InspectionStatusBadge } from "@/components/common/badges";
import { FilterBar, Pagination, SearchInput } from "@/components/common/layout-parts";
import { EmptyState, ErrorState, TableSkeleton } from "@/components/common/states";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form";
import { Table, Td, Th, Tr } from "@/components/ui/primitives";
import { Select, toOptions } from "@/components/ui/select";
import { useInspections, usePlants } from "@/hooks/queries";
import type { Query } from "@/services/api";
import { useT } from "@/i18n";
import { formatDate } from "@/utils/format";
import { INSPECTION_STATUSES, INSPECTION_STATUS_LABEL, INSPECTION_TYPES, INSPECTION_TYPE_LABEL } from "@si/twin-core/utils/labels";

const PAGE_SIZE = 20;
const EMPTY = { plant_id: "", status: "", inspection_type: "", date_from: "", date_to: "", search: "" };

export function InspectionsTable({ fixedFilters, hidePlantColumn }: { fixedFilters?: Query; hidePlantColumn?: boolean }) {
  const t = useT();
  const navigate = useNavigate();
  const [filters, setFilters] = useState(EMPTY);
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState("-inspection_date");
  const plantFixed = fixedFilters?.plant_id !== undefined;
  const plants = usePlants({ page_size: 100, sort: "name" });

  const query = useInspections({ ...filters, ...fixedFilters, page, page_size: PAGE_SIZE, sort });
  const set = (key: keyof typeof EMPTY, value: string) => {
    setFilters((f) => ({ ...f, [key]: value }));
    setPage(1);
  };
  const active = Object.values(filters).some(Boolean);
  const desc = sort.startsWith("-");
  const items = query.data?.items ?? [];

  return (
    <div>
      <FilterBar>
        <SearchInput value={filters.search} onChange={(v) => set("search", v)} placeholder={t("inspections.table.search")} />
        {!plantFixed && (
          <Select
            className="sm:w-52"
            aria-label={t("inspections.filter.plant")}
            allowAll={t("inspections.filter.allPlants")}
            value={filters.plant_id}
            onValueChange={(v) => set("plant_id", v)}
            options={(plants.data?.items ?? []).map((p) => ({ value: String(p.id), label: p.name }))}
          />
        )}
        <Select
          className="sm:w-40"
          aria-label={t("inspections.filter.status")}
          allowAll={t("inspections.filter.allStatuses")}
          value={filters.status}
          onValueChange={(v) => set("status", v)}
          options={toOptions(INSPECTION_STATUSES, INSPECTION_STATUS_LABEL)}
        />
        <Select
          className="sm:w-40"
          aria-label={t("inspections.filter.type")}
          allowAll={t("inspections.filter.allTypes")}
          value={filters.inspection_type}
          onValueChange={(v) => set("inspection_type", v)}
          options={toOptions(INSPECTION_TYPES, INSPECTION_TYPE_LABEL)}
        />
        <div className="flex items-center gap-1.5">
          <Input
            type="date"
            className="sm:w-38"
            aria-label={t("inspections.filter.dateFrom")}
            value={filters.date_from}
            onChange={(e) => set("date_from", e.target.value)}
          />
          <span className="text-xs text-subtle">{t("inspections.filter.to")}</span>
          <Input
            type="date"
            className="sm:w-38"
            aria-label={t("inspections.filter.dateTo")}
            value={filters.date_to}
            onChange={(e) => set("date_to", e.target.value)}
          />
        </div>
        {active && (
          <Button variant="ghost" size="sm" onClick={() => {
              setFilters(EMPTY);
              setPage(1);
            }}>
            {t("inspections.filter.reset")}
          </Button>
        )}
      </FilterBar>

      {query.isLoading ? (
        <TableSkeleton cols={hidePlantColumn ? 6 : 7} />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => query.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={ScanSearch}
          title={active ? t("inspections.empty.filtered") : t("inspections.empty.none")}
          description={active ? t("inspections.empty.filteredHint") : t("inspections.empty.noneHint")}
        />
      ) : (
        <>
          <Table>
            <thead>
              <tr>
                <Th>{t("inspections.table.inspection")}</Th>
                {!hidePlantColumn && <Th>{t("inspections.table.plant")}</Th>}
                <Th>{t("inspections.table.type")}</Th>
                <Th>
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 uppercase hover:text-foreground cursor-pointer"
                    onClick={() => setSort(desc ? "inspection_date" : "-inspection_date")}
                    aria-label={t("inspections.table.sortDate")}
                  >
                    {t("inspections.table.date")} {desc ? <ArrowDown className="h-3 w-3" /> : <ArrowUp className="h-3 w-3" />}
                  </button>
                </Th>
                <Th>{t("inspections.table.status")}</Th>
                <Th className="text-right">{t("inspections.table.images")}</Th>
                <Th className="text-right">{t("inspections.table.defects")}</Th>
              </tr>
            </thead>
            <tbody>
              {items.map((i) => (
                <Tr key={i.id} onClick={() => navigate(`/inspections/${i.id}`)}>
                  <Td>
                    <div className="flex items-center gap-2">
                      <span className="font-medium">{i.title}</span>
                      {i.plant.is_demo && <DemoBadge />}
                    </div>
                  </Td>
                  {!hidePlantColumn && <Td className="text-muted">{i.plant.name}</Td>}
                  <Td className="text-muted">{INSPECTION_TYPE_LABEL[i.inspection_type]}</Td>
                  <Td className="whitespace-nowrap text-muted">{formatDate(i.inspection_date)}</Td>
                  <Td>
                    <InspectionStatusBadge status={i.status} />
                  </Td>
                  <Td className="text-right tabular-nums">{i.total_images}</Td>
                  <Td className="text-right tabular-nums">{i.total_defects}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
          <Pagination page={page} pageSize={PAGE_SIZE} total={query.data?.total ?? 0} onPage={setPage} />
        </>
      )}
    </div>
  );
}
