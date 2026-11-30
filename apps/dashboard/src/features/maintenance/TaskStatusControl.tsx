import { CheckCircle2, CircleSlash, Play, RotateCcw, UserCheck } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, Textarea } from "@/components/ui/form";
import type { MaintenanceTask, TaskStatus } from "@si/contracts/api";
import { TASK_TRANSITIONS } from "@si/twin-core/utils/labels";
import { useT } from "@/i18n";
import { localized } from "@si/twin-core/i18n";

const ACTION_LABEL = localized({
  IN_PROGRESS: { ru: "Начать работу", uz: "Ishni boshlash", en: "Start work" },
  COMPLETED: { ru: "Отметить выполненной", uz: "Bajarilgan deb belgilash", en: "Mark as completed" },
  CANCELLED: { ru: "Отменить заявку", uz: "Arizani bekor qilish", en: "Cancel work order" },
  OPEN: { ru: "Открыть повторно", uz: "Qayta ochish", en: "Reopen" },
  ASSIGNED: { ru: "Вернуть в «Назначена»", uz: "«Tayinlangan» holatiga qaytarish", en: "Return to \"Assigned\"" },
});

const ACTIONS: Partial<Record<TaskStatus, { label: () => string; icon: typeof Play }>> = {
  IN_PROGRESS: { label: () => ACTION_LABEL.IN_PROGRESS, icon: Play },
  COMPLETED: { label: () => ACTION_LABEL.COMPLETED, icon: CheckCircle2 },
  CANCELLED: { label: () => ACTION_LABEL.CANCELLED, icon: CircleSlash },
  OPEN: { label: () => ACTION_LABEL.OPEN, icon: RotateCcw },
  ASSIGNED: { label: () => ACTION_LABEL.ASSIGNED, icon: UserCheck },
};

interface Props {
  task: MaintenanceTask;
  /** Whether the current user may change status (manager or assigned specialist). */
  canWork: boolean;
  pending: boolean;
  onSubmit: (body: { status: TaskStatus; resolution_notes?: string }) => void;
}

/** Status transition buttons that follow the backend state machine. */
export function TaskStatusControl({ task, canWork, pending, onSubmit }: Props) {
  const t = useT();
  const [completing, setCompleting] = useState(false);
  const [notes, setNotes] = useState(task.resolution_notes ?? "");
  const [error, setError] = useState<string | null>(null);

  const next = TASK_TRANSITIONS[task.status].filter((s) => {
    // Starting or assigning needs an assignee; "Вернуть в «Назначена»" only makes sense when one exists.
    if ((s === "IN_PROGRESS" || s === "ASSIGNED") && !task.assignee) return false;
    return true;
  });

  if (!canWork) {
    return <p className="text-sm text-muted">{t("maintenance.status.notAllowed")}</p>;
  }
  if (next.length === 0) {
    return <p className="text-sm text-muted">{task.status === "COMPLETED" ? t("maintenance.status.completed") : t("maintenance.status.closed")}</p>;
  }

  if (completing) {
    return (
      <div className="space-y-3">
        <Field label={t("maintenance.status.notes")} required error={error ?? undefined}>
          {(p) => (
            <Textarea
              {...p}
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={t("maintenance.status.notesPlaceholder")}
            />
          )}
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="outline" size="sm" onClick={() => setCompleting(false)}>
            {t("maintenance.status.back")}
          </Button>
          <Button
            size="sm"
            loading={pending}
            onClick={() => {
              if (!notes.trim()) return setError(t("maintenance.status.notesRequired"));
              setError(null);
              onSubmit({ status: "COMPLETED", resolution_notes: notes.trim() });
            }}
          >
            <CheckCircle2 /> {t("maintenance.status.confirm")}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap gap-2">
      {next.map((status) => {
        const action = ACTIONS[status];
        if (!action) return null;
        const Icon = action.icon;
        return (
          <Button
            key={status}
            size="sm"
            variant={status === "COMPLETED" || status === "IN_PROGRESS" ? "primary" : status === "CANCELLED" ? "outline" : "secondary"}
            disabled={pending}
            onClick={() => (status === "COMPLETED" ? setCompleting(true) : onSubmit({ status }))}
          >
            <Icon /> {action.label()}
          </Button>
        );
      })}
      {!task.assignee && task.status === "OPEN" && (
        <p className="w-full text-xs text-subtle">{t("maintenance.status.assignFirst")}</p>
      )}
    </div>
  );
}
