import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PlantFormModal, validateBoundary } from "./PlantFormModal";

const create = vi.fn();
const update = vi.fn();

vi.mock("@/services/api", () => ({
  plantsApi: {
    create: (...args: unknown[]) => create(...args),
    update: (...args: unknown[]) => update(...args),
  },
}));

function renderForm() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <PlantFormModal open onOpenChange={() => undefined} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("PlantFormModal", () => {
  beforeEach(() => {
    create.mockReset();
    update.mockReset();
  });

  it("shows validation errors when submitted empty", async () => {
    renderForm();
    await userEvent.click(screen.getByRole("button", { name: "Create plant" }));
    expect(await screen.findByText("Name must be at least 2 characters")).toBeInTheDocument();
    expect(screen.getByText("Location must be at least 2 characters")).toBeInTheDocument();
    expect(screen.getByText("Latitude is required")).toBeInTheDocument();
    expect(screen.getByText("Panel count is required")).toBeInTheDocument();
    expect(create).not.toHaveBeenCalled();
  });

  it("rejects out-of-range coordinates and fractional panel counts", async () => {
    renderForm();
    await userEvent.type(screen.getByLabelText(/Latitude/), "120");
    await userEvent.type(screen.getByLabelText(/Panel count/), "10.5");
    await userEvent.click(screen.getByRole("button", { name: "Create plant" }));
    expect(await screen.findByText("Latitude must be between -90 and 90")).toBeInTheDocument();
    expect(screen.getByText("Panel count must be a whole number")).toBeInTheDocument();
  });

  it("submits typed numeric values to the API", async () => {
    create.mockResolvedValue({ id: 7, name: "Test Array" });
    renderForm();
    await userEvent.type(screen.getByLabelText(/Plant name/), "Test Array");
    await userEvent.type(screen.getByLabelText(/^Location/), "Navoi Region");
    await userEvent.type(screen.getByLabelText(/Latitude/), "40.1015");
    await userEvent.type(screen.getByLabelText(/Longitude/), "65.3715");
    await userEvent.type(screen.getByLabelText(/Installed capacity/), "12.5");
    await userEvent.type(screen.getByLabelText(/Panel count/), "25000");
    await userEvent.click(screen.getByRole("button", { name: "Create plant" }));

    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect(create.mock.calls[0][0]).toEqual({
      name: "Test Array",
      location_name: "Navoi Region",
      latitude: 40.1015,
      longitude: 65.3715,
      installed_capacity_mw: 12.5,
      panel_count: 25000,
      panel_manufacturer: null,
      commissioning_date: null,
      status: "OPERATIONAL",
      description: null,
      boundary: null,
      layout_rows: 6,
      layout_panels_per_row: 12,
      sim_seed: 42,
      sim_defect_rate: 0.18,
    });
  });
});

describe("validateBoundary", () => {
  it("accepts empty input and a closed polygon", () => {
    expect(validateBoundary("")).toBeNull();
    const ring = [
      [65.36, 40.09],
      [65.38, 40.09],
      [65.38, 40.11],
      [65.36, 40.09],
    ];
    expect(validateBoundary(JSON.stringify({ type: "Polygon", coordinates: [ring] }))).toBeNull();
  });

  it("rejects invalid JSON, wrong types and open rings", () => {
    expect(validateBoundary("{not json")).toMatch(/valid JSON/);
    expect(validateBoundary(JSON.stringify({ type: "Point", coordinates: [1, 2] }))).toMatch(/Polygon/);
    const open = [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ];
    expect(validateBoundary(JSON.stringify({ type: "Polygon", coordinates: [open] }))).toMatch(/closed/);
  });
});
