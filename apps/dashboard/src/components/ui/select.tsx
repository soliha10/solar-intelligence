import * as SelectPrimitive from "@radix-ui/react-select";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/utils/cn";
import { t } from "@/i18n";

export interface SelectOption {
  value: string;
  label: string;
}

interface SelectProps {
  value: string | undefined;
  onValueChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  id?: string;
  className?: string;
  disabled?: boolean;
  "aria-label"?: string;
  "aria-invalid"?: boolean;
  /** Adds an "all" option that maps to the empty string (for filters). */
  allowAll?: string;
}

const ALL = "__all__";

export function Select({ value, onValueChange, options, placeholder, id, className, disabled, allowAll, ...aria }: SelectProps) {
  const items = allowAll ? [{ value: ALL, label: allowAll }, ...options] : options;
  return (
    <SelectPrimitive.Root
      value={value ? value : allowAll ? ALL : undefined}
      onValueChange={(v) => onValueChange(v === ALL ? "" : v)}
      disabled={disabled}
    >
      <SelectPrimitive.Trigger
        id={id}
        aria-label={aria["aria-label"]}
        aria-invalid={aria["aria-invalid"]}
        className={cn(
          "flex h-9 w-full items-center justify-between gap-2 rounded-md border border-border-strong bg-surface px-3 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/25 disabled:opacity-50 data-[placeholder]:text-subtle aria-[invalid=true]:border-danger cursor-pointer",
          className,
        )}
      >
        <span className="truncate">
          <SelectPrimitive.Value placeholder={placeholder ?? t("comp.select.placeholder")} />
        </span>
        <SelectPrimitive.Icon>
          <ChevronDown className="h-4 w-4 text-muted" />
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Content
          position="popper"
          sideOffset={4}
          className="z-50 max-h-72 min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-md border border-border-strong bg-surface-2 shadow-xl"
        >
          <SelectPrimitive.Viewport className="p-1">
            {items.map((o) => (
              <SelectPrimitive.Item
                key={o.value}
                value={o.value}
                className="relative flex cursor-pointer select-none items-center rounded-sm py-1.5 pl-7 pr-3 text-sm text-foreground outline-none data-[highlighted]:bg-surface-3"
              >
                <SelectPrimitive.ItemIndicator className="absolute left-2">
                  <Check className="h-3.5 w-3.5 text-primary" />
                </SelectPrimitive.ItemIndicator>
                <SelectPrimitive.ItemText>{o.label}</SelectPrimitive.ItemText>
              </SelectPrimitive.Item>
            ))}
          </SelectPrimitive.Viewport>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
}

export function toOptions<T extends string>(values: readonly T[], labels: Record<T, string>): SelectOption[] {
  return values.map((v) => ({ value: v, label: labels[v] }));
}
