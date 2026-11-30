import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { Query } from "@/services/api";
import { apiErrorMessage } from "@si/twin-core/services/http";
import { t } from "@/i18n";
import { aiApi, missionsApi, type MissionAction } from "@si/twin-core/services/twinApi";

const onError = (e: unknown) => toast.error(apiErrorMessage(e));
const ACTIVE = ["RUNNING", "PAUSED", "RETURNING"];

export const useMissions = (q?: Query) =>
  useQuery({
    queryKey: ["missions", q],
    queryFn: () => missionsApi.list(q),
    placeholderData: keepPreviousData,
    refetchInterval: (query) => (query.state.data?.items.some((m) => ACTIVE.includes(m.status)) ? 3000 : false),
  });

export const useMission = (id: number) =>
  useQuery({
    queryKey: ["missions", "detail", id],
    queryFn: () => missionsApi.get(id),
    refetchInterval: (query) => (query.state.data && ACTIVE.includes(query.state.data.status) ? 2000 : false),
  });

export const useCaptures = (q: Query, live = false) =>
  useQuery({
    queryKey: ["captures", q],
    queryFn: () => missionsApi.captures(q),
    placeholderData: keepPreviousData,
    refetchInterval: live ? 3000 : false,
  });

export function useCreateMission() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: missionsApi.create,
    onSuccess: (m) => {
      toast.success(t("hook.missionPlanned", { code: m.code, n: m.total_panels }));
      return qc.invalidateQueries({ queryKey: ["missions"] });
    },
    onError,
  });
}

export function useMissionAction(id: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (action: MissionAction) => missionsApi.action(id, action),
    onSuccess: () => Promise.all(["missions", "dashboard", "inspections"].map((k) => qc.invalidateQueries({ queryKey: [k] }))),
    onError,
  });
}

export const useAiStatus = () => useQuery({ queryKey: ["ai", "status"], queryFn: aiApi.status, refetchInterval: 15000 });
export const useAiModels = () => useQuery({ queryKey: ["ai", "models"], queryFn: aiApi.models, retry: 1 });
export const useAiMetrics = () => useQuery({ queryKey: ["ai", "metrics"], queryFn: aiApi.metrics, retry: 1 });
