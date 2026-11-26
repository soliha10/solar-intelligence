import { CheckCircle2, CircleSlash, Play, RotateCcw, UserCheck } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, Textarea } from "@/components/ui/form";
import type { MaintenanceTask, TaskStatus } from "@/types/api";
import { TASK_TRANSITIONS } from "@/utils/labels";

const ACTIONS: Partial<Record<TaskStatus, { label: string; icon: typeof Play }>> = {
  IN_PROGRESS: { label: "Start work", icon: Play },
  COMPLETED: { label: "Mark as completed", icon: CheckCircle2 },
  CANCELLED: { label: "Cancel task", icon: CircleSlash },
  OPEN: { label: "Reopen", icon: RotateCcw },
  ASSIGNED: { label: "Back to assigned", icon: UserCheck },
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
  const [completing, setCompleting] = useState(false);
  const [notes, setNotes] = useState(task.resolution_notes ?? "");
  const [error, setError] = useState<string | null>(null);

  const next = TASK_TRANSITIONS[task.status].filter((s) => {
    // Starting or assigning needs an assignee; "Back to assigned" only makes sense when one exists.
    if ((s === "IN_PROGRESS" || s === "ASSIGNED") && !task.assignee) return false;
    return true;
  });

  if (!canWork) {
    return <p className="text-sm text-muted">Only the assigned specialist or a plant manager can update this task.</p>;
  }
  if (next.length === 0) {
    return <p className="text-sm text-muted">This task is {task.status === "COMPLETED" ? "completed and read-only" : "closed"}.</p>;
  }

  if (completing) {
    return (
      <div className="space-y-3">
        <Field label="Resolution notes" required error={error ?? undefined}>
          {(p) => (
            <Textarea
              {...p}
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="What was done, parts replaced, verification performed…"
            />
          )}
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="outline" size="sm" onClick={() => setCompleting(false)}>
            Back
          </Button>
          <Button
            size="sm"
            loading={pending}
            onClick={() => {
              if (!notes.trim()) return setError("Resolution notes are required to complete a task");
              setError(null);
              onSubmit({ status: "COMPLETED", resolution_notes: notes.trim() });
            }}
          >
            <CheckCircle2 /> Confirm completion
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
            <Icon /> {action.label}
          </Button>
        );
      })}
      {!task.assignee && task.status === "OPEN" && (
        <p className="w-full text-xs text-subtle">Assign a specialist before work can start.</p>
      )}
    </div>
  );
}
