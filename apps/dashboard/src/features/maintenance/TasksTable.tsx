import { crewLabel } from "./crews";
import { ClipboardList } from "lucide-react";
import { useState } from "react";
import { PriorityBadge, SeverityBadge, TaskStatusBadge } from "@/components/common/badges";
import { FilterBar, Pagination, SearchInput } from "@/components/common/layout-parts";
import { EmptyState, ErrorState, TableSkeleton } from "@/components/common/states";
import { Button } from "@/components/ui/button";
import { Table, Td, Th, Tr } from "@/components/ui/primitives";
import { Select, toOptions } from "@/components/ui/select";
import { useAuth } from "@/features/auth/AuthContext";
import { usePlants, useTasks } from "@/hooks/queries";
import type { Query } from "@/services/api";
import { useT } from "@/i18n";
import { cn } from "@/utils/cn";
import { formatDate, todayIso } from "@/utils/format";
import { PRIORITIES, PRIORITY_LABEL, TASK_STATUSES, TASK_STATUS_LABEL } from "@si/twin-core/utils/labels";
import { TaskDetailModal } from "./TaskDetailModal";

export interface TasksTableProps {
  fixedFilters?: Query;
  initialFilters?: Record<string, string>;
  hidePlantColumn?: boolean;
}

const PAGE_SIZE = 15;

export function TasksTable({ fixedFilters, initialFilters, hidePlantColumn }: TasksTableProps) {
  const t = useT();
  const SORTS = [
    { value: "-created_at", label: t("maintenance.sort.newest") },
    { value: "due_date", label: t("maintenance.sort.due") },
    { value: "-priority", label: t("maintenance.sort.priority") },
  ];
  const { user } = useAuth();
  const [filters, setFilters] = useState<Record<string, string>>({ ...initialFilters });
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<number | null>(null);
  const plants = usePlants({ page_size: 100, sort: "name" });
  const set = (k: string, v: string) => {
    setFilters((f) => ({ ...f, [k]: v }));
    setPage(1);
  };
  const { data, isLoading, error, refetch } = useTasks({
    ...filters,
    ...fixedFilters,
    sort: filters.sort || "-created_at",
    page,
    page_size: PAGE_SIZE,
  });
  const today = todayIso();
  const mine = filters.assigned_to === String(user?.id);
  const hasFilters = Object.entries(filters).some(([k, v]) => v && k !== "sort");

  return (
    <>
      <FilterBar>
        <SearchInput value={filters.search ?? ""} onChange={(v) => set("search", v)} placeholder={t("maintenance.table.search")} />
        {!hidePlantColumn && !fixedFilters?.plant_id && (
          <Select
            className="sm:w-52"
            aria-label={t("maintenance.table.plant")}
            value={filters.plant_id}
            onValueChange={(v) => set("plant_id", v)}
            allowAll={t("maintenance.table.allPlants")}
            options={(plants.data?.items ?? []).map((p) => ({ value: String(p.id), label: p.name }))}
          />
        )}
        <Select
          className="sm:w-40"
          aria-label={t("maintenance.table.status")}
          value={filters.status}
          onValueChange={(v) => set("status", v)}
          allowAll={t("maintenance.table.allStatuses")}
          options={toOptions(TASK_STATUSES, TASK_STATUS_LABEL)}
        />
        <Select
          className="sm:w-36"
          aria-label={t("maintenance.table.priority")}
          value={filters.priority}
          onValueChange={(v) => set("priority", v)}
          allowAll={t("maintenance.table.allPriorities")}
          options={toOptions(PRIORITIES, PRIORITY_LABEL)}
        />
        <Select className="sm:w-44" aria-label={t("maintenance.table.sort")} value={filters.sort || "-created_at"} onValueChange={(v) => set("sort", v)} options={SORTS} />
        {user?.role === "OM_SPECIALIST" && (
          <Button variant={mine ? "secondary" : "outline"} size="sm" onClick={() => set("assigned_to", mine ? "" : String(user.id))}>
            {mine ? t("maintenance.table.mineShown") : t("maintenance.table.mine")}
          </Button>
        )}
      </FilterBar>

      {isLoading ? (
        <TableSkeleton cols={hidePlantColumn ? 6 : 7} />
      ) : error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : !data || data.items.length === 0 ? (
        <EmptyState
          icon={ClipboardList}
          title={hasFilters ? t("maintenance.empty.filtered") : t("maintenance.empty.none")}
          description={hasFilters ? t("maintenance.empty.filteredHint") : t("maintenance.empty.noneHint")}
        />
      ) : (
        <>
          <Table>
            <thead>
              <tr>
                <Th>{t("maintenance.table.task")}</Th>
                <Th>{t("maintenance.table.title")}</Th>
                {!hidePlantColumn && <Th>{t("maintenance.table.plant")}</Th>}
                <Th>{t("maintenance.table.defect")}</Th>
                <Th>{t("maintenance.table.priority")}</Th>
                <Th>{t("maintenance.table.assignee")}</Th>
                <Th>{t("maintenance.table.due")}</Th>
                <Th>{t("maintenance.table.status")}</Th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((task) => {
                const overdue = task.due_date && task.due_date < today && !["COMPLETED", "CANCELLED"].includes(task.status);
                return (
                  <Tr key={task.id} onClick={() => setSelected(task.id)}>
                    <Td className="font-mono text-xs text-muted">#{task.id}</Td>
                    <Td className="max-w-[260px] truncate font-medium">{task.title}</Td>
                    {!hidePlantColumn && <Td className="max-w-[200px] truncate text-muted">{task.plant.name}</Td>}
                    <Td>
                      {task.defect ? (
                        <span className="flex items-center gap-2">
                          <SeverityBadge severity={task.defect.severity} />
                          <span className="max-w-[160px] truncate text-muted">#{task.defect.id}</span>
                        </span>
                      ) : (
                        <span className="text-subtle">-</span>
                      )}
                    </Td>
                    <Td>
                      <PriorityBadge priority={task.priority} />
                    </Td>
                    <Td className={cn(!task.assignee && !task.crew && "text-subtle")}>
                      {task.assignee?.full_name ?? (task.crew ? crewLabel(task.crew) : t("maintenance.unassigned"))}
                    </Td>
                    <Td className={cn("whitespace-nowrap", overdue ? "text-danger" : "text-muted")}>
                      {formatDate(task.due_date)}
                      {overdue && <span className="ml-1 text-[11px]">{t("maintenance.table.overdue")}</span>}
                    </Td>
                    <Td>
                      <TaskStatusBadge status={task.status} />
                    </Td>
                  </Tr>
                );
              })}
            </tbody>
          </Table>
          <Pagination page={page} pageSize={PAGE_SIZE} total={data.total} onPage={setPage} />
        </>
      )}
      <TaskDetailModal taskId={selected} onClose={() => setSelected(null)} />
    </>
  );
}
