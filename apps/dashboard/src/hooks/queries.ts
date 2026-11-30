import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  activityApi,
  dashboardApi,
  defectsApi,
  inspectionsApi,
  maintenanceApi,
  metaApi,
  plantsApi,
  reportsApi,
  type Query,
} from "@/services/api";
import { apiErrorMessage } from "@si/twin-core/services/http";
import { t } from "@/i18n";
import type {
  DefectUpdateInput,
  EntityType,
  InspectionInput,
  PlantInput,
  TaskCreateInput,
  TaskUpdateInput,
  UserRole,
} from "@si/contracts/api";

/** Query keys grouped by entity so mutations can invalidate related data. */
export const keys = {
  meta: ["meta"] as const,
  users: (role?: UserRole) => ["users", role] as const,
  plants: (q?: Query) => ["plants", q] as const,
  plant: (id: number) => ["plants", "detail", id] as const,
  plantMap: (id: number, q?: Query) => ["plants", "map", id, q] as const,
  inspections: (q?: Query) => ["inspections", q] as const,
  inspection: (id: number) => ["inspections", "detail", id] as const,
  images: (id: number) => ["inspections", "images", id] as const,
  diagnostics: (id: number) => ["inspections", "diagnostics", id] as const,
  defects: (q?: Query) => ["defects", q] as const,
  defect: (id: number) => ["defects", "detail", id] as const,
  mapDefects: (q?: Query) => ["defects", "map", q] as const,
  tasks: (q?: Query) => ["maintenance", q] as const,
  task: (id: number) => ["maintenance", "detail", id] as const,
  reports: (q?: Query) => ["reports", q] as const,
  dashboard: ["dashboard"] as const,
  activity: (q: object) => ["activity", q] as const,
};

const ALL_DATA = ["plants", "inspections", "defects", "maintenance", "reports", "dashboard", "activity"];

function useInvalidate() {
  const qc = useQueryClient();
  return (...roots: string[]) =>
    Promise.all((roots.length ? roots : ALL_DATA).map((r) => qc.invalidateQueries({ queryKey: [r] })));
}

const onError = (error: unknown) => toast.error(apiErrorMessage(error));

// --- Reference data ------------------------------------------------------------
export const useMeta = () => useQuery({ queryKey: keys.meta, queryFn: metaApi.get, staleTime: Infinity });
export const useUsers = (role?: UserRole) =>
  useQuery({ queryKey: keys.users(role), queryFn: () => metaApi.users(role), staleTime: 60_000 });

// --- Plants ----------------------------------------------------------------------
export const usePlants = (q?: Query) =>
  useQuery({ queryKey: keys.plants(q), queryFn: () => plantsApi.list(q), placeholderData: keepPreviousData });
export const usePlant = (id: number) => useQuery({ queryKey: keys.plant(id), queryFn: () => plantsApi.get(id) });
export const usePlantMap = (id: number, q?: Query) =>
  useQuery({ queryKey: keys.plantMap(id, q), queryFn: () => plantsApi.map(id, q), placeholderData: keepPreviousData });

export function useSavePlant(id?: number) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (body: PlantInput) => (id ? plantsApi.update(id, body) : plantsApi.create(body)),
    // Errors are shown inline by PlantFormModal.
    onSuccess: () => invalidate("plants", "dashboard"),
  });
}

export function useDeletePlant() {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: plantsApi.remove, onSuccess: () => invalidate(), onError });
}

// --- Inspections -------------------------------------------------------------------
export const useInspections = (q?: Query) =>
  useQuery({ queryKey: keys.inspections(q), queryFn: () => inspectionsApi.list(q), placeholderData: keepPreviousData });
export const useInspection = (id: number) =>
  useQuery({
    queryKey: keys.inspection(id),
    queryFn: () => inspectionsApi.get(id),
    refetchInterval: (query) => (query.state.data?.status === "PROCESSING" ? 2000 : false),
  });
export const useInspectionImages = (id: number) =>
  useQuery({ queryKey: keys.images(id), queryFn: () => inspectionsApi.images(id) });
export const useDiagnostics = (id: number) =>
  useQuery({ queryKey: keys.diagnostics(id), queryFn: () => inspectionsApi.diagnostics(id) });

