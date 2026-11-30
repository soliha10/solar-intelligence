import { Download, FileText } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { DemoBadge } from "@/components/common/badges";
import { FilterBar, Pagination, SearchInput } from "@/components/common/layout-parts";
import { EmptyState, ErrorState, TableSkeleton } from "@/components/common/states";
import { Button } from "@/components/ui/button";
import { Badge, Table, Td, Th, Tr } from "@/components/ui/primitives";
import { useDownloadReport, useReports } from "@/hooks/queries";
import type { Query } from "@/services/api";
import { useT } from "@/i18n";
import { formatBytes, formatDate, formatDateTime } from "@/utils/format";

export interface ReportsTableProps {
  fixedFilters?: Query;
  hidePlantColumn?: boolean;
}

const PAGE_SIZE = 15;

export function ReportsTable({ fixedFilters, hidePlantColumn }: ReportsTableProps) {
  const t = useT();
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const { data, isLoading, error, refetch } = useReports({ ...fixedFilters, search, page, page_size: PAGE_SIZE });
  const download = useDownloadReport();

  return (
    <>
      <FilterBar>
        <SearchInput
          value={search}
          onChange={(v) => {
            setSearch(v);
            setPage(1);
          }}
          placeholder={t("reports.table.search")}
          className="sm:w-80"
        />
      </FilterBar>
      {isLoading ? (
        <TableSkeleton cols={6} />
      ) : error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : !data || data.items.length === 0 ? (
        <EmptyState
          icon={FileText}
          title={search ? t("reports.empty.search") : t("reports.empty.none")}
          description={t("reports.empty.hint")}
        />
      ) : (
        <>
          <Table>
            <thead>
              <tr>
                <Th>{t("reports.table.report")}</Th>
                {!hidePlantColumn && <Th>{t("reports.table.plant")}</Th>}
                <Th>{t("reports.table.inspection")}</Th>
                <Th>{t("reports.table.defects")}</Th>
                <Th>{t("reports.table.generated")}</Th>
                <Th>{t("reports.table.size")}</Th>
                <Th className="text-right">{t("reports.table.download")}</Th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((r) => (
                <Tr key={r.id}>
                  <Td>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs">{r.report_number}</span>
                      {r.contains_simulated_results && <DemoBadge label={t("reports.table.simBadge")} tooltip={t("reports.table.simTooltip")} />}
                    </div>
                  </Td>
                  {!hidePlantColumn && <Td className="max-w-[200px] truncate text-muted">{r.plant_name}</Td>}
                  <Td>
                    <Link to={`/inspections/${r.inspection.id}`} className="hover:text-primary">
                      {r.inspection.title}
                    </Link>
                    <div className="text-xs text-subtle">{formatDate(r.inspection.inspection_date)}</div>
                  </Td>
                  <Td>
                    <Badge>{r.defect_count}</Badge>
                  </Td>
                  <Td className="whitespace-nowrap text-muted">
                    {formatDateTime(r.generated_at)}
                    <div className="text-xs text-subtle">{r.generator?.full_name}</div>
                  </Td>
                  <Td className="text-muted">{formatBytes(r.file_size)}</Td>
                  <Td className="text-right">
                    <Button
                      variant="outline"
                      size="sm"
                      loading={download.isPending && download.variables?.id === r.id}
                      onClick={() => download.mutate(r)}
                      aria-label={t("reports.table.downloadAria", { name: r.report_number })}
                    >
                      <Download /> PDF
                    </Button>
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
          <Pagination page={page} pageSize={PAGE_SIZE} total={data.total} onPage={setPage} />
        </>
      )}
    </>
  );
}
