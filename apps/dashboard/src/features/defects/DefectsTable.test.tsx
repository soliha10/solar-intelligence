import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/features/inspections/test-utils";
import { defectsApi, inspectionsApi, plantsApi } from "@/services/api";
import type { Defect } from "@si/contracts/api";
import { DefectsTable } from "./DefectsTable";

vi.mock("@/services/api", () => ({
  defectsApi: { list: vi.fn(), get: vi.fn(), update: vi.fn() },
  inspectionsApi: { list: vi.fn() },
  plantsApi: { list: vi.fn() },
}));
vi.mock("@/features/auth/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1, role: "ADMIN", full_name: "Admin" }, can: () => true }),
}));

const defect: Defect = {
  id: 101,
  inspection_id: 3,
  plant_id: 1,
  image_id: null,
  plant: { id: 1, name: "Demo Site A" },
  inspection: { id: 3, title: "Thermal follow-up", inspection_date: "2026-06-01" },
  defect_type: "HOTSPOT",
  title: "Simulated hotspot",
  description: "Demo scenario",
  severity: "HIGH",
  confidence_score: null,
  latitude: null,
  longitude: null,
  panel_identifier: null,
  bounding_box: null,
  recommendation: "Verify on site",
  detection_source: "DEMO",
  status: "OPEN",
  created_at: "2026-06-01T10:00:00Z",
  updated_at: "2026-06-01T10:00:00Z",
};

const emptyPage = { items: [], total: 0, page: 1, page_size: 100 };

describe("DefectsTable", () => {
  beforeEach(() => {
    vi.mocked(defectsApi.list).mockResolvedValue({ items: [defect], total: 1, page: 1, page_size: 20 });
    vi.mocked(defectsApi.get).mockResolvedValue({
      ...defect,
      image: null,
      tasks: [],
      modality: "THERMAL",
      location_note: "Location unavailable: the source image has no GPS metadata.",
    });
    vi.mocked(plantsApi.list).mockResolvedValue(emptyPage);
    vi.mocked(inspectionsApi.list).mockResolvedValue(emptyPage);
  });

  it("renders defects with DEMO marker and demo confidence", async () => {
    renderWithProviders(<DefectsTable />);
    expect(await screen.findByText("Simulated hotspot")).toBeInTheDocument();
    expect(screen.getByText("#101")).toBeInTheDocument();
    expect(screen.getByText("ДЕМО")).toBeInTheDocument();
    expect(screen.getByText("Н/Д (демо)")).toBeInTheDocument();
    expect(screen.getByText("Перегрев")).toBeInTheDocument();
  });

  it("passes initial and fixed filters to the API", async () => {
    renderWithProviders(<DefectsTable initialFilters={{ severity: "CRITICAL" }} fixedFilters={{ inspection_id: 3 }} />);
    await waitFor(() =>
      expect(defectsApi.list).toHaveBeenCalledWith(expect.objectContaining({ severity: "CRITICAL", inspection_id: 3, page: 1 })),
    );
  });

  it("opens defect details on row click", async () => {
    const user = userEvent.setup();
    renderWithProviders(<DefectsTable />);
    await user.click(await screen.findByTestId("defect-row-101"));
    await waitFor(() => expect(defectsApi.get).toHaveBeenCalledWith(101));
    expect(await screen.findByText(/Симулированный результат\./)).toBeInTheDocument();
    expect(screen.getByText(/source image has no GPS metadata/)).toBeInTheDocument();
  });
});
