import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { inspectionsApi, plantsApi } from "@/services/api";
import { InspectionFormModal } from "./InspectionFormModal";
import { renderWithProviders } from "./test-utils";

vi.mock("@/services/api", () => ({
  plantsApi: { list: vi.fn() },
  inspectionsApi: { create: vi.fn(), update: vi.fn() },
}));

const navigate = vi.fn();
vi.mock("react-router-dom", async (orig) => ({
  ...(await orig<typeof import("react-router-dom")>()),
  useNavigate: () => navigate,
}));

describe("InspectionFormModal", () => {
  beforeEach(() => {
    vi.mocked(plantsApi.list).mockResolvedValue({
      items: [{ id: 7, name: "Demo Site A" } as never],
      total: 1,
      page: 1,
      page_size: 100,
    });
    vi.mocked(inspectionsApi.create).mockReset();
    navigate.mockReset();
  });

  it("shows validation errors when required fields are missing", async () => {
    const user = userEvent.setup();
    renderWithProviders(<InspectionFormModal open onOpenChange={() => undefined} />);
    await user.click(screen.getByRole("button", { name: "Создать инспекцию" }));
    expect(await screen.findByText("Укажите СЭС")).toBeInTheDocument();
    expect(screen.getByText("Название должно содержать не менее 3 символов")).toBeInTheDocument();
    expect(inspectionsApi.create).not.toHaveBeenCalled();
  });

  it("creates an inspection for the preselected plant and opens it", async () => {
    vi.mocked(inspectionsApi.create).mockResolvedValue({ id: 42 } as never);
    const onOpenChange = vi.fn();
    const user = userEvent.setup();
    renderWithProviders(<InspectionFormModal open onOpenChange={onOpenChange} defaultPlantId={7} />);

    await user.type(screen.getByLabelText(/Название/), "Thermal survey Block 2");
    const date = screen.getByLabelText(/Дата инспекции/);
    await user.clear(date);
    await user.type(date, "2026-06-01");
    await user.type(screen.getByLabelText("Описание"), "Clear sky");
    await user.click(screen.getByRole("button", { name: "Создать инспекцию" }));

    await waitFor(() =>
      expect(inspectionsApi.create).toHaveBeenCalledWith({
        plant_id: 7,
        title: "Thermal survey Block 2",
        description: "Clear sky",
        inspection_type: "RGB_AND_THERMAL",
        inspection_date: "2026-06-01",
      }),
    );
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/inspections/42"));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
