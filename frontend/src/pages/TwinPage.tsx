import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Box, Loader2 } from "lucide-react";
import { lazy, Suspense, useEffect, useState } from "react";
import { Navigate, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { EmptyState, ErrorState } from "@/components/common/states";
import { Card, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/primitives";
import { CaptureFeed } from "@/features/twin/CaptureFeed";
import { Legend } from "@/features/twin/Legend";
import { MissionPanel } from "@/features/twin/MissionPanel";
import { PanelDetails } from "@/features/twin/PanelDetails";
import { TwinToolbar } from "@/features/twin/TwinToolbar";
import { usePlants } from "@/hooks/queries";
import { useTwinSocket } from "@/hooks/useTwinSocket";
import { apiErrorMessage } from "@/services/http";
import { useAuth } from "@/features/auth/AuthContext";
import { demoApi, missionsApi, twinApi } from "@/services/twinApi";
import { useTwinStore } from "@/store/twinStore";

const TwinScene = lazy(() => import("@/three/TwinScene"));

// Missions already auto-started in this browser session (guards StrictMode double effects and remounts).
const autoStarted = new Set<number>();

function SceneFallback() {
  return (
    <div className="flex h-full items-center justify-center text-sm text-muted">
      <Loader2 className="mr-2 h-4 w-4 animate-spin text-primary" /> Loading 3D digital twin…
    </div>
  );
}

function TwinView({ plantId }: { plantId: number }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const plants = usePlants({ page_size: 100, sort: "name" });
  const query = useQuery({ queryKey: ["twin", plantId], queryFn: () => twinApi.twin(plantId), staleTime: 0, refetchOnWindowFocus: false });
  const loadTwin = useTwinStore((s) => s.loadTwin);
  const selected = useTwinStore((s) => s.selectedPanelId);
  const mission = useTwinStore((s) => s.mission);
  const loaded = useTwinStore((s) => s.twin?.plant.id === plantId);
  const [tab, setTab] = useState("mission");
  useEffect(() => {
    if (selected !== null) setTab("panel");
  }, [selected]);

  useEffect(() => {
    if (query.data) loadTwin(query.data);
  }, [query.data, loadTwin]);

  // ?mission=<id> selects that mission (even if PLANNED); &autostart=1 starts it once.
  const { can } = useAuth();
  const [params, setParams] = useSearchParams();
  const requestedMission = Number(params.get("mission")) || null;
  const autostart = params.get("autostart") === "1";
  const twinReady = !!query.data;
  useEffect(() => {
    if (!twinReady || !requestedMission) return;
    let cancelled = false;
    (async () => {
      try {
        let m = await missionsApi.get(requestedMission);
        if (cancelled) return;
        if (m.plant_id !== plantId) {
          toast.error(`Mission ${m.code} belongs to another plant`);
          return;
        }
        useTwinStore.getState().setMission(m);
        if (autostart && m.status === "PLANNED" && can("mission:run") && !autoStarted.has(m.id)) {
          autoStarted.add(m.id);
          m = await missionsApi.action(m.id, "start");
          useTwinStore.getState().setMission(m);
          toast.success(`Mission ${m.code} started (simulated drone)`);
        }
      } catch (e) {
        if (!cancelled) toast.error(apiErrorMessage(e));
      } finally {
        if (!cancelled && autostart) {
          // Drop autostart from the URL so a reload does not try again.
          setParams((p) => {
            p.delete("autostart");
            return p;
          }, { replace: true });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [twinReady, requestedMission, plantId]);

  const activeMissionId = mission && ["PLANNED", "RUNNING", "PAUSED", "RETURNING"].includes(mission.status) ? mission.id : null;
  useTwinSocket(plantId, activeMissionId, () => void query.refetch());

  // Refresh list pages that show mission/defect data once a mission finishes.
  useEffect(() => {
    if (mission?.status === "COMPLETED") ["defects", "dashboard", "inspections", "plants", "missions"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
  }, [mission?.status, qc]);

  const resetDemo = async () => {
    try {
      const { plant_id } = await demoApi.reset();
      useTwinStore.getState().reset();
      await qc.invalidateQueries();
      toast.success("Demo reset");
      navigate(`/plants/${plant_id}/twin`, { replace: true });
    } catch (e) {
      toast.error(apiErrorMessage(e));
    }
  };

  if (query.error) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;

  return (
    <div className="flex h-[calc(100vh-7.5rem)] min-h-[560px] flex-col gap-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">3D Digital Twin</h1>
          <p className="text-sm text-muted">{query.data ? `${query.data.plant.name} · ${query.data.panels.length} panels · ${query.data.drone.name}` : "Loading…"}</p>
        </div>
      </div>
      <TwinToolbar
        plants={(plants.data?.items ?? []).map((p) => ({ id: p.id, name: p.name }))}
        plantId={plantId}
        onPlant={(id) => navigate(`/plants/${id}/twin`)}
        onResetDemo={resetDemo}
      />
      <div className="grid min-h-0 flex-1 gap-3 lg:grid-cols-[1fr_380px]">
        <Card className="relative min-h-[360px] overflow-hidden">
          {loaded ? (
            <Suspense fallback={<SceneFallback />}>
              <TwinScene />
            </Suspense>
          ) : (
            <SceneFallback />
          )}
        </Card>
        <Card className="flex min-h-0 flex-col overflow-hidden">
          <Tabs value={tab} onValueChange={setTab} className="flex min-h-0 flex-1 flex-col">
            <TabsList className="px-3">
              <TabsTrigger value="mission">Mission</TabsTrigger>
              <TabsTrigger value="captures">Captures</TabsTrigger>
              <TabsTrigger value="panel">Panel{selected !== null ? " •" : ""}</TabsTrigger>
              <TabsTrigger value="legend">Legend</TabsTrigger>
            </TabsList>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
              <TabsContent value="mission">
                <MissionPanel />
              </TabsContent>
              <TabsContent value="captures">
                <CaptureFeed />
              </TabsContent>
              <TabsContent value="panel">
                <PanelDetails />
              </TabsContent>
              <TabsContent value="legend">
                <Legend />
              </TabsContent>
            </div>
          </Tabs>
        </Card>
      </div>
    </div>
  );
}

/** Central page: interactive 3D twin with the simulated drone mission. Route: /plants/:plantId/twin or /twin. */
export default function TwinPage() {
  const { plantId } = useParams();
  const id = Number(plantId);
  const plants = usePlants({ page_size: 1, sort: "name" });

  if (plantId && Number.isFinite(id) && id > 0) return <TwinView key={id} plantId={id} />;
  if (plants.isLoading) return <SceneFallback />;
  const first = plants.data?.items[0];
  if (first) return <Navigate to={`/plants/${first.id}/twin`} replace />;
  return <EmptyState icon={Box} title="No solar plants yet" description="Create a plant to generate its 3D digital twin." />;
}
