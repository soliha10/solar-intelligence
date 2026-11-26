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
import { cn } from "@/utils/cn";
import { formatDate, todayIso } from "@/utils/format";
import { PRIORITIES, PRIORITY_LABEL, TASK_STATUSES, TASK_STATUS_LABEL } from "@/utils/labels";
import { TaskDetailModal } from "./TaskDetailModal";

export interface TasksTableProps {
  fixedFilters?: Query;
  initialFilters?: Record<string, string>;
  hidePlantColumn?: boolean;
}

const PAGE_SIZE = 15;
const SORTS = [
  { value: "-created_at", label: "Newest first" },
  { value: "due_date", label: "Due date (soonest)" },
  { value: "-priority", label: "Priority (highest)" },
];

export function TasksTable({ fixedFilters, initialFilters, hidePlantColumn }: TasksTableProps) {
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
        <SearchInput value={filters.search ?? ""} onChange={(v) => set("search", v)} placeholder="Search tasks…" />
        {!hidePlantColumn && !fixedFilters?.plant_id && (
          <Select
            className="sm:w-52"
            aria-label="Plant"
            value={filters.plant_id}
            onValueChange={(v) => set("plant_id", v)}
            allowAll="All plants"
            options={(plants.data?.items ?? []).map((p) => ({ value: String(p.id), label: p.name }))}
          />
        )}
        <Select
          className="sm:w-40"
          aria-label="Status"
          value={filters.status}
          onValueChange={(v) => set("status", v)}
          allowAll="All statuses"
          options={toOptions(TASK_STATUSES, TASK_STATUS_LABEL)}
        />
        <Select
          className="sm:w-36"
          aria-label="Priority"
          value={filters.priority}
          onValueChange={(v) => set("priority", v)}
          allowAll="All priorities"
          options={toOptions(PRIORITIES, PRIORITY_LABEL)}
        />
        <Select className="sm:w-44" aria-label="Sort" value={filters.sort || "-created_at"} onValueChange={(v) => set("sort", v)} options={SORTS} />
        {user?.role === "OM_SPECIALIST" && (
          <Button variant={mine ? "secondary" : "outline"} size="sm" onClick={() => set("assigned_to", mine ? "" : String(user.id))}>
            {mine ? "Showing my tasks" : "My tasks"}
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
          title={hasFilters ? "No tasks match these filters" : "No maintenance tasks yet"}
          description={hasFilters ? "Try clearing some filters." : "Create tasks from a defect's detail view, or with “New task”."}
        />
      ) : (
        <>
          <Table>
            <thead>
              <tr>
                <Th>Task</Th>
                <Th>Title</Th>
                {!hidePlantColumn && <Th>Plant</Th>}
                <Th>Related defect</Th>
                <Th>Priority</Th>
                <Th>Assigned specialist</Th>
                <Th>Due date</Th>
                <Th>Status</Th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((t) => {
                const overdue = t.due_date && t.due_date < today && !["COMPLETED", "CANCELLED"].includes(t.status);
                return (
                  <Tr key={t.id} onClick={() => setSelected(t.id)}>
                    <Td className="font-mono text-xs text-muted">#{t.id}</Td>
                    <Td className="max-w-[260px] truncate font-medium">{t.title}</Td>
                    {!hidePlantColumn && <Td className="max-w-[200px] truncate text-muted">{t.plant.name}</Td>}
                    <Td>
                      {t.defect ? (
                        <span className="flex items-center gap-2">
                          <SeverityBadge severity={t.defect.severity} />
                          <span className="max-w-[160px] truncate text-muted">#{t.defect.id}</span>
                        </span>
                      ) : (
                        <span className="text-subtle">—</span>
                      )}
                    </Td>
                    <Td>
                      <PriorityBadge priority={t.priority} />
                    </Td>
                    <Td className={cn(!t.assignee && "text-subtle")}>{t.assignee?.full_name ?? "Unassigned"}</Td>
                    <Td className={cn("whitespace-nowrap", overdue ? "text-danger" : "text-muted")}>
                      {formatDate(t.due_date)}
                      {overdue && <span className="ml-1 text-[11px]">(overdue)</span>}
                    </Td>
                    <Td>
                      <TaskStatusBadge status={t.status} />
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
