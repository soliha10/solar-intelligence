import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useMemo } from "react";
import { Controller, useForm } from "react-hook-form";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/dialog";
import { Field, Input, Textarea } from "@/components/ui/form";
import { Select, toOptions } from "@/components/ui/select";
import { usePlants, useSaveInspection } from "@/hooks/queries";
import type { InspectionDetail, InspectionType } from "@si/contracts/api";
import { t as tr, useT } from "@/i18n";
import { todayIso } from "@/utils/format";
import { INSPECTION_TYPE_LABEL, INSPECTION_TYPES } from "@si/twin-core/utils/labels";

const makeSchema = () =>
  z.object({
    plant_id: z.number({ invalid_type_error: tr("inspections.form.plantRequired") }).int().positive(tr("inspections.form.plantRequired")),
    title: z.string().trim().min(3, tr("inspections.form.titleMin")).max(200, tr("inspections.form.titleMax")),
    description: z.string().max(4000, tr("inspections.form.descMax")).optional(),
    inspection_type: z.enum(["RGB", "THERMAL", "RGB_AND_THERMAL"]),
    inspection_date: z.string().min(1, tr("inspections.form.dateRequired")),
  });

type FormValues = z.infer<ReturnType<typeof makeSchema>>;

interface Props {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  defaultPlantId?: number;
  inspection?: InspectionDetail;
}

function defaults(defaultPlantId?: number, inspection?: InspectionDetail): FormValues {
  return {
    plant_id: inspection?.plant_id ?? defaultPlantId ?? 0,
    title: inspection?.title ?? "",
    description: inspection?.description ?? "",
    inspection_type: inspection?.inspection_type ?? "RGB_AND_THERMAL",
    inspection_date: inspection?.inspection_date ?? todayIso(),
  };
}

export function InspectionFormModal({ open, onOpenChange, defaultPlantId, inspection }: Props) {
  const t = useT();
  const schema = useMemo(makeSchema, []);
  const editing = !!inspection;
  const navigate = useNavigate();
  const plants = usePlants({ page_size: 100, sort: "name" });
  const save = useSaveInspection(inspection?.id);
  const typeLocked = editing && inspection.total_images > 0;
  const plantLocked = editing || defaultPlantId !== undefined;

  const {
    register,
    control,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: defaults(defaultPlantId, inspection) });

  useEffect(() => {
    if (open) reset(defaults(defaultPlantId, inspection));
  }, [open, defaultPlantId, inspection, reset]);

  const submit = handleSubmit(async (values) => {
    const body = {
      ...values,
      description: values.description?.trim() ? values.description.trim() : null,
    };
    const result = await save.mutateAsync(body).catch(() => null);
    if (!result) return;
    toast.success(editing ? t("inspections.form.updated") : t("inspections.form.created"));
    onOpenChange(false);
    if (!editing) navigate(`/inspections/${result.id}`);
  });

  const plantOptions = (plants.data?.items ?? []).map((p) => ({ value: String(p.id), label: p.name }));

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={editing ? t("inspections.form.editTitle") : t("inspections.form.newTitle")}
      description={editing ? undefined : t("inspections.form.newDesc")}
      footer={
        <>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={save.isPending}>
            {t("inspections.form.cancel")}
          </Button>
          <Button type="submit" form="inspection-form" loading={save.isPending}>
            {editing ? t("inspections.form.save") : t("inspections.form.create")}
          </Button>
        </>
      }
    >
      <form id="inspection-form" onSubmit={submit} noValidate className="space-y-4">
        <Field label={t("inspections.form.plant")} required error={errors.plant_id?.message}>
          {(p) => (
            <Controller
              control={control}
              name="plant_id"
              render={({ field }) => (
                <Select
                  {...p}
                  value={field.value ? String(field.value) : undefined}
                  onValueChange={(v) => field.onChange(Number(v))}
                  options={plantOptions}
                  placeholder={plants.isLoading ? t("inspections.form.plantsLoading") : t("inspections.form.plantPlaceholder")}
                  disabled={plantLocked}
                />
              )}
            />
          )}
        </Field>
        <Field label={t("inspections.form.name")} required error={errors.title?.message}>
          {(p) => <Input {...p} placeholder={t("inspections.form.namePlaceholder")} {...register("title")} />}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label={t("inspections.form.type")}
            required
            error={errors.inspection_type?.message}
            hint={typeLocked ? t("inspections.form.typeLocked") : undefined}
          >
            {(p) => (
              <Controller
                control={control}
                name="inspection_type"
                render={({ field }) => (
                  <Select
                    {...p}
                    value={field.value}
                    onValueChange={(v) => field.onChange(v as InspectionType)}
                    options={toOptions(INSPECTION_TYPES, INSPECTION_TYPE_LABEL)}
                    disabled={typeLocked}
                  />
                )}
              />
            )}
          </Field>
          <Field label={t("inspections.form.date")} required error={errors.inspection_date?.message}>
            {(p) => <Input {...p} type="date" {...register("inspection_date")} />}
          </Field>
        </div>
        <Field label={t("inspections.form.description")} error={errors.description?.message}>
          {(p) => <Textarea {...p} placeholder={t("inspections.form.descPlaceholder")} {...register("description")} />}
        </Field>
      </form>
    </Modal>
  );
}
