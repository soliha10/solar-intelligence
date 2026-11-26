import { Plane, Plus } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { PageHeader, Pagination } from "@/components/common/layout-parts";
import { EmptyState, ErrorState, TableSkeleton } from "@/components/common/states";
import { Button } from "@/components/ui/button";
import { Card, Table, Td, Th, Tr } from "@/components/ui/primitives";
import { Select } from "@/components/ui/select";
import { useAuth } from "@/features/auth/AuthContext";
import { MissionCreateModal } from "@/features/missions/MissionCreateModal";
import { MISSION_STATUS_LABEL, MissionStatusBadge } from "@/features/missions/MissionStatusBadge";
import { usePlants } from "@/hooks/queries";
import { useMissions } from "@/hooks/missionQueries";
import type { MissionStatus } from "@/types/twin";
import { formatDateTime } from "@/utils/format";

const PAGE_SIZE = 15;

export default function MissionsPage() {
  const { can } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [plantId, setPlantId] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const plants = usePlants({ page_size: 100, sort: "name" });
  const { data, isLoading, error, refetch } = useMissions({ plant_id: plantId || undefined, status: status || undefined, page, page_size: PAGE_SIZE });

  return (
    <>
      <PageHeader
        title="Drone missions"
        description="Autonomous inspection missions flown by the SIMULATED drone in the 3D digital twin. No physical aircraft is controlled."
        actions={
          can("mission:run") && (
            <Button onClick={() => setOpen(true)}>
              <Plus /> Plan mission
            </Button>
          )
        }
      />
      <Card>
        <div className="flex flex-col gap-2 border-b border-border p-3 sm:flex-row">
          <Select className="sm:w-64" aria-label="Plant" value={plantId} onValueChange={(v) => (setPlantId(v), setPage(1))} allowAll="All plants"
            options={(plants.data?.items ?? []).map((p) => ({ value: String(p.id), label: p.name }))} />
          <Select className="sm:w-48" aria-label="Status" value={status} onValueChange={(v) => (setStatus(v), setPage(1))} allowAll="All statuses"
            options={(Object.keys(MISSION_STATUS_LABEL) as MissionStatus[]).map((s) => ({ value: s, label: MISSION_STATUS_LABEL[s] }))} />
        </div>
        {isLoading ? (
          <TableSkeleton cols={7} />
        ) : error ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : !data?.items.length ? (
          <EmptyState icon={Plane} title="No missions yet" description="Plan a mission, or open a plant's digital twin and click Start Inspection." />
        ) : (
          <>
            <Table>
              <thead>
                <tr>
                  <Th>Mission</Th>
                  <Th>Plant</Th>
                  <Th>Rows</Th>
                  <Th>Progress</Th>
                  <Th>Defects</Th>
                  <Th>Drone</Th>
                  <Th>Started</Th>
                  <Th>Status</Th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((m) => (
                  <Tr key={m.id} onClick={() => navigate(`/missions/${m.id}`)}>
                    <Td className="font-mono text-xs">{m.code}</Td>
                    <Td className="max-w-[220px] truncate">{m.plant_name}</Td>
                    <Td className="text-muted">{m.rows.join(", ")}</Td>
                    <Td>
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 w-24 overflow-hidden rounded-full bg-surface-3">
                          <div className="h-full bg-primary" style={{ width: `${(m.scanned_panels / Math.max(1, m.total_panels)) * 100}%` }} />
                        </div>
                        <span className="text-xs tabular-nums text-muted">
                          {m.scanned_panels}/{m.total_panels}
                        </span>
                      </div>
                    </Td>
                    <Td className="tabular-nums">{m.defects_found}</Td>
                    <Td className="text-xs text-muted">{m.drone.name} (sim)</Td>
                    <Td className="whitespace-nowrap text-muted">{formatDateTime(m.started_at)}</Td>
                    <Td>
                      <MissionStatusBadge status={m.status} />
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
            <Pagination page={page} pageSize={PAGE_SIZE} total={data.total} onPage={setPage} />
          </>
        )}
      </Card>
      <MissionCreateModal open={open} onOpenChange={setOpen} />
    </>
  );
}
