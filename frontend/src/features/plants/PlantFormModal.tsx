import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/dialog";
import { Field, Input, Textarea } from "@/components/ui/form";
import { Select, toOptions } from "@/components/ui/select";
import { useSavePlant } from "@/hooks/queries";
import { apiErrorMessage } from "@/services/http";
import type { GeoPolygon, PlantDetail, PlantInput, PlantStatus } from "@/types/api";
import { PLANT_STATUSES, PLANT_STATUS_LABEL } from "@/utils/labels";

const numberIn = (label: string, min: number, max: number, integer = false) =>
  z
    .string()
    .trim()
    .min(1, `${label} is required`)
    .refine((v) => !Number.isNaN(Number(v)), `${label} must be a number`)
    .refine((v) => !integer || Number.isInteger(Number(v)), `${label} must be a whole number`)
    .refine((v) => Number(v) >= min && Number(v) <= max, `${label} must be between ${min} and ${max}`);

/** Returns an error message, or null when the text is empty or a valid closed GeoJSON Polygon. */
export function validateBoundary(text: string): string | null {
  if (!text.trim()) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return "Boundary must be valid JSON";
  }
  const geo = parsed as { type?: unknown; coordinates?: unknown };
  if (geo?.type !== "Polygon") return 'Boundary must be a GeoJSON object with "type": "Polygon"';
  if (!Array.isArray(geo.coordinates) || geo.coordinates.length === 0) return "Polygon needs at least one ring";
  for (const ring of geo.coordinates as unknown[]) {
    if (!Array.isArray(ring) || ring.length < 4) return "Each ring needs at least 4 positions";
    for (const pos of ring as unknown[]) {
      if (!Array.isArray(pos) || pos.length < 2 || pos.some((n) => typeof n !== "number")) return "Invalid position in ring";
      const [lon, lat] = pos as number[];
      if (lon < -180 || lon > 180 || lat < -90 || lat > 90) return "Ring position out of range ([lon, lat])";
    }
    const first = ring[0] as number[];
    const last = ring[ring.length - 1] as number[];
    if (first[0] !== last[0] || first[1] !== last[1]) return "Rings must be closed (first position equals last)";
  }
  return null;
}

const schema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(160),
  location_name: z.string().trim().min(2, "Location must be at least 2 characters").max(200),
  latitude: numberIn("Latitude", -90, 90),
  longitude: numberIn("Longitude", -180, 180),
  installed_capacity_mw: numberIn("Capacity", 0, 100000),
  panel_count: numberIn("Panel count", 0, 100_000_000, true),
  panel_manufacturer: z.string().trim().max(160),
  commissioning_date: z.string(),
  status: z.enum(PLANT_STATUSES as [PlantStatus, ...PlantStatus[]]),
  description: z.string().max(4000),
  layout_rows: numberIn("Rows", 1, 26, true),
  layout_panels_per_row: numberIn("Panels per row", 1, 40, true),
  sim_seed: numberIn("Simulation seed", 0, 2_147_483_647, true),
  sim_defect_rate: numberIn("Defect rate", 0, 1),
  boundary: z.string().superRefine((v, ctx) => {
    const err = validateBoundary(v);
    if (err) ctx.addIssue({ code: z.ZodIssueCode.custom, message: err });
  }),
});

type FormValues = z.infer<typeof schema>;

function toFormValues(plant?: PlantDetail): FormValues {
  return {
    name: plant?.name ?? "",
    location_name: plant?.location_name ?? "",
    latitude: plant ? String(plant.latitude) : "",
    longitude: plant ? String(plant.longitude) : "",
    installed_capacity_mw: plant ? String(plant.installed_capacity_mw) : "",
    panel_count: plant ? String(plant.panel_count) : "",
    panel_manufacturer: plant?.panel_manufacturer ?? "",
    commissioning_date: plant?.commissioning_date ?? "",
    status: plant?.status ?? "OPERATIONAL",
    description: plant?.description ?? "",
    layout_rows: String(plant?.layout_rows ?? 6),
    layout_panels_per_row: String(plant?.layout_panels_per_row ?? 12),
    sim_seed: String(plant?.sim_seed ?? 42),
    sim_defect_rate: String(plant?.sim_defect_rate ?? 0.18),
    boundary: plant?.boundary ? JSON.stringify(plant.boundary, null, 2) : "",
  };
}

const LAYOUT_KEYS = ["layout_rows", "layout_panels_per_row", "sim_seed", "sim_defect_rate"] as const;

/** Layout fields are sent on create, and on edit only when changed (changing them regenerates the twin). */
function layoutFields(v: FormValues, plant?: PlantDetail): Partial<PlantInput> {
  const next = Object.fromEntries(LAYOUT_KEYS.map((k) => [k, Number(v[k])])) as Record<(typeof LAYOUT_KEYS)[number], number>;
  if (!plant) return next;
  return Object.fromEntries(LAYOUT_KEYS.filter((k) => next[k] !== plant[k]).map((k) => [k, next[k]]));
}

function toInput(v: FormValues, plant?: PlantDetail): PlantInput {
  return {
    ...layoutFields(v, plant),
    name: v.name.trim(),
    location_name: v.location_name.trim(),
    latitude: Number(v.latitude),
    longitude: Number(v.longitude),
    installed_capacity_mw: Number(v.installed_capacity_mw),
    panel_count: Number(v.panel_count),
    panel_manufacturer: v.panel_manufacturer.trim() || null,
    commissioning_date: v.commissioning_date || null,
    status: v.status,
    description: v.description.trim() || null,
    boundary: v.boundary.trim() ? (JSON.parse(v.boundary) as GeoPolygon) : null,
  };
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  plant?: PlantDetail;
}

