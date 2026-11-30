import { Loader2 } from "lucide-react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "@/features/auth/AuthContext";
import { useT } from "@/i18n";

export function ProtectedRoute() {
  const { user, loading } = useAuth();
  const location = useLocation();
  const t = useT();
  if (loading) {
    return (
      <div className="flex h-full items-center justify-center" aria-busy="true">
        <Loader2 className="h-6 w-6 animate-spin text-primary" aria-label={t("route.loading")} />
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  return <Outlet />;
}