export function useSaveInspection(id?: number) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (body: InspectionInput) => (id ? inspectionsApi.update(id, body) : inspectionsApi.create(body)),
    onSuccess: () => invalidate("inspections", "plants", "dashboard"),
    onError,
  });
}

export function useInspectionTransition(id: number) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (action: "start" | "complete") =>
      action === "start" ? inspectionsApi.start(id) : inspectionsApi.complete(id),
    onSuccess: () => invalidate("inspections", "plants", "dashboard", "activity"),
    onError,
  });
}

export function useDeleteImage() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: inspectionsApi.deleteImage,
    onSuccess: () => {
      toast.success(t("hook.imageDeleted"));
      return invalidate("inspections");
    },
    onError,
  });
}

export function useRunDiagnostics(id: number) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: () => inspectionsApi.runDiagnostics(id),
    onSuccess: (run) => {
      toast.success(t("hook.demoDiagnosticsDone", { n: run.defects_created }));
      return invalidate();
    },
    onError: (e) => {
      onError(e);
      return invalidate("inspections");
    },
  });
}

export function useGenerateReport(inspectionId: number) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: () => inspectionsApi.generateReport(inspectionId),
    onSuccess: (report) => {
      toast.success(t("hook.reportGenerated", { number: report.report_number }));
      return invalidate("reports", "activity");
    },
    onError,
  });
}

// --- Defects -------------------------------------------------------------------------
export const useDefects = (q?: Query) =>
  useQuery({ queryKey: keys.defects(q), queryFn: () => defectsApi.list(q), placeholderData: keepPreviousData });
export const useDefect = (id: number | null) =>
  useQuery({ queryKey: keys.defect(id ?? 0), queryFn: () => defectsApi.get(id as number), enabled: id !== null });
export const useMapDefects = (q?: Query) =>
  useQuery({ queryKey: keys.mapDefects(q), queryFn: () => defectsApi.map(q), placeholderData: keepPreviousData });

export function useUpdateDefect(id: number) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (body: DefectUpdateInput) => defectsApi.update(id, body),
    onSuccess: () => {
      toast.success(t("hook.defectUpdated"));
      return invalidate("defects", "plants", "dashboard", "activity", "inspections");
    },
    onError,
  });
}

// --- Maintenance ------------------------------------------------------------------------
export const useTasks = (q?: Query) =>
  useQuery({ queryKey: keys.tasks(q), queryFn: () => maintenanceApi.list(q), placeholderData: keepPreviousData });
export const useTask = (id: number | null) =>
  useQuery({ queryKey: keys.task(id ?? 0), queryFn: () => maintenanceApi.get(id as number), enabled: id !== null });

export function useCreateTask() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (body: TaskCreateInput) => maintenanceApi.create(body),
    onSuccess: () => {
      toast.success(t("hook.taskCreated"));
      return invalidate("maintenance", "defects", "plants", "dashboard", "activity");
    },
    onError,
  });
}

export function useUpdateTask(id: number) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: (body: TaskUpdateInput) => maintenanceApi.update(id, body),
    onSuccess: () => {
      toast.success(t("hook.taskUpdated"));
      return invalidate("maintenance", "defects", "plants", "dashboard", "activity");
    },
    onError,
  });
}

// --- Reports, dashboard, activity -----------------------------------------------------------
export const useReports = (q?: Query) =>
  useQuery({ queryKey: keys.reports(q), queryFn: () => reportsApi.list(q), placeholderData: keepPreviousData });

export function useDownloadReport() {
  return useMutation({ mutationFn: reportsApi.download, onError });
}

export const useDashboardOverview = () =>
  useQuery({ queryKey: [...keys.dashboard, "overview"], queryFn: dashboardApi.overview });
export const useDashboardTrends = (months = 12) =>
  useQuery({ queryKey: [...keys.dashboard, "trends", months], queryFn: () => dashboardApi.trends(months) });
export const useDefectStatistics = (plantId?: number) =>
  useQuery({ queryKey: [...keys.dashboard, "stats", plantId], queryFn: () => dashboardApi.statistics(plantId) });

export const useActivity = (q: { entity_type?: EntityType; entity_id?: number; limit?: number }) =>
  useQuery({ queryKey: keys.activity(q), queryFn: () => activityApi.list(q) });