export function PlantFormModal({ open, onOpenChange, plant }: Props) {
  const navigate = useNavigate();
  const save = useSavePlant(plant?.id);
  const [serverError, setServerError] = useState<string | null>(null);
  const {
    register,
    control,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: toFormValues(plant) });

  useEffect(() => {
    if (open) {
      reset(toFormValues(plant));
      setServerError(null);
    }
  }, [open, plant, reset]);

  const submit = handleSubmit((values) => {
    setServerError(null);
    save.mutate(toInput(values, plant), {
      onSuccess: (saved) => {
        onOpenChange(false);
        if (plant) {
          toast.success("Plant updated");
        } else {
          toast.success(`Plant "${saved.name}" created`);
          navigate(`/plants/${saved.id}`);
        }
      },
      onError: (e) => setServerError(apiErrorMessage(e)),
    });
  });

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      size="lg"
      title={plant ? "Edit solar plant" : "Add solar plant"}
      description="Basic plant information and location. Coordinates use WGS 84 decimal degrees."
      footer={
        <>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={save.isPending}>
            Cancel
          </Button>
          <Button type="submit" form="plant-form" loading={save.isPending}>
            {plant ? "Save changes" : "Create plant"}
          </Button>
        </>
      }
    >
      <form id="plant-form" onSubmit={submit} noValidate className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {serverError && (
          <div role="alert" className="rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-red-300 sm:col-span-2">
            {serverError}
          </div>
        )}
        <Field label="Plant name" required error={errors.name?.message} className="sm:col-span-2">
          {(p) => <Input {...p} {...register("name")} placeholder="e.g. Kyzylkum Solar Array" />}
        </Field>
        <Field label="Location" required error={errors.location_name?.message} className="sm:col-span-2">
          {(p) => <Input {...p} {...register("location_name")} placeholder="Region, country" />}
        </Field>
        <Field label="Latitude" required error={errors.latitude?.message}>
          {(p) => <Input {...p} {...register("latitude")} inputMode="decimal" placeholder="40.1015" />}
        </Field>
        <Field label="Longitude" required error={errors.longitude?.message}>
          {(p) => <Input {...p} {...register("longitude")} inputMode="decimal" placeholder="65.3715" />}
        </Field>
        <Field label="Installed capacity (MW)" required error={errors.installed_capacity_mw?.message}>
          {(p) => <Input {...p} {...register("installed_capacity_mw")} inputMode="decimal" placeholder="100" />}
        </Field>
        <Field label="Panel count" required error={errors.panel_count?.message}>
          {(p) => <Input {...p} {...register("panel_count")} inputMode="numeric" placeholder="220000" />}
        </Field>
        <Field label="Panel manufacturer" error={errors.panel_manufacturer?.message}>
          {(p) => <Input {...p} {...register("panel_manufacturer")} />}
        </Field>
        <Field label="Commissioning date" error={errors.commissioning_date?.message}>
          {(p) => <Input {...p} type="date" {...register("commissioning_date")} />}
        </Field>
        <Field label="Status" required error={errors.status?.message}>
          {(p) => (
            <Controller
              control={control}
              name="status"
              render={({ field }) => (
                <Select
                  id={p.id}
                  aria-invalid={p["aria-invalid"]}
                  value={field.value}
                  onValueChange={(v) => field.onChange(v as PlantStatus)}
                  options={toOptions(PLANT_STATUSES, PLANT_STATUS_LABEL)}
                />
              )}
            />
          )}
        </Field>
        <Field label="Description" error={errors.description?.message} className="sm:col-span-2">
          {(p) => <Textarea {...p} {...register("description")} rows={2} />}
        </Field>
        <div className="rounded-md border border-border bg-surface-2 p-3 sm:col-span-2">
          <p className="mb-2 text-xs font-medium text-muted">
            3D digital twin layout <span className="text-subtle">— a procedural, simulated representation used for drone missions</span>
          </p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Field label="Rows (A–Z)" required error={errors.layout_rows?.message}>
              {(p) => <Input {...p} {...register("layout_rows")} inputMode="numeric" />}
            </Field>
            <Field label="Panels per row" required error={errors.layout_panels_per_row?.message}>
              {(p) => <Input {...p} {...register("layout_panels_per_row")} inputMode="numeric" />}
            </Field>
            <Field label="Simulation seed" error={errors.sim_seed?.message}>
              {(p) => <Input {...p} {...register("sim_seed")} inputMode="numeric" />}
            </Field>
            <Field label="Simulated defect rate" error={errors.sim_defect_rate?.message} hint="0–1">
              {(p) => <Input {...p} {...register("sim_defect_rate")} inputMode="decimal" />}
            </Field>
          </div>
          <p className="mt-2 text-xs text-subtle">The seed deterministically generates the simulated panel conditions. Layout changes are blocked once missions exist.</p>
        </div>
        <Field
          label="Site boundary (optional)"
          error={errors.boundary?.message}
          className="sm:col-span-2"
          hint='GeoJSON Polygon with [longitude, latitude] positions, e.g. {"type":"Polygon","coordinates":[[[65.36,40.09],[65.38,40.09],[65.38,40.11],[65.36,40.09]]]}'
        >
          {(p) => <Textarea {...p} {...register("boundary")} rows={4} className="font-mono text-xs" spellCheck={false} />}
        </Field>
      </form>
    </Modal>
  );
}
