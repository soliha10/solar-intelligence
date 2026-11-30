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
import type { Plant } from "@si/contracts/api";
import { formatDate, formatNumber } from "@/utils/format";
import { PLANT_STATUSES, PLANT_STATUS_LABEL } from "@si/twin-core/utils/labels";
import { useT } from "@/i18n";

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
  const t = useT();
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
        title={t("nav.plants")}
        description={t("page.plants.description")}
        actions={
          canWrite && (
            <Button onClick={() => setCreateOpen(true)}>
              <Plus /> {t("page.plants.add")}
            </Button>
          )
        }
      />
      <Card>
        <FilterBar>
          <SearchInput value={filters.search} onChange={(v) => setFilter("search", v)} placeholder={t("page.plants.searchPlaceholder")} />
          <Select
            className="sm:w-52"
            aria-label={t("page.common.filterByStatus")}
            value={filters.status}
            onValueChange={(v) => setFilter("status", v)}
            options={toOptions(PLANT_STATUSES, PLANT_STATUS_LABEL)}
            allowAll={t("page.common.allStatuses")}
          />
        </FilterBar>

        {query.isLoading ? (
          <TableSkeleton cols={7} />
        ) : query.isError ? (
          <ErrorState error={query.error} onRetry={() => query.refetch()} />
        ) : items.length === 0 ? (
          <EmptyState
            icon={SunMedium}
            title={filtered ? t("page.plants.empty.filtered") : t("page.twin.empty.title")}
            description={filtered ? t("page.plants.empty.filteredHint") : t("page.plants.empty.hint")}
            action={
              !filtered && canWrite ? (
                <Button onClick={() => setCreateOpen(true)}>
                  <Plus /> {t("page.plants.add")}
                </Button>
              ) : undefined
            }
          />
        ) : (
          <>
            <Table>
              <thead>
                <tr>
                  <SortHeader field="name" label={t("page.common.plant")} sort={sort} onSort={setSort} />
                  <Th>{t("page.plants.col.location")}</Th>
                  <SortHeader field="installed_capacity_mw" label={t("page.plants.col.capacity")} sort={sort} onSort={setSort} className="text-right" />
                  <SortHeader field="panel_count" label={t("page.plants.col.panels")} sort={sort} onSort={setSort} className="text-right" />
                  <SortHeader field="latest_inspection_date" label={t("page.plants.col.lastInspection")} sort={sort} onSort={setSort} />
                  <SortHeader field="open_defects" label={t("page.plants.col.openDefects")} sort={sort} onSort={setSort} className="text-right" />
                  <Th>{t("page.common.status")}</Th>
                  <Th className="w-10">
                    <span className="sr-only">{t("page.common.actions")}</span>
                  </Th>
                </tr>
              </thead>
              <tbody>
                {items.map((p) => (
                  <Tr key={p.id} onClick={() => navigate(`/plants/${p.id}`)}>
                    <Td>
                      <div className="flex items-center gap-2">
                        <span className="font-medium">{p.name}</span>
                        {p.is_demo && <DemoBadge tooltip={t("page.plants.demoTooltip")} />}
                      </div>
                    </Td>
                    <Td className="text-muted">{p.location_name}</Td>
                    <Td className="text-right tabular-nums">{t("page.common.mw", { n: formatNumber(p.installed_capacity_mw, 1) })}</Td>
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
                          <Button variant="ghost" size="icon-sm" aria-label={t("page.common.actionsFor", { name: p.name })}>
                            <MoreHorizontal />
                          </Button>
                        </DropdownTrigger>
                        <DropdownContent>
                          <DropdownItem onSelect={() => navigate(`/plants/${p.id}`)}>
                            <Eye /> {t("page.common.open")}
                          </DropdownItem>
                          {canWrite && (
                            <DropdownItem onSelect={() => setEditId(p.id)}>
                              <Pencil /> {t("page.common.edit")}
                            </DropdownItem>
                          )}
                          {canDelete && (
                            <>
                              <DropdownSeparator />
                              <DropdownItem className="text-red-400" onSelect={() => setToDelete(p)}>
                                <Trash2 /> {t("page.common.delete")}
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
        title={t("page.plants.delete.title")}
        description={
          <>
            <strong className="text-foreground">{toDelete?.name}</strong> {t("page.plants.delete.body")}
          </>
        }
        confirmLabel={t("page.plants.delete.confirm")}
        loading={del.isPending}
        onConfirm={() =>
          toDelete &&
          del.mutate(toDelete.id, {
            onSuccess: () => {
              toast.success(t("page.plants.delete.done", { name: toDelete.name }));
              setToDelete(null);
            },
          })
        }
      />
    </>
  );
}
