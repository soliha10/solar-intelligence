import { ArrowDown, ArrowUp, ArrowUpDown, Eye, MoreHorizontal, Pencil, Plus, SunMedium, Trash2 } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { DemoBadge, PlantStatusBadge } from "@/components/common/badges";
import { FilterBar, PageHeader, Pagination, SearchInput } from "@/components/common/layout-parts";
import { EmptyState, ErrorState, TableSkeleton } from "@/components/common/states";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import {
  Card,
  DropdownContent,
  DropdownItem,
  DropdownMenu,
  DropdownSeparator,
  DropdownTrigger,
  Table,
  Td,
  Th,
  Tr,
} from "@/components/ui/primitives";
import { Select, toOptions } from "@/components/ui/select";
import { useAuth } from "@/features/auth/AuthContext";
import { PlantFormModal } from "@/features/plants/PlantFormModal";
import { useDeletePlant, usePlant, usePlants } from "@/hooks/queries";
import { useUrlFilters } from "@/hooks/useUrlFilters";
import type { Plant } from "@/types/api";
import { formatDate, formatNumber } from "@/utils/format";
import { PLANT_STATUSES, PLANT_STATUS_LABEL } from "@/utils/labels";

const PAGE_SIZE = 15;
const FILTER_KEYS = ["search", "status"] as const;

function SortHeader({
  field,
  label,
  sort,
  onSort,
  className,
}: {
  field: string;
  label: string;
  sort: string;
  onSort: (s: string) => void;
  className?: string;
}) {
  const active = sort.replace("-", "") === field;
  const desc = sort.startsWith("-");
  const Icon = !active ? ArrowUpDown : desc ? ArrowDown : ArrowUp;
  return (
    <Th className={className} aria-sort={active ? (desc ? "descending" : "ascending") : "none"}>
      <button
        type="button"
        className="inline-flex items-center gap-1 uppercase hover:text-foreground cursor-pointer"
        onClick={() => onSort(active && !desc ? `-${field}` : field)}
      >
        {label}
        <Icon className="h-3 w-3" aria-hidden />
      </button>
    </Th>
  );
}

/** Loads full plant detail (boundary etc.) before opening the edit form. */
function EditPlantModal({ plantId, onClose }: { plantId: number; onClose: () => void }) {
  const { data } = usePlant(plantId);
  if (!data) return null;
  return <PlantFormModal open onOpenChange={(o) => !o && onClose()} plant={data} />;
}

