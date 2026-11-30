import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { MaintenanceTask } from "@si/contracts/api";
import { TaskStatusControl } from "./TaskStatusControl";

const base: MaintenanceTask = {
  id: 7,
  plant_id: 1,
  plant: { id: 1, name: "Plant" },
  defect_id: 3,
  defect: { id: 3, title: "Hotspot", severity: "HIGH", status: "OPEN" },
  title: "Inspect hotspot",
  description: null,
  priority: "HIGH",
  status: "ASSIGNED",
  assignee: { id: 5, full_name: "O&M Specialist", role: "OM_SPECIALIST" },
  creator: null,
  due_date: null,
  completed_at: null,
  resolution_notes: null,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

describe("TaskStatusControl", () => {
  it("starts work on an assigned task", async () => {
    const onSubmit = vi.fn();
    render(<TaskStatusControl task={base} canWork pending={false} onSubmit={onSubmit} />);
    await userEvent.click(screen.getByRole("button", { name: /начать работу/i }));
    expect(onSubmit).toHaveBeenCalledWith({ status: "IN_PROGRESS" });
  });

  it("requires resolution notes before completing", async () => {
    const onSubmit = vi.fn();
    render(<TaskStatusControl task={{ ...base, status: "IN_PROGRESS" }} canWork pending={false} onSubmit={onSubmit} />);
    await userEvent.click(screen.getByRole("button", { name: /отметить выполненной/i }));
    await userEvent.click(screen.getByRole("button", { name: /подтвердить выполнение/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/заполните заметки о выполнении/i);
    expect(onSubmit).not.toHaveBeenCalled();

    await userEvent.type(screen.getByLabelText(/заметки о выполнении/i), "Replaced junction box");
    await userEvent.click(screen.getByRole("button", { name: /подтвердить выполнение/i }));
    expect(onSubmit).toHaveBeenCalledWith({ status: "COMPLETED", resolution_notes: "Replaced junction box" });
  });

  it("does not offer start without an assignee", () => {
    render(<TaskStatusControl task={{ ...base, status: "OPEN", assignee: null }} canWork pending={false} onSubmit={vi.fn()} />);
    expect(screen.queryByRole("button", { name: /начать работу/i })).not.toBeInTheDocument();
    expect(screen.getByText(/назначьте исполнителя/i)).toBeInTheDocument();
  });

  it("hides controls for users who cannot work on the task", () => {
    render(<TaskStatusControl task={base} canWork={false} pending={false} onSubmit={vi.fn()} />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("shows completed tasks as read-only", () => {
    render(<TaskStatusControl task={{ ...base, status: "COMPLETED" }} canWork pending={false} onSubmit={vi.fn()} />);
    expect(screen.getByText(/только для чтения/i)).toBeInTheDocument();
  });
});
