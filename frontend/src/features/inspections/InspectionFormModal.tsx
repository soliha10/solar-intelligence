import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect } from "react";
import { Controller, useForm } from "react-hook-form";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/dialog";
import { Field, Input, Textarea } from "@/components/ui/form";
import { Select, toOptions } from "@/components/ui/select";
import { usePlants, useSaveInspection } from "@/hooks/queries";
import type { InspectionDetail, InspectionType } from "@/types/api";
import { todayIso } from "@/utils/format";
import { INSPECTION_TYPE_LABEL, INSPECTION_TYPES } from "@/utils/labels";

const schema = z.object({
  plant_id: z.number({ invalid_type_error: "Select a solar plant" }).int().positive("Select a solar plant"),
  title: z.string().trim().min(3, "Title must be at least 3 characters").max(200, "Title is too long"),
  description: z.string().max(4000, "Description is too long").optional(),
  inspection_type: z.enum(["RGB", "THERMAL", "RGB_AND_THERMAL"]),
  inspection_date: z.string().min(1, "Inspection date is required"),
});

type FormValues = z.infer<typeof schema>;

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
    toast.success(editing ? "Inspection updated" : "Inspection created");
    onOpenChange(false);
    if (!editing) navigate(`/inspections/${result.id}`);
  });

  const plantOptions = (plants.data?.items ?? []).map((p) => ({ value: String(p.id), label: p.name }));

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={editing ? "Edit inspection" : "New inspection"}
      description={editing ? undefined : "Plan a drone inspection flight for a solar plant."}
      footer={
        <>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={save.isPending}>
            Cancel
          </Button>
          <Button type="submit" form="inspection-form" loading={save.isPending}>
            {editing ? "Save changes" : "Create inspection"}
          </Button>
        </>
      }
    >
      <form id="inspection-form" onSubmit={submit} noValidate className="space-y-4">
        <Field label="Solar plant" required error={errors.plant_id?.message}>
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
                  placeholder={plants.isLoading ? "Loading plants…" : "Select a plant"}
                  disabled={plantLocked}
                />
              )}
            />
          )}
        </Field>
        <Field label="Title" required error={errors.title?.message}>
          {(p) => <Input {...p} placeholder="e.g. Quarterly thermal survey — Block 2" {...register("title")} />}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Inspection type"
            required
            error={errors.inspection_type?.message}
            hint={typeLocked ? "Type cannot change after images were uploaded." : undefined}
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
          <Field label="Inspection date" required error={errors.inspection_date?.message}>
            {(p) => <Input {...p} type="date" {...register("inspection_date")} />}
          </Field>
        </div>
        <Field label="Description" error={errors.description?.message}>
          {(p) => <Textarea {...p} placeholder="Scope, flight notes, weather conditions…" {...register("description")} />}
        </Field>
      </form>
    </Modal>
  );
}
