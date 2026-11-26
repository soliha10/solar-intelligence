import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect } from "react";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";
import { SeverityBadge } from "@/components/common/badges";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/dialog";
import { Field, Input, Textarea } from "@/components/ui/form";
import { Select, toOptions } from "@/components/ui/select";
import { useCreateTask, usePlants, useUsers } from "@/hooks/queries";
import type { Severity, TaskPriority } from "@/types/api";
import { PRIORITIES, PRIORITY_LABEL } from "@/utils/labels";

export interface TaskFormModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Pre-links the task to a defect (plant is derived from it). */
  defect?: { id: number; title: string; plant_id: number; severity: Severity };
  /** Pre-selects a plant when creating a task without a defect. */
  plantId?: number;
}

const schema = z.object({
  plant_id: z.string().min(1, "Select a plant"),
  title: z.string().trim().min(3, "Title must be at least 3 characters").max(200),
  description: z.string().max(4000).optional(),
  priority: z.string(),
  assigned_to: z.string(),
  due_date: z.string(),
});
type Values = z.infer<typeof schema>;

export function TaskFormModal({ open, onOpenChange, defect, plantId }: TaskFormModalProps) {
  const create = useCreateTask();
  const plants = usePlants({ page_size: 100, sort: "name" });
  const specialists = useUsers("OM_SPECIALIST");

  const defaults: Values = {
    plant_id: String(defect?.plant_id ?? plantId ?? ""),
    title: defect ? `Investigate: ${defect.title}` : "",
    description: "",
    priority: "",
    assigned_to: "",
    due_date: "",
  };
  const {
    register,
    control,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: defaults });

  useEffect(() => {
    if (open) reset(defaults);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, defect?.id, plantId]);

  const submit = handleSubmit((v) =>
    create.mutate(
      {
        plant_id: Number(v.plant_id),
        defect_id: defect?.id ?? null,
        title: v.title,
        description: v.description || null,
        priority: (v.priority || null) as TaskPriority | null,
        assigned_to: v.assigned_to ? Number(v.assigned_to) : null,
        due_date: v.due_date || null,
      },
      { onSuccess: () => onOpenChange(false) },
    ),
  );

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Create maintenance task"
      description={defect ? "The task will be linked to the selected defect." : "Create a task for O&M work at a plant."}
      footer={
        <>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={submit} loading={create.isPending}>
            Create task
          </Button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4" noValidate>
        {defect && (
          <div className="flex items-center justify-between gap-3 rounded-md border border-border bg-surface-2 px-3 py-2 text-sm">
            <span className="truncate">
              <span className="text-subtle">Defect #{defect.id}:</span> {defect.title}
            </span>
            <SeverityBadge severity={defect.severity} />
          </div>
        )}
        <Field label="Plant" required error={errors.plant_id?.message}>
          {(p) => (
            <Controller
              control={control}
              name="plant_id"
              render={({ field }) => (
                <Select
                  {...p}
                  value={field.value}
                  onValueChange={field.onChange}
                  disabled={!!defect || !!plantId}
                  placeholder={plants.isLoading ? "Loading plants…" : "Select a plant"}
                  options={(plants.data?.items ?? []).map((pl) => ({ value: String(pl.id), label: pl.name }))}
                />
              )}
            />
          )}
        </Field>
        <Field label="Title" required error={errors.title?.message}>
          {(p) => <Input {...p} {...register("title")} />}
        </Field>
        <Field label="Description" error={errors.description?.message}>
          {(p) => <Textarea {...p} rows={3} placeholder="Work instructions, safety notes…" {...register("description")} />}
        </Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Priority" hint={defect ? "Auto derives from defect severity" : undefined}>
            {(p) => (
              <Controller
                control={control}
                name="priority"
                render={({ field }) => (
                  <Select
                    {...p}
                    value={field.value}
                    onValueChange={field.onChange}
                    allowAll={defect ? "Auto" : "Medium (default)"}
                    options={toOptions(PRIORITIES, PRIORITY_LABEL)}
                  />
                )}
              />
            )}
          </Field>
          <Field label="Assign to">
            {(p) => (
              <Controller
                control={control}
                name="assigned_to"
                render={({ field }) => (
                  <Select
                    {...p}
                    value={field.value}
                    onValueChange={field.onChange}
                    allowAll="Unassigned"
                    options={(specialists.data ?? []).map((u) => ({ value: String(u.id), label: u.full_name }))}
                  />
                )}
              />
            )}
          </Field>
          <Field label="Due date">{(p) => <Input {...p} type="date" {...register("due_date")} />}</Field>
        </div>
      </form>
    </Modal>
  );
}
