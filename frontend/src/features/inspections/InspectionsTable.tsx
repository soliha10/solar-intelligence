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
import { formatDate } from "@/utils/format";
import { INSPECTION_STATUSES, INSPECTION_STATUS_LABEL, INSPECTION_TYPES, INSPECTION_TYPE_LABEL } from "@/utils/labels";

const PAGE_SIZE = 20;
const EMPTY = { plant_id: "", status: "", inspection_type: "", date_from: "", date_to: "", search: "" };

export function InspectionsTable({ fixedFilters, hidePlantColumn }: { fixedFilters?: Query; hidePlantColumn?: boolean }) {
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
        <SearchInput value={filters.search} onChange={(v) => set("search", v)} placeholder="Search inspections…" />
        {!plantFixed && (
          <Select
            className="sm:w-52"
            aria-label="Filter by plant"
            allowAll="All plants"
            value={filters.plant_id}
            onValueChange={(v) => set("plant_id", v)}
            options={(plants.data?.items ?? []).map((p) => ({ value: String(p.id), label: p.name }))}
          />
        )}
        <Select
          className="sm:w-40"
          aria-label="Filter by status"
          allowAll="All statuses"
          value={filters.status}
          onValueChange={(v) => set("status", v)}
          options={toOptions(INSPECTION_STATUSES, INSPECTION_STATUS_LABEL)}
        />
        <Select
          className="sm:w-40"
          aria-label="Filter by type"
          allowAll="All types"
          value={filters.inspection_type}
          onValueChange={(v) => set("inspection_type", v)}
          options={toOptions(INSPECTION_TYPES, INSPECTION_TYPE_LABEL)}
        />
        <div className="flex items-center gap-1.5">
          <Input
            type="date"
            className="sm:w-38"
            aria-label="From date"
            value={filters.date_from}
            onChange={(e) => set("date_from", e.target.value)}
          />
          <span className="text-xs text-subtle">to</span>
          <Input
            type="date"
            className="sm:w-38"
            aria-label="To date"
            value={filters.date_to}
            onChange={(e) => set("date_to", e.target.value)}
          />
        </div>
        {active && (
          <Button variant="ghost" size="sm" onClick={() => {
              setFilters(EMPTY);
              setPage(1);
            }}>
            Clear filters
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
          title={active ? "No inspections match these filters" : "No inspections yet"}
          description={active ? "Try adjusting or clearing the filters." : "Create an inspection to start uploading drone imagery."}
        />
      ) : (
        <>
          <Table>
            <thead>
              <tr>
                <Th>Inspection</Th>
                {!hidePlantColumn && <Th>Plant</Th>}
                <Th>Type</Th>
                <Th>
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 uppercase hover:text-foreground cursor-pointer"
                    onClick={() => setSort(desc ? "inspection_date" : "-inspection_date")}
                    aria-label="Sort by date"
                  >
                    Date {desc ? <ArrowDown className="h-3 w-3" /> : <ArrowUp className="h-3 w-3" />}
                  </button>
                </Th>
                <Th>Status</Th>
                <Th className="text-right">Images</Th>
                <Th className="text-right">Defects</Th>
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
