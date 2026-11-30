import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { App } from "./App";
import { DEFECT_LABEL, MISSION_STATUS_LABEL } from "./labels";

describe("drone-sim", () => {
  it("asks for the service account before connecting", () => {
    render(<App />);
    expect(screen.getByText("Подключение к платформе")).toBeInTheDocument();
    expect(screen.getByDisplayValue("admin123")).toBeInTheDocument();
  });

  it("has Russian labels for every mission status and AI defect type", () => {
    expect(Object.values(MISSION_STATUS_LABEL).every((v) => /[А-Яа-я]/.test(v))).toBe(true);
    expect(Object.keys(DEFECT_LABEL)).toHaveLength(10);
  });
});
