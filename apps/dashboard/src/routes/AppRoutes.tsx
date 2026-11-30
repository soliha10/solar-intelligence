import { Loader2 } from "lucide-react";
import { lazy, Suspense } from "react";
import { Route, Routes } from "react-router-dom";
import { AppLayout } from "@/layouts/AppLayout";
import { ProtectedRoute } from "./ProtectedRoute";
import { useT } from "@/i18n";

const LoginPage = lazy(() => import("@/pages/LoginPage"));
const DashboardPage = lazy(() => import("@/pages/DashboardPage"));
const PlantsPage = lazy(() => import("@/pages/PlantsPage"));
const PlantDetailPage = lazy(() => import("@/pages/PlantDetailPage"));
const InspectionsPage = lazy(() => import("@/pages/InspectionsPage"));
const InspectionDetailPage = lazy(() => import("@/pages/InspectionDetailPage"));
const DefectsPage = lazy(() => import("@/pages/DefectsPage"));
const MapPage = lazy(() => import("@/pages/MapPage"));
const MaintenancePage = lazy(() => import("@/pages/MaintenancePage"));
const ReportsPage = lazy(() => import("@/pages/ReportsPage"));
const NotFoundPage = lazy(() => import("@/pages/NotFoundPage"));
const TwinPage = lazy(() => import("@/pages/TwinPage"));
const MissionsPage = lazy(() => import("@/pages/MissionsPage"));
const MissionDetailPage = lazy(() => import("@/pages/MissionDetailPage"));
const AIDiagnosticsPage = lazy(() => import("@/pages/AIDiagnosticsPage"));

function PageFallback() {
  const t = useT();
  return (
    <div className="flex h-64 items-center justify-center" aria-busy="true">
      <Loader2 className="h-5 w-5 animate-spin text-primary" aria-label={t("route.loadingPage")} />
    </div>
  );
}

export function AppRoutes() {
  return (
    <Suspense fallback={<PageFallback />}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route element={<ProtectedRoute />}>
          <Route element={<AppLayout />}>
            <Route index element={<DashboardPage />} />
            <Route path="plants" element={<PlantsPage />} />
            <Route path="plants/:plantId" element={<PlantDetailPage />} />
            <Route path="plants/:plantId/twin" element={<TwinPage />} />
            <Route path="twin" element={<TwinPage />} />
            <Route path="missions" element={<MissionsPage />} />
            <Route path="missions/:missionId" element={<MissionDetailPage />} />
            <Route path="ai" element={<AIDiagnosticsPage />} />
            <Route path="inspections" element={<InspectionsPage />} />
            <Route path="inspections/:inspectionId" element={<InspectionDetailPage />} />
            <Route path="defects" element={<DefectsPage />} />
            <Route path="map" element={<MapPage />} />
            <Route path="maintenance" element={<MaintenancePage />} />
            <Route path="reports" element={<ReportsPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Route>
      </Routes>
    </Suspense>
  );
}
