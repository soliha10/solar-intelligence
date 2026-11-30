import type {
  Activity,
  DashboardOverview,
  Defect,
  DefectDetail,
  DefectStatistics,
  DefectUpdateInput,
  DiagnosticRun,
  DiagnosticsStatus,
  EntityType,
  ImageType,
  Inspection,
  InspectionDetail,
  InspectionImage,
  InspectionInput,
  MaintenanceTask,
  MapDefect,
  Meta,
  Page,
  PlantDetail,
  PlantInput,
  Plant,
  PlantMap,
  Report,
  TaskCreateInput,
  TaskUpdateInput,
  TokenResponse,
  TrendPoint,
  User,
  UserRole,
} from "@si/contracts/api";
import { http } from "@si/twin-core/services/http";
import type { MissionDetail } from "@si/contracts/twin";

export type { Query } from "@si/contracts/api";
import type { Query } from "@si/contracts/api";

/** Drop empty values so they are not sent as `?key=`. */
function clean(params?: Query): Query | undefined {
  if (!params) return undefined;
  return Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== ""));
}

const get = <T>(url: string, params?: Query) => http.get<T>(url, { params: clean(params) }).then((r) => r.data);
const post = <T>(url: string, body?: unknown) => http.post<T>(url, body).then((r) => r.data);
const patch = <T>(url: string, body: unknown) => http.patch<T>(url, body).then((r) => r.data);
const del = (url: string) => http.delete(url).then(() => undefined);

export const authApi = {
  login: (email: string, password: string) => post<TokenResponse>("/auth/login", { email, password }),
  me: () => get<User>("/auth/me"),
  logout: () => post<void>("/auth/logout"),
};

export const metaApi = {
  get: () => get<Meta>("/meta"),
  users: (role?: UserRole) => get<User[]>("/users", { role }),
};

export const plantsApi = {
  list: (q?: Query) => get<Page<Plant>>("/plants", q),
  get: (id: number) => get<PlantDetail>(`/plants/${id}`),
  create: (body: PlantInput) => post<PlantDetail>("/plants", body),
  update: (id: number, body: Partial<PlantInput>) => patch<PlantDetail>(`/plants/${id}`, body),
  remove: (id: number) => del(`/plants/${id}`),
  map: (id: number, q?: Query) => get<PlantMap>(`/plants/${id}/map`, q),
};

export const inspectionsApi = {
  list: (q?: Query) => get<Page<Inspection>>("/inspections", q),
  get: (id: number) => get<InspectionDetail>(`/inspections/${id}`),
  create: (body: InspectionInput) => post<InspectionDetail>("/inspections", body),
  update: (id: number, body: Partial<InspectionInput>) => patch<InspectionDetail>(`/inspections/${id}`, body),
  start: (id: number) => post<InspectionDetail>(`/inspections/${id}/start`),
  complete: (id: number) => post<InspectionDetail>(`/inspections/${id}/complete`),
  images: (id: number) => get<InspectionImage[]>(`/inspections/${id}/images`),
  uploadImage: (id: number, file: File, imageType: ImageType, onProgress?: (pct: number) => void) => {
    const form = new FormData();
    form.append("image_type", imageType);
    form.append("files", file);
    return http
      .post<InspectionImage[]>(`/inspections/${id}/images`, form, {
        onUploadProgress: (e) => onProgress?.(e.total ? Math.round((e.loaded / e.total) * 100) : 0),
      })
      .then((r) => r.data[0]);
  },
  deleteImage: (imageId: number) => del(`/images/${imageId}`),
  runDiagnostics: (id: number) => post<DiagnosticRun>(`/inspections/${id}/diagnostics`),
  diagnostics: (id: number) => get<DiagnosticsStatus>(`/inspections/${id}/diagnostics`),
  generateReport: (id: number) => post<Report>(`/inspections/${id}/reports`),
};

export const defectsApi = {
  list: (q?: Query) => get<Page<Defect>>("/defects", q),
  get: (id: number) => get<DefectDetail>(`/defects/${id}`),
  update: (id: number, body: DefectUpdateInput) => patch<DefectDetail>(`/defects/${id}`, body),
  /** Repair control: plan a drone re-inspection of this defect's panel. */
  reinspect: (id: number) => post<MissionDetail>(`/defects/${id}/reinspect`),
  map: (q?: Query) => get<MapDefect[]>("/map/defects", q),
};

export const maintenanceApi = {
  list: (q?: Query) => get<Page<MaintenanceTask>>("/maintenance", q),
  get: (id: number) => get<MaintenanceTask>(`/maintenance/${id}`),
  create: (body: TaskCreateInput) => post<MaintenanceTask>("/maintenance", body),
  update: (id: number, body: TaskUpdateInput) => patch<MaintenanceTask>(`/maintenance/${id}`, body),
};

export const reportsApi = {
  list: (q?: Query) => get<Page<Report>>("/reports", q),
  /** Downloads through the authenticated client, then triggers a browser save. */
  download: async (report: Pick<Report, "id" | "report_number">) => {
    const res = await http.get<Blob>(`/reports/${report.id}/download`, { responseType: "blob" });
    const url = URL.createObjectURL(res.data);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${report.report_number}.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
};

export const dashboardApi = {
  overview: () => get<DashboardOverview>("/dashboard/overview"),
  trends: (months = 12) => get<TrendPoint[]>("/dashboard/inspection-trends", { months }),
  statistics: (plantId?: number) => get<DefectStatistics>("/dashboard/defect-statistics", { plant_id: plantId }),
};

export const activityApi = {
  list: (q: { entity_type?: EntityType; entity_id?: number; limit?: number }) => get<Activity[]>("/activity", q),
};
