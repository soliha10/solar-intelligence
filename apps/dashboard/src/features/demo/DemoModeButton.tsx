import { useMutation } from "@tanstack/react-query";
import { Clapperboard } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/features/auth/AuthContext";
import { useT } from "@/i18n";
import { apiErrorMessage } from "@si/twin-core/services/http";
import { scenarioApi } from "./api";
import { demoStore, useDemo } from "./demoStore";

const CAN_RUN = new Set(["ADMIN", "PLANT_MANAGER"]);

/** Starts the 2-minute scenario: SCADA anomaly -> automatic mission -> defect -> work order -> report. */
export function DemoModeButton() {
  const t = useT();
  const { user } = useAuth();
  const demo = useDemo();
  const navigate = useNavigate();
  const start = useMutation({
    mutationFn: scenarioApi.start,
    onSuccess: (s) => {
      demoStore.begin(s);
      if (s.plant_id) navigate(`/plants/${s.plant_id}/twin`);
    },
    onError: (e) => toast.error(apiErrorMessage(e)),
  });
  if (!user || !CAN_RUN.has(user.role)) return null;
  if (demo.active && !demo.visible)
    return (
      <Button size="sm" variant="secondary" onClick={demoStore.show}>
        <Clapperboard /> {t("demo.button.show")}
      </Button>
    );
  return (
    <Button size="sm" className="demo-cta" onClick={() => start.mutate()} disabled={start.isPending || (demo.active && !demo.finished)}>
      <Clapperboard /> {demo.active && !demo.finished ? t("demo.button.running") : t("demo.button.start")}
    </Button>
  );
}