export default function PlantsPage() {
  const navigate = useNavigate();
  const { can } = useAuth();
  const { filters, page, sort, setFilter, setPage, setSort } = useUrlFilters(FILTER_KEYS, { sort: "name" });
  const query = usePlants({ ...filters, page, page_size: PAGE_SIZE, sort });
  const [createOpen, setCreateOpen] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [toDelete, setToDelete] = useState<Plant | null>(null);
  const del = useDeletePlant();

  const canWrite = can("plant:write");
  const canDelete = can("plant:delete");
  const items = query.data?.items ?? [];
  const filtered = !!(filters.search || filters.status);

  return (
    <>
      <PageHeader
        title="Solar Plants"
        description="Registered plants, their latest inspection and open findings."
        actions={
          canWrite && (
            <Button onClick={() => setCreateOpen(true)}>
              <Plus /> Add plant
            </Button>
          )
        }
      />
      <Card>
        <FilterBar>
          <SearchInput value={filters.search} onChange={(v) => setFilter("search", v)} placeholder="Search name or location" />
          <Select
            className="sm:w-52"
            aria-label="Filter by status"
            value={filters.status}
            onValueChange={(v) => setFilter("status", v)}
            options={toOptions(PLANT_STATUSES, PLANT_STATUS_LABEL)}
            allowAll="All statuses"
          />
        </FilterBar>

        {query.isLoading ? (
          <TableSkeleton cols={7} />
        ) : query.isError ? (
          <ErrorState error={query.error} onRetry={() => query.refetch()} />
        ) : items.length === 0 ? (
          <EmptyState
            icon={SunMedium}
            title={filtered ? "No plants match your filters" : "No solar plants yet"}
            description={filtered ? "Try a different search or status." : "Add your first plant to start planning inspections."}
            action={
              !filtered && canWrite ? (
                <Button onClick={() => setCreateOpen(true)}>
                  <Plus /> Add plant
                </Button>
              ) : undefined
            }
          />
        ) : (
          <>
            <Table>
              <thead>
                <tr>
                  <SortHeader field="name" label="Plant" sort={sort} onSort={setSort} />
                  <Th>Location</Th>
                  <SortHeader field="installed_capacity_mw" label="Capacity" sort={sort} onSort={setSort} className="text-right" />
                  <SortHeader field="panel_count" label="Panels" sort={sort} onSort={setSort} className="text-right" />
                  <SortHeader field="latest_inspection_date" label="Latest inspection" sort={sort} onSort={setSort} />
                  <SortHeader field="open_defects" label="Open defects" sort={sort} onSort={setSort} className="text-right" />
                  <Th>Status</Th>
                  <Th className="w-10">
                    <span className="sr-only">Actions</span>
                  </Th>
                </tr>
              </thead>
              <tbody>
                {items.map((p) => (
                  <Tr key={p.id} onClick={() => navigate(`/plants/${p.id}`)}>
                    <Td>
                      <div className="flex items-center gap-2">
                        <span className="font-medium">{p.name}</span>
                        {p.is_demo && <DemoBadge tooltip="Fictional plant created by the demo seed script." />}
                      </div>
                    </Td>
                    <Td className="text-muted">{p.location_name}</Td>
                    <Td className="text-right tabular-nums">{formatNumber(p.installed_capacity_mw, 1)} MW</Td>
                    <Td className="text-right tabular-nums">{formatNumber(p.panel_count)}</Td>
                    <Td className="text-muted">{formatDate(p.latest_inspection_date)}</Td>
                    <Td className="text-right tabular-nums">
                      <span className={p.open_defects ? "font-medium text-orange-400" : "text-subtle"}>{p.open_defects}</span>
                    </Td>
                    <Td>
                      <PlantStatusBadge status={p.status} />
                    </Td>
                    <Td onClick={(e) => e.stopPropagation()}>
                      <DropdownMenu>
                        <DropdownTrigger asChild>
                          <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${p.name}`}>
                            <MoreHorizontal />
                          </Button>
                        </DropdownTrigger>
                        <DropdownContent>
                          <DropdownItem onSelect={() => navigate(`/plants/${p.id}`)}>
                            <Eye /> View
                          </DropdownItem>
                          {canWrite && (
                            <DropdownItem onSelect={() => setEditId(p.id)}>
                              <Pencil /> Edit
                            </DropdownItem>
                          )}
                          {canDelete && (
                            <>
                              <DropdownSeparator />
                              <DropdownItem className="text-red-400" onSelect={() => setToDelete(p)}>
                                <Trash2 /> Delete
                              </DropdownItem>
                            </>
                          )}
                        </DropdownContent>
                      </DropdownMenu>
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
            <Pagination page={page} pageSize={PAGE_SIZE} total={query.data?.total ?? 0} onPage={setPage} />
          </>
        )}
      </Card>

      <PlantFormModal open={createOpen} onOpenChange={setCreateOpen} />
      {editId !== null && <EditPlantModal plantId={editId} onClose={() => setEditId(null)} />}
      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(o) => !o && setToDelete(null)}
        title="Delete solar plant?"
        description={
          <>
            <strong className="text-foreground">{toDelete?.name}</strong> will be permanently deleted together with all of
            its inspections, images, defects, maintenance tasks and reports. This cannot be undone.
          </>
        }
        confirmLabel="Delete plant"
        loading={del.isPending}
        onConfirm={() =>
          toDelete &&
          del.mutate(toDelete.id, {
            onSuccess: () => {
              toast.success(`Plant "${toDelete.name}" deleted`);
              setToDelete(null);
            },
          })
        }
      />
    </>
  );
}
