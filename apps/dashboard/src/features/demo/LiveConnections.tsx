import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { connect } from "@si/twin-core/hooks/useTwinSocket";
import { wsUrl } from "@si/twin-core/services/twinApi";
import { usePlants } from "@/hooks/queries";
import { liveBus } from "./liveBus";

const REFRESH_ON = new Set(["defect.created", "task.created", "task.updated", "report.created", "mission.status", "scada.anomaly"]);
const ROOTS = ["defects", "dashboard", "plants", "maintenance", "reports", "inspections", "missions", "activity"];

/**
 * Keeps one event subscription per plant open while the operator is signed in, publishes the events on the
 * in-app bus and refreshes list queries, so every page updates live without a reload.
 */
export function LiveConnections() {
  const plants = usePlants({ page_size: 100, sort: "name" });
  const qc = useQueryClient();
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const ids = (plants.data?.items ?? []).map((p) => p.id).join(",");

  useEffect(() => {
    if (!ids) return;
    const closers = ids.split(",").map(Number).map((id) =>
      connect(
        wsUrl(`plants/${id}`),
        (event) => {
          liveBus.publish(event, id);
          if (REFRESH_ON.has(event.type)) {
            clearTimeout(timer.current);
            timer.current = setTimeout(() => ROOTS.forEach((r) => void qc.invalidateQueries({ queryKey: [r] })), 600);
          }
        },
        () => undefined,
        () => undefined,
      ),
    );
    return () => {
      closers.forEach((c) => c());
      clearTimeout(timer.current);
    };
  }, [ids, qc]);
  return null;
}
