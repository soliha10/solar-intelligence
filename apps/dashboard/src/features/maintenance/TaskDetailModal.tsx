import { crewLabel } from "./crews";
import { History } from "lucide-react";
import { Link } from "react-router-dom";
import { PriorityBadge, SeverityBadge, TaskStatusBadge } from "@/components/common/badges";
import { DetailList } from "@/components/common/layout-parts";
import { ErrorState } from "@/components/common/states";
import { Modal } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/form";
import { Skeleton } from "@/components/ui/primitives";
import { Select, toOptions } from "@/components/ui/select";
import { useAuth } from "@/features/auth/AuthContext";
import { useActivity, useTask, useUpdateTask, useUsers } from "@/hooks/queries";
import type { Activity, TaskPriority } from "@si/contracts/api";
import { t as tr, useT } from "@/i18n";
import { formatDate, formatDateTime } from "@/utils/format";
import { PRIORITIES, PRIORITY_LABEL, TASK_STATUS_LABEL } from "@si/twin-core/utils/labels";
import { TaskStatusControl } from "./TaskStatusControl";

function describe(a: Activity): string {
  const d = a.details ?? {};
  const status = d.status as { from?: string; to?: string } | undefined;
  if (status?.to) {
    const from = TASK_STATUS_LABEL[status.from as keyof typeof TASK_STATUS_LABEL] ?? status.from;
    const to = TASK_STATUS_LABEL[status.to as keyof typeof TASK_STATUS_LABEL] ?? status.to;
    return tr("maintenance.history.status", { from: from ?? "", to: to ?? "" });
  }
  if (a.action === "created") return tr("maintenance.history.created");
  if (d.assigned_to) return tr("maintenance.history.assignee");
  if (Array.isArray(d.fields)) return tr("maintenance.history.changed", { fields: (d.fields as string[]).join(", ").replaceAll("_", " ") });
  return a.action.replaceAll("_", " ");
}

export function TaskDetailModal({ taskId, onClose }: { taskId: number | null; onClose: () => void }) {
  const t = useT();
  const { user, can } = useAuth();
  const { data: task, isLoading, error, refetch } = useTask(taskId);
  const update = useUpdateTask(taskId ?? 0);
  const history = useActivity({ entity_type: "MAINTENANCE_TASK", entity_id: taskId ?? undefined, limit: 50 });
  const isManager = can("task:manage");
  const specialists = useUsers("OM_SPECIALIST");
  const canWork = !!task && (isManager || (can("task:work") && task.assignee?.id === user?.id));
  const editable = isManager && !!task && task.status !== "COMPLETED";

  return (
    <Modal open={taskId !== null} onOpenChange={(o) => !o && onClose()} title={task ? t("maintenance.detail.title", { id: task.id }) : t("maintenance.detail.titleFallback")} size="lg">
      {isLoading ? (
        <div className="space-y-3">
          <Skeleton className="h-6 w-2/3" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : error || !task ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : (
        <div className="space-y-6">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <TaskStatusBadge status={task.status} />
              <PriorityBadge priority={task.priority} />
            </div>
            <h3 className="mt-2 text-base font-semibold">{task.title}</h3>
            {task.description && <p className="mt-1 whitespace-pre-line text-sm text-muted">{task.description}</p>}
          </div>

          <DetailList
            items={[
              { label: t("maintenance.detail.plant"), value: <Link className="text-primary hover:underline" to={`/plants/${task.plant.id}`}>{task.plant.name}</Link> },
              {
                label: t("maintenance.detail.defect"),
                value: task.defect ? (
                  <span className="flex flex-wrap items-center gap-2">
                    <Link className="text-primary hover:underline" to={`/defects?search=${encodeURIComponent(task.defect.title)}`}>
                      #{task.defect.id} {task.defect.title}
                    </Link>
                    <SeverityBadge severity={task.defect.severity} />
                  </span>
                ) : (
                  t("maintenance.detail.noDefect")
                ),
              },
              { label: t("maintenance.detail.author"), value: task.creator?.full_name ?? "-" },
              { label: t("maintenance.detail.created"), value: formatDateTime(task.created_at) },
              { label: t("maintenance.detail.completed"), value: formatDateTime(task.completed_at) },
              { label: t("maintenance.detail.due"), value: editable ? null : formatDate(task.due_date) },
            ].filter((i) => i.value !== null)}
          />

          {editable ? (
            <div className="grid gap-4 rounded-lg border border-border bg-surface-2 p-4 sm:grid-cols-3">
              <Field label={t("maintenance.detail.assignee")}>
                {(p) => (
                  <Select
                    {...p}
                    value={task.assignee ? String(task.assignee.id) : ""}
                    onValueChange={(v) => update.mutate({ assigned_to: v ? Number(v) : null })}
                    allowAll={t("maintenance.unassigned")}
                    disabled={update.isPending}
                    options={(specialists.data ?? []).map((u) => ({ value: String(u.id), label: u.full_name }))}
                  />
                )}
              </Field>
              <Field label={t("maintenance.detail.priority")}>
                {(p) => (
                  <Select
                    {...p}
                    value={task.priority}
                    onValueChange={(v) => update.mutate({ priority: v as TaskPriority })}
                    disabled={update.isPending}
                    options={toOptions(PRIORITIES, PRIORITY_LABEL)}
                  />
                )}
              </Field>
              <Field label={t("maintenance.detail.due")}>
                {(p) => (
                  <Input
                    {...p}
                    type="date"
                    defaultValue={task.due_date ?? ""}
                    key={task.due_date ?? "none"}
                    onBlur={(e) => e.target.value !== (task.due_date ?? "") && update.mutate({ due_date: e.target.value || null })}
                  />
                )}
              </Field>
            </div>
          ) : (
            <DetailList items={[{ label: t("maintenance.detail.assignee"), value: task.assignee?.full_name ?? t("maintenance.unassigned") }, ...(task.crew ? [{ label: t("maintenance.detail.crew"), value: crewLabel(task.crew) }] : [])]} />
          )}

          {task.resolution_notes && (
            <div>
              <p className="text-xs text-subtle">{t("maintenance.detail.notes")}</p>
              <p className="mt-1 whitespace-pre-line rounded-md border border-border bg-surface-2 p-3 text-sm">{task.resolution_notes}</p>
            </div>
          )}

          <section>
            <h4 className="mb-2 text-sm font-semibold">{t("maintenance.detail.changeStatus")}</h4>
            <TaskStatusControl
              key={task.status}
              task={task}
              canWork={canWork}
              pending={update.isPending}
              onSubmit={(body) => update.mutate(body)}
            />
          </section>

          <section>
            <h4 className="mb-2 flex items-center gap-2 text-sm font-semibold">
              <History className="h-4 w-4 text-muted" /> {t("maintenance.detail.history")}
            </h4>
            {history.isLoading ? (
              <Skeleton className="h-16 w-full" />
            ) : (
              <ol className="space-y-2 border-l border-border pl-4">
                {(history.data ?? []).map((a) => (
                  <li key={a.id} className="text-sm">
                    <span className="text-foreground">{describe(a)}</span>
                    <span className="text-subtle">
                      {" "}
                      · {a.user?.full_name ?? t("maintenance.detail.system")} · {formatDateTime(a.created_at)}
                    </span>
                  </li>
                ))}
                {history.data?.length === 0 && <li className="text-sm text-muted">{t("maintenance.detail.noHistory")}</li>}
              </ol>
            )}
          </section>
        </div>
      )}
    </Modal>
  );
}
