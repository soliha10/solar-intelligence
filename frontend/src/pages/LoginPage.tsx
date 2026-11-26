import { Flame, MapPinned, ScanSearch, Wrench } from "lucide-react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "@/features/auth/AuthContext";
import { LoginForm } from "@/features/auth/LoginForm";

const HIGHLIGHTS = [
  { icon: ScanSearch, title: "Drone inspections", text: "Organise RGB and thermal survey imagery per plant and flight." },
  { icon: Flame, title: "Diagnostics workflow", text: "Pluggable diagnostics pipeline — demo provider until a validated model is integrated." },
  { icon: MapPinned, title: "Digital twin map", text: "See geolocated findings on the plant's site map." },
  { icon: Wrench, title: "O&M management", text: "Turn findings into assigned, tracked maintenance work." },
];

export default function LoginPage() {
  const { user, login } = useAuth();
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
            <p className="font-semibold">Solar Intelligence Platform</p>
            <p className="text-xs text-subtle">Inspection, diagnostics & O&M</p>
          </div>
        </div>
        <div className="relative max-w-lg">
          <h1 className="text-3xl font-semibold leading-tight tracking-tight">
            From drone imagery to maintenance action — in one workflow.
          </h1>
          <ul className="mt-8 space-y-5">
            {HIGHLIGHTS.map(({ icon: Icon, title, text }) => (
              <li key={title} className="flex gap-3">
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border-strong bg-surface-2">
                  <Icon className="h-4 w-4 text-primary" aria-hidden />
                </span>
                <div>
                  <p className="text-sm font-medium">{title}</p>
                  <p className="text-sm text-muted">{text}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-xs text-subtle">MVP build · diagnostics run in simulated demo mode</p>
      </section>

      <section className="flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <img src="/logo.svg" alt="" className="h-9 w-9" />
            <p className="font-semibold">Solar Intelligence Platform</p>
          </div>
          <h2 className="text-xl font-semibold">Sign in</h2>
          <p className="mb-6 mt-1 text-sm text-muted">Use your organisation account to continue.</p>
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
