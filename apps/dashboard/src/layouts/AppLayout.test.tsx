import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/primitives";
import { AppLayout } from "./AppLayout";

vi.mock("@/features/auth/AuthContext", () => ({
  useAuth: () => ({
    user: { id: 1, full_name: "Demo Pilot", email: "pilot@example.com", role: "DRONE_OPERATOR", is_active: true, created_at: "" },
    logout: vi.fn(),
    can: () => true,
  }),
}));
vi.mock("@/hooks/queries", () => ({ useMeta: () => ({ data: undefined }), usePlants: () => ({ data: undefined }) }));

function renderAt(path: string) {
  window.history.pushState({}, "", path);
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <TooltipProvider>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="*" element={<AppLayout />} />
          </Routes>
        </MemoryRouter>
      </TooltipProvider>
    </QueryClientProvider>,
  );
}

describe("main navigation", () => {
  it("links to every module, with the digital twin and missions first", () => {
    renderAt("/");
    const nav = screen.getByRole("navigation", { name: "Основная навигация" });
    const links = Array.from(nav.querySelectorAll("a")).map((a) => [a.textContent?.trim(), a.getAttribute("href")]);
    expect(links).toEqual([
      ["Сводка", "/"],
      ["Цифровой двойник 3D", "/twin"],
      ["Миссии дронов", "/missions"],
      ["СЭС", "/plants"],
      ["Плановые инспекции", "/inspections"],
      ["Заявки O&M", "/maintenance"],
      ["ИИ-диагностика", "/ai"],
      ["Дефекты", "/defects"],
      ["ГИС-карта", "/map"],
      ["Отчёты", "/reports"],
    ]);
  });

  it("shows roadmap modules as disabled, not as links", () => {
    renderAt("/");
    for (const name of ["SCADA и энергия", "Предиктивная аналитика", "Умный ангар", "PX4 / реальный дрон"]) {
      const item = screen.getByText(name).closest("li");
      expect(item).toHaveAttribute("aria-disabled", "true");
      expect(item?.querySelector("a")).toBeNull();
    }
  });

  it("highlights the 3D twin (not Solar Plants) on a plant twin URL", () => {
    renderAt("/plants/3/twin");
    expect(screen.getByRole("link", { name: "Цифровой двойник 3D" }).className).toContain("bg-primary-soft");
    expect(screen.getByRole("link", { name: "СЭС" }).className).not.toContain("bg-primary-soft");
  });
});
