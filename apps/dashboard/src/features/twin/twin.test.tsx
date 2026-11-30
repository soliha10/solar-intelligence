import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeMission, makePanels } from "@si/twin-core/drone/testFixtures";
import { renderWithProviders } from "@/features/inspections/test-utils";
import { missionsApi } from "@si/twin-core/services/twinApi";
import type { PanelDetail } from "@si/contracts/twin";
import { MissionControls } from "./MissionControls";
import { PanelDetailsView } from "./PanelDetails";

vi.mock("@si/twin-core/services/twinApi", () => ({
  missionsApi: { action: vi.fn() },
  twinApi: { panel: vi.fn() },
  wsUrl: () => "ws://test",
}));
vi.mock("@/features/auth/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1, role: "ADMIN" }, can: () => true }),
}));
vi.mock("@/features/maintenance/TaskFormModal", () => ({
  TaskFormModal: ({ open, defect }: { open: boolean; defect?: { id: number } }) =>
    open ? <div role="dialog">Task form for defect #{defect?.id}</div> : null,
}));

const action = vi.mocked(missionsApi.action);

describe("MissionControls", () => {
  beforeEach(() => action.mockReset());

  it("only enables actions allowed by the mission status", () => {
    renderWithProviders(<MissionControls mission={makeMission({ status: "RUNNING" })} canControl onMission={vi.fn()} />);
    expect(screen.getByRole("button", { name: /пауза/i })).toBeEnabled();
    expect(screen.getByRole("button", { name: /возврат на базу/i })).toBeEnabled();
    expect(screen.getByRole("button", { name: /стоп/i })).toBeEnabled();
    expect(screen.queryByRole("button", { name: /^старт$/i })).not.toBeInTheDocument();
  });

  it("calls the backend with the clicked action and reports the new mission", async () => {
    const onMission = vi.fn();
    const paused = makeMission({ status: "PAUSED" });
    action.mockResolvedValue(paused);
    renderWithProviders(<MissionControls mission={makeMission({ status: "RUNNING" })} canControl onMission={onMission} />);
    await userEvent.click(screen.getByRole("button", { name: /пауза/i }));
    expect(action).toHaveBeenCalledWith(7, "pause");
    await waitFor(() => expect(onMission).toHaveBeenCalledWith(paused));
  });

  it("asks for confirmation before stopping", async () => {
    action.mockResolvedValue(makeMission({ status: "ABORTED" }));
    renderWithProviders(<MissionControls mission={makeMission({ status: "PAUSED" })} canControl onMission={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", { name: /^стоп$/i }));
    expect(action).not.toHaveBeenCalled();
    await userEvent.click(await screen.findByRole("button", { name: /остановить миссию/i }));
    expect(action).toHaveBeenCalledWith(7, "stop");
  });

  it("restart creates a new mission and starts it", async () => {
    const onMission = vi.fn();
    action.mockResolvedValueOnce(makeMission({ id: 8, status: "PLANNED" })).mockResolvedValueOnce(makeMission({ id: 8, status: "RUNNING" }));
    renderWithProviders(<MissionControls mission={makeMission({ status: "COMPLETED" })} canControl onMission={onMission} />);
    await userEvent.click(screen.getByRole("button", { name: /перезапустить миссию/i }));
    await waitFor(() => expect(onMission).toHaveBeenCalled());
    expect(action).toHaveBeenNthCalledWith(1, 7, "restart");
    expect(action).toHaveBeenNthCalledWith(2, 8, "start");
  });

  it("disables everything without permission", () => {
    renderWithProviders(<MissionControls mission={makeMission({ status: "PLANNED" })} canControl={false} onMission={vi.fn()} />);
    screen.getAllByRole("button").forEach((b) => expect(b).toBeDisabled());
  });
});

describe("PanelDetailsView", () => {
  const panel: PanelDetail = {
    ...makePanels()[1],
    plant_id: 1,
    inspection_status: "INSPECTED",
    condition: "HIGH",
    open_defects: 1,
    last_inspected_at: "2026-11-26T10:05:00Z",
    defects: [
      {
        id: 900, defect_type: "HOTSPOT", title: "Hotspot on PANEL-A02", severity: "HIGH", status: "OPEN", confidence_score: 0.82,
        detection_source: "AI_MODEL", image_type: "THERMAL", panel_u: 0.4, panel_v: 0.3, inspection_id: 3, mission_id: 7, created_at: "2026-11-26T10:05:00Z",
      },
    ],
    history: [{ inspection_id: 3, mission_id: 7, inspected_at: "2026-11-26T10:05:00Z", condition: "HIGH" }],
  };

  it("renders panel info, defects with confidence and history", () => {
    renderWithProviders(<PanelDetailsView panel={panel} plantId={1} />);
    expect(screen.getByText("PANEL-A02")).toBeInTheDocument();
    expect(screen.getByText(/#900 Перегрев/)).toBeInTheDocument();
    expect(screen.getByText(/уверенность 82%/)).toBeInTheDocument();
    expect(screen.getByText(/миссия #7/)).toBeInTheDocument();
  });

  it("opens the maintenance task form for a defect", async () => {
    renderWithProviders(<PanelDetailsView panel={panel} plantId={1} />);
    await userEvent.click(screen.getByRole("button", { name: /создать заявку o&m/i }));
    expect(screen.getByRole("dialog")).toHaveTextContent("defect #900");
  });
});
