import { useState } from "react";
import { LanguageSwitcher } from "@si/twin-core/i18n/LanguageSwitcher";
import { apiErrorMessage, http, tokenStore } from "@si/twin-core/services/http";
import { useT } from "./i18n";

/** Service-account sign-in (drone-operator role). The email is prefilled; the password is the demo seed password. */
export function Login({ onDone }: { onDone: () => void }) {
  const t = useT();
  const [email, setEmail] = useState(import.meta.env.VITE_DRONE_SIM_EMAIL ?? "admin123");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { data } = await http.post<{ access_token: string }>("/auth/login", { email, password });
      tokenStore.set(data.access_token, true);
      onDone();
    } catch (err) {
      setError(apiErrorMessage(err, t("login.failed")));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex h-full items-center justify-center bg-[radial-gradient(80%_80%_at_50%_40%,#10205e,#060b18)]">
      <form onSubmit={submit} className="glass w-[380px] space-y-4 p-7">
        <div className="flex justify-end">
          <LanguageSwitcher />
        </div>
        <div>
          <p className="text-xs font-semibold tracking-[.16em] text-soft">{t("login.kicker")}</p>
          <h1 className="mt-2 text-2xl font-extrabold">{t("login.title")}</h1>
          <p className="mt-1 text-sm text-soft">{t("login.subtitle")}</p>
        </div>
        <label className="block text-sm">
          <span className="text-soft">{t("login.email")}</span>
          <input className="mt-1 w-full rounded-lg border border-line bg-ink px-3 py-2" name="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="block text-sm">
          <span className="text-soft">{t("login.password")}</span>
          <input className="mt-1 w-full rounded-lg border border-line bg-ink px-3 py-2" name="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        {error && <p className="text-sm text-red-300" role="alert">{error}</p>}
        <button disabled={busy} className="w-full cursor-pointer rounded-lg bg-[linear-gradient(90deg,#2a52e6,#1e3ec8)] py-2.5 font-semibold disabled:opacity-60">
          {busy ? t("login.busy") : t("login.submit")}
        </button>
      </form>
    </div>
  );
}
