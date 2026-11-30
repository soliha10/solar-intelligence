// Drone-side mission handling: listens on the drone-sim event channel, takes assigned missions from the platform,
// launches from the (simulated) DJI Dock 3 and flies them (the flight itself runs in TwinScene "pilot" mode).
import { useCallback, useEffect, useRef, useState } from "react";
import { tr } from "./i18n";
import { toast } from "sonner";
import type { MissionDetail, TwinEvent } from "@si/contracts/twin";
import { useDroneSimSocket, useTwinSocket } from "@si/twin-core/hooks/useTwinSocket";
import { apiErrorMessage } from "@si/twin-core/services/http";
import { missionsApi, twinApi } from "@si/twin-core/services/twinApi";
import { useTwinStore, type ConnectionState } from "@si/twin-core/store/twinStore";
import { holdDroneSimPresence } from "@si/twin-core/drone/pilotPresence";

const ACTIVE = ["RUNNING", "PAUSED", "RETURNING"];
/** Hangar roof opening + pre-flight checks before an assigned mission starts. */
export const HANGAR_LAUNCH_MS = 2500;

export type HangarState = "waiting" | "preparing" | "flying";

export function useDroneSim() {
  const [link, setLink] = useState<ConnectionState>("idle");
  const [hangar, setHangar] = useState<HangarState>("waiting");
  const [plantId, setPlantId] = useState<number | null>(null);
  const mission = useTwinStore((s) => s.mission);
  const adopting = useRef<number | null>(null);
  const launchTimer = useRef<ReturnType<typeof setTimeout>>();
  // While this page is open it is the pilot; the dashboard only observes.
  useEffect(() => holdDroneSimPresence(), []);

  const adopt = useCallback(async (m: MissionDetail) => {
    const current = useTwinStore.getState().mission;
    if (current && current.id !== m.id && ACTIVE.includes(current.status)) return; // one mission at a time
    if (adopting.current === m.id || m.flown_by_server) return; // demo-scenario missions are flown by the server
    adopting.current = m.id;
    try {
      if (useTwinStore.getState().plantId !== m.plant_id) useTwinStore.getState().loadTwin(await twinApi.twin(m.plant_id));
      setPlantId(m.plant_id);
      let detail = m.waypoints?.length ? m : await missionsApi.get(m.id);
      useTwinStore.getState().setMission(detail);
      if (detail.status === "PLANNED") {
        setHangar("preparing");
        await new Promise<void>((r) => (launchTimer.current = setTimeout(r, HANGAR_LAUNCH_MS)));
        detail = await missionsApi.action(detail.id, "start");
        useTwinStore.getState().setMission(detail);
        toast.success(tr("toast.takeoff", { code: detail.code }));
      }
      setHangar(ACTIVE.includes(detail.status) ? "flying" : "waiting");
    } catch (e) {
      toast.error(tr("toast.missionError", { code: m.code, error: apiErrorMessage(e) }));
      setHangar("waiting");
    } finally {
      adopting.current = null;
    }
  }, []);

  // Resume an active mission (or pick up a planned one) after a reload.
  useEffect(() => {
    (async () => {
      try {
        const page = await missionsApi.list({ page_size: 20, sort: "-created_at" });
        const own = page.items.filter((m) => !m.flown_by_server);
        const pick = own.find((m) => ACTIVE.includes(m.status)) ?? own.find((m) => m.status === "PLANNED");
        if (pick) await adopt(await missionsApi.get(pick.id));
      } catch (e) {
        toast.error(apiErrorMessage(e));
      }
    })();
    return () => clearTimeout(launchTimer.current);
  }, [adopt]);

  const onEvent = useCallback(
    (e: TwinEvent) => {
      if (e.type === "mission.assigned") void adopt(e.data);
      else if (e.type === "mission.status") {
        const cur = useTwinStore.getState().mission;
        if (cur?.id === e.data.id) useTwinStore.getState().applyEvent(e);
        else if (e.data.status === "RUNNING") void missionsApi.get(e.data.id).then(adopt).catch(() => undefined);
      }
    },
    [adopt],
  );
  useDroneSimSocket(onEvent, setLink);

  const missionId = mission && (ACTIVE.includes(mission.status) || mission.status === "PLANNED") ? mission.id : null;
  useTwinSocket(plantId, missionId);

  useEffect(() => {
    if (!mission) return;
    if (ACTIVE.includes(mission.status)) setHangar("flying");
    else if (mission.status !== "PLANNED") setHangar("waiting");
  }, [mission?.status, mission]);

  return { link, hangar, mission };
}
