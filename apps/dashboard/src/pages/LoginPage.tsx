import { Flame, MapPinned, ScanSearch, Wrench } from "lucide-react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "@/features/auth/AuthContext";
import { LoginForm } from "@/features/auth/LoginForm";
import { useT, type MessageKey } from "@/i18n";

const HIGHLIGHTS = [
  { icon: ScanSearch, title: "page.login.hl.inspections.title", text: "page.login.hl.inspections.text" },
  { icon: Flame, title: "page.login.hl.diagnostics.title", text: "page.login.hl.diagnostics.text" },
  { icon: MapPinned, title: "page.login.hl.twin.title", text: "page.login.hl.twin.text" },
  { icon: Wrench, title: "page.login.hl.om.title", text: "page.login.hl.om.text" },
] as const satisfies readonly { icon: unknown; title: MessageKey; text: MessageKey }[];

export default function LoginPage() {
  const { user, login } = useAuth();
  const t = useT();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? "/";

  if (user) return <Navigate to={from} replace />;

  return (
    <div className="grid min-h-full lg:grid-cols-[1.1fr_1fr]">
      <section className="relative hidden overflow-hidden border-r border-border bg-surface lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.07]"
          style={{
            backgroundImage:
              "linear-gradient(var(--color-foreground) 1px, transparent 1px), linear-gradient(90deg, var(--color-foreground) 1px, transparent 1px)",
            backgroundSize: "44px 44px",
          }}
          aria-hidden
        />
        <div className="relative flex items-center gap-3">
          <img src="/logo.svg" alt="" className="h-9 w-9" />
          <div>
            <p className="font-semibold">SMART SOLAR INSPECTION &amp; MONITORING</p>
            <p className="text-xs text-subtle">{t("page.login.subtitle")}</p>
          </div>
        </div>
        <div className="relative max-w-lg">
          <h1 className="text-3xl font-semibold leading-tight tracking-tight">
            {t("page.login.headline")}
          </h1>
          <ul className="mt-8 space-y-5">
            {HIGHLIGHTS.map(({ icon: Icon, title, text }) => (
              <li key={title} className="flex gap-3">
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border-strong bg-surface-2">
                  <Icon className="h-4 w-4 text-primary" aria-hidden />
                </span>
                <div>
                  <p className="text-sm font-medium">{t(title)}</p>
                  <p className="text-sm text-muted">{t(text)}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-xs text-subtle">{t("page.login.footer")}</p>
      </section>

      <section className="flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <img src="/logo.svg" alt="" className="h-9 w-9" />
            <p className="font-semibold">SMART SOLAR INSPECTION &amp; MONITORING</p>
          </div>
          <h2 className="text-xl font-semibold">{t("page.login.title")}</h2>
          <p className="mb-6 mt-1 text-sm text-muted">{t("page.login.subtitle2")}</p>
          <LoginForm
            onSubmit={async (v) => {
              await login(v.email, v.password, v.remember);
              navigate(from, { replace: true });
            }}
          />
        </div>
      </section>
    </div>
  );
}
