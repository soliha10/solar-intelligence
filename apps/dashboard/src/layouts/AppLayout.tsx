import { LanguageSwitcher } from "@si/twin-core/i18n/LanguageSwitcher";
import { DemoBadge } from "@/components/common/badges";
import { DefectAlerts } from "@/features/demo/DefectAlerts";
import { DemoModeButton } from "@/features/demo/DemoModeButton";
import { DemoOverlay } from "@/features/demo/DemoOverlay";
import { LiveConnections } from "@/features/demo/LiveConnections";
import {
  BarChart3,
  Box,
  BrainCircuit,
  Bug,
  Cpu,
  FileText,
  LayoutDashboard,
  LogOut,
  Map,
  Menu,
  Plane,
  ScanSearch,
  SunMedium,
  Warehouse,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { Button } from "@/components/ui/button";
import {
  Badge,
  DropdownContent,
  DropdownItem,
  DropdownLabel,
  DropdownMenu,
  DropdownSeparator,
  DropdownTrigger,
} from "@/components/ui/primitives";
import { useAuth } from "@/features/auth/AuthContext";
import { useMeta } from "@/hooks/queries";
import { t } from "@/i18n";
import type { MessageKey } from "@/i18n";
import { cn } from "@/utils/cn";
import { ROLE_LABEL } from "@si/twin-core/utils/labels";

interface NavItem {
  to: string;
  key: MessageKey;
  icon: LucideIcon;
}

const OPERATIONS: NavItem[] = [
  { to: "/", key: "nav.dashboard", icon: LayoutDashboard },
  { to: "/twin", key: "nav.twin", icon: Box },
  { to: "/missions", key: "nav.missions", icon: Plane },
  { to: "/plants", key: "nav.plants", icon: SunMedium },
  { to: "/inspections", key: "nav.inspections", icon: ScanSearch },
  { to: "/maintenance", key: "nav.maintenance", icon: Wrench },
];
const ANALYSIS: NavItem[] = [
  { to: "/ai", key: "nav.ai", icon: BrainCircuit },
  { to: "/defects", key: "nav.defects", icon: Bug },
  { to: "/map", key: "nav.map", icon: Map },
  { to: "/reports", key: "nav.reports", icon: FileText },
];
// Future modules from the product roadmap; shown disabled, not as working features.
const ROADMAP: { key: MessageKey; icon: LucideIcon }[] = [
  { key: "nav.scada", icon: Cpu },
  { key: "nav.predictive", icon: BarChart3 },
  { key: "nav.hangar", icon: Warehouse },
  { key: "nav.px4", icon: Plane },
];

const TWIN_PATH = /^\/plants\/\d+\/twin/;

/** /plants/:id/twin belongs to the digital twin nav item, not to the plants item. */
function activeFor(to: string, isActive: boolean): boolean {
  const onTwin = TWIN_PATH.test(window.location.pathname);
  if (to === "/twin") return isActive || onTwin;
  if (to === "/plants") return isActive && !onTwin;
  return isActive;
}

function NavSection({ title, items, onNavigate }: { title: MessageKey; items: NavItem[]; onNavigate: () => void }) {
  return (
    <div>
      <p className="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-subtle">{t(title)}</p>
      <ul className="space-y-0.5">
        {items.map(({ to, key, icon: Icon }) => (
          <li key={to}>
            <NavLink
              to={to}
              end={to === "/"}
              onClick={onNavigate}
              className={({ isActive }) =>
                cn(
                  "flex items-center gap-2.5 rounded-md px-3 py-2 text-sm transition-colors",
                  activeFor(to, isActive) ? "bg-primary-soft text-foreground" : "text-muted hover:bg-surface-2 hover:text-foreground",
                )
              }
            >
              {({ isActive }) => (
                <>
                  <Icon className={cn("h-4 w-4", activeFor(to, isActive) && "text-primary")} aria-hidden />
                  {t(key)}
                </>
              )}
            </NavLink>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Sidebar({ onNavigate }: { onNavigate: () => void }) {
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-14 items-center gap-2.5 border-b border-border px-4">
        <img src="/logo.svg" alt="" className="h-7 w-7" />
        <div className="leading-tight">
          <p className="text-sm font-semibold">{t("app.name")}</p>
          <p className="text-[10px] text-subtle">{t("app.tagline")}</p>
        </div>
      </div>
      <nav className="flex-1 space-y-5 overflow-y-auto px-2 py-4" aria-label={t("layout.mainNav")}>
        <NavSection title="nav.section.operations" items={OPERATIONS} onNavigate={onNavigate} />
        <NavSection title="nav.section.analysis" items={ANALYSIS} onNavigate={onNavigate} />
        <div>
          <p className="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-subtle">
            {t("nav.section.roadmap")}
          </p>
          <ul className="space-y-0.5">
            {ROADMAP.map(({ key, icon: Icon }) => (
              <li
                key={key}
                className="flex cursor-not-allowed items-center justify-between gap-2 rounded-md px-3 py-2 text-sm text-subtle"
                aria-disabled="true"
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4" aria-hidden />
                  {t(key)}
                </span>
                <span className="text-[10px] uppercase tracking-wide">{t("common.comingSoon")}</span>
              </li>
            ))}
          </ul>
        </div>
      </nav>
    </div>
  );
}

function DiagnosticsModeIndicator() {
  const { data } = useMeta();
  if (!data) return null;
  return data.diagnostics_provider.is_simulated ? (
    <Badge tone="warning" className="hidden sm:inline-flex">
      <Plane className="h-3 w-3" /> {t("layout.diagnostics.demoProvider")}
    </Badge>
  ) : (
    <Badge tone="warning" className="hidden sm:inline-flex">
      <Plane className="h-3 w-3" /> {t("layout.diagnostics.simulatedDrone")}
    </Badge>
  );
}

export function AppLayout() {
  const { user, logout } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();
  useEffect(() => setMobileOpen(false), [location.pathname]);

  const initials = user?.full_name
    .split(" ")
    .map((p) => p[0])
    .slice(0, 2)
    .join("");

  return (
    <div className="flex h-full">
      <aside className="hidden w-60 shrink-0 border-r border-border bg-surface lg:block">
        <Sidebar onNavigate={() => undefined} />
      </aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/60" onClick={() => setMobileOpen(false)} aria-hidden />
          <aside className="absolute inset-y-0 left-0 w-64 border-r border-border bg-surface">
            <Sidebar onNavigate={() => setMobileOpen(false)} />
          </aside>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border bg-surface/80 px-4 backdrop-blur lg:px-6">
          <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setMobileOpen(true)} aria-label={t("layout.openNav")}>
            <Menu />
          </Button>
          <div className="flex flex-1 items-center gap-2">
            <DemoBadge label={t("layout.demoData.label")} tooltip={t("layout.demoData.tooltip")} />
            <DiagnosticsModeIndicator />
          </div>
          <LanguageSwitcher />
          <DemoModeButton />
          <DropdownMenu>
            <DropdownTrigger asChild>
              <button className="flex items-center gap-2.5 rounded-md px-2 py-1 hover:bg-surface-2 cursor-pointer" aria-label={t("layout.accountMenu")}>
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-surface-3 text-xs font-semibold text-primary">
                  {initials}
                </span>
                <span className="hidden text-left leading-tight sm:block">
                  <span className="block text-sm">{user?.full_name}</span>
                  <span className="block text-[11px] text-subtle">{user && ROLE_LABEL[user.role]}</span>
                </span>
              </button>
            </DropdownTrigger>
            <DropdownContent>
              <DropdownLabel>{user?.email}</DropdownLabel>
              <DropdownSeparator />
              <DropdownItem onSelect={logout}>
                <LogOut /> {t("auth.signOut")}
              </DropdownItem>
            </DropdownContent>
          </DropdownMenu>
        </header>
        <main className="flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-[1400px] px-4 py-6 lg:px-8">
            <Outlet />
          </div>
        </main>
        <LiveConnections />
        <DefectAlerts />
      </div>
      {/* The demo caption is a docked column, so it never covers the 3D twin or the page. */}
      <DemoOverlay />
    </div>
  );
}
