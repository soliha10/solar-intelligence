import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useMemo } from "react";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";
import { SeverityBadge } from "@/components/common/badges";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/dialog";
import { Field, Input, Textarea } from "@/components/ui/form";
import { Select, toOptions } from "@/components/ui/select";
import { useCreateTask, usePlants, useUsers } from "@/hooks/queries";
import type { Severity, TaskPriority } from "@si/contracts/api";
import { PRIORITIES, PRIORITY_LABEL } from "@si/twin-core/utils/labels";
import { t as tr, useT } from "@/i18n";

export interface TaskFormModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Pre-links the task to a defect (plant is derived from it). */
  defect?: { id: number; title: string; plant_id: number; severity: Severity };
  /** Pre-selects a plant when creating a task without a defect. */
  plantId?: number;
}

const makeSchema = () =>
  z.object({
    plant_id: z.string().min(1, tr("maintenance.form.plantRequired")),
    title: z.string().trim().min(3, tr("maintenance.form.titleMin")).max(200),
    description: z.string().max(4000).optional(),
    priority: z.string(),
    assigned_to: z.string(),
    due_date: z.string(),
  });
type Values = z.infer<ReturnType<typeof makeSchema>>;

export function TaskFormModal({ open, onOpenChange, defect, plantId }: TaskFormModalProps) {
  const t = useT();
  const schema = useMemo(makeSchema, []);
  const create = useCreateTask();
  const plants = usePlants({ page_size: 100, sort: "name" });
  const specialists = useUsers("OM_SPECIALIST");

  const defaults: Values = {
    plant_id: String(defect?.plant_id ?? plantId ?? ""),
    title: defect ? t("maintenance.form.titlePrefix", { title: defect.title }) : "",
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
      title={t("maintenance.form.title")}
      description={defect ? t("maintenance.form.descDefect") : t("maintenance.form.descPlant")}
      footer={
        <>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t("maintenance.form.cancel")}
          </Button>
          <Button onClick={submit} loading={create.isPending}>
            {t("maintenance.form.submit")}
          </Button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-4" noValidate>
        {defect && (
          <div className="flex items-center justify-between gap-3 rounded-md border border-border bg-surface-2 px-3 py-2 text-sm">
            <span className="truncate">
              <span className="text-subtle">{t("maintenance.form.defect", { id: defect.id })}</span> {defect.title}
            </span>
            <SeverityBadge severity={defect.severity} />
          </div>
        )}
        <Field label={t("maintenance.form.plant")} required error={errors.plant_id?.message}>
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
                  placeholder={plants.isLoading ? t("maintenance.form.plantsLoading") : t("maintenance.form.plantPlaceholder")}
                  options={(plants.data?.items ?? []).map((pl) => ({ value: String(pl.id), label: pl.name }))}
                />
              )}
            />
          )}
        </Field>
        <Field label={t("maintenance.form.name")} required error={errors.title?.message}>
          {(p) => <Input {...p} {...register("title")} />}
        </Field>
        <Field label={t("maintenance.form.description")} error={errors.description?.message}>
          {(p) => <Textarea {...p} rows={3} placeholder={t("maintenance.form.descPlaceholder")} {...register("description")} />}
        </Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label={t("maintenance.form.priority")} hint={defect ? t("maintenance.form.priorityHint") : undefined}>
            {(p) => (
              <Controller
                control={control}
                name="priority"
                render={({ field }) => (
                  <Select
                    {...p}
                    value={field.value}
                    onValueChange={field.onChange}
                    allowAll={defect ? t("maintenance.form.auto") : t("maintenance.form.defaultPriority")}
                    options={toOptions(PRIORITIES, PRIORITY_LABEL)}
                  />
                )}
              />
            )}
          </Field>
          <Field label={t("maintenance.form.assignee")}>
            {(p) => (
              <Controller
                control={control}
                name="assigned_to"
                render={({ field }) => (
                  <Select
                    {...p}
                    value={field.value}
                    onValueChange={field.onChange}
                    allowAll={t("maintenance.unassigned")}
                    options={(specialists.data ?? []).map((u) => ({ value: String(u.id), label: u.full_name }))}
                  />
                )}
              />
            )}
          </Field>
          <Field label={t("maintenance.form.due")}>{(p) => <Input {...p} type="date" {...register("due_date")} />}</Field>
        </div>
      </form>
    </Modal>
  );
}
