import { zodResolver } from "@hookform/resolvers/zod";
import { Eye, EyeOff, LogIn } from "lucide-react";
import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form";
import { apiErrorMessage } from "@si/twin-core/services/http";
import { t as tr, useT } from "@/i18n";

const makeSchema = () =>
  z.object({
    email: z.string().trim().min(1, tr("auth.login.emailRequired")),
    password: z.string().min(1, tr("auth.login.passwordRequired")),
    remember: z.boolean(),
  });

export type LoginValues = z.infer<ReturnType<typeof makeSchema>>;

export function LoginForm({ onSubmit }: { onSubmit: (values: LoginValues) => Promise<void> }) {
  const t = useT();
  const schema = useMemo(makeSchema, []);
  const [showPassword, setShowPassword] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({ resolver: zodResolver(schema), defaultValues: { email: "", password: "", remember: false } });

  const submit = handleSubmit(async (values) => {
    setServerError(null);
    try {
      await onSubmit(values);
    } catch (e) {
      setServerError(apiErrorMessage(e, t("auth.login.failed")));
    }
  });

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      {serverError && (
        <div role="alert" className="rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-red-300">
          {serverError}
        </div>
      )}
      <Field label={t("auth.login.email")} error={errors.email?.message}>
        {(p) => <Input {...p} autoComplete="username" {...register("email")} />}
      </Field>
      <Field label={t("auth.login.password")} error={errors.password?.message}>
        {(p) => (
          <div className="relative">
            <Input
              {...p}
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              className="pr-10"
              {...register("password")}
            />
            <button
              type="button"
              onClick={() => setShowPassword((s) => !s)}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-subtle hover:text-foreground cursor-pointer"
              aria-label={showPassword ? t("auth.login.hidePassword") : t("auth.login.showPassword")}
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        )}
      </Field>
      <label className="flex items-center gap-2 text-sm text-muted">
        <input type="checkbox" className="h-4 w-4 rounded border-border-strong accent-primary" {...register("remember")} />
        {t("auth.login.remember")}
      </label>
      <Button type="submit" className="w-full" size="lg" loading={isSubmitting}>
        {!isSubmitting && <LogIn />}
        {t("auth.login.submit")}
      </Button>
    </form>
  );
}
