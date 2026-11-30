import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Box, Loader2 } from "lucide-react";
import { lazy, Suspense, useEffect, useState } from "react";
import { Navigate, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { EmptyState, ErrorState } from "@/components/common/states";
import { Card, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/primitives";
import { Legend } from "@/features/twin/Legend";
import { LiveEvents } from "@/features/twin/LiveEvents";
import { MissionPanel } from "@/features/twin/MissionPanel";
import { PanelDetails } from "@/features/twin/PanelDetails";
import { TwinToolbar } from "@/features/twin/TwinToolbar";
import { usePlants } from "@/hooks/queries";
import { useTwinSocket } from "@si/twin-core/hooks/useTwinSocket";
import { apiErrorMessage } from "@si/twin-core/services/http";
import { useAuth } from "@/features/auth/AuthContext";
import { demoApi, missionsApi, twinApi } from "@si/twin-core/services/twinApi";
import { useTwinStore } from "@si/twin-core/store/twinStore";
import { useDashboardPilot } from "@si/twin-core/drone/pilotPresence";
import { t } from "@/i18n";

const TwinScene = lazy(() => import("@si/twin-core/three/TwinScene"));

// Missions already auto-started in this browser session (guards StrictMode double effects and remounts).
const autoStarted = new Set<number>();
/** Hangar roof opening + pre-flight checks before the dashboard launches a planned mission itself. */
const LAUNCH_MS = 2500;

function SceneFallback() {
  return (
    <div className="flex h-full items-center justify-center text-sm text-muted">
      <Loader2 className="mr-2 h-4 w-4 animate-spin text-primary" /> {t("page.twin.loading")}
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
          toast.error(t("page.twin.otherPlant", { code: m.code }));
          return;
        }
        useTwinStore.getState().setMission(m);
        if (autostart && m.status === "PLANNED" && can("mission:run") && !autoStarted.has(m.id)) {
          autoStarted.add(m.id);
          m = await missionsApi.action(m.id, "start");
          useTwinStore.getState().setMission(m);
          toast.success(t("page.twin.started", { code: m.code }));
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

  // Without an open drone simulator this tab flies planned missions itself (TwinScene "pilot").
  const pilot = useDashboardPilot();
  const plannedId = pilot && mission?.status === "PLANNED" && !mission.flown_by_server && mission.plant_id === plantId ? mission.id : null;
  useEffect(() => {
    if (plannedId === null || !can("mission:run") || autoStarted.has(plannedId)) return;
    const timer = setTimeout(async () => {
      if (autoStarted.has(plannedId)) return;
      autoStarted.add(plannedId);
      try {
        const m = await missionsApi.action(plannedId, "start");
        useTwinStore.getState().setMission(m);
        toast.success(t("page.twin.started", { code: m.code }));
      } catch (e) {
        toast.error(apiErrorMessage(e));
      }
    }, LAUNCH_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plannedId]);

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
      toast.success(t("page.twin.demoReset"));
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
          <h1 className="text-xl font-semibold tracking-tight">{t("nav.twin")}</h1>
          <p className="text-sm text-muted">{query.data ? t("page.twin.subtitle", { plant: query.data.plant.name, n: query.data.panels.length, drone: query.data.drone.name }) : t("page.common.loading")}</p>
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
              <TwinScene mode={pilot ? "pilot" : "observer"} />
            </Suspense>
          ) : (
            <SceneFallback />
          )}
        </Card>
        <Card className="flex min-h-0 flex-col overflow-hidden">
          <Tabs value={tab} onValueChange={setTab} className="flex min-h-0 flex-1 flex-col">
            <TabsList className="px-3">
              <TabsTrigger value="mission">{t("page.missions.col.mission")}</TabsTrigger>
              <TabsTrigger value="events">{t("page.twin.tab.events")}</TabsTrigger>
              <TabsTrigger value="panel">{t("page.twin.tab.panel")}{selected !== null ? " •" : ""}</TabsTrigger>
              <TabsTrigger value="legend">{t("page.twin.tab.legend")}</TabsTrigger>
            </TabsList>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
              <TabsContent value="mission">
                <MissionPanel />
              </TabsContent>
              <TabsContent value="events">
                <LiveEvents />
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
  return <EmptyState icon={Box} title={t("page.twin.empty.title")} description={t("page.twin.empty.description")} />;
}
