import { useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { authApi } from "@/services/api";
import { setUnauthorizedHandler, tokenStore } from "@si/twin-core/services/http";
import type { User } from "@si/contracts/api";
import { can as canRole, type Action } from "@/utils/permissions";

interface AuthState {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string, remember: boolean) => Promise<void>;
  logout: () => void;
  can: (action: Action) => boolean;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(() => !!tokenStore.get());

  const logout = useCallback(() => {
    if (tokenStore.get()) authApi.logout().catch(() => undefined);
    tokenStore.clear();
    setUser(null);
    qc.clear();
  }, [qc]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setUser(null);
      qc.clear();
    });
    if (tokenStore.get()) {
      authApi
        .me()
        .then(setUser)
        .catch(() => tokenStore.clear())
        .finally(() => setLoading(false));
    }
    return () => setUnauthorizedHandler(null);
  }, [qc]);

  const login = useCallback(async (email: string, password: string, remember: boolean) => {
    const { access_token } = await authApi.login(email, password);
    tokenStore.set(access_token, remember);
    try {
      setUser(await authApi.me());
    } catch (e) {
      tokenStore.clear();
      throw e;
    }
  }, []);

  const value = useMemo<AuthState>(
    () => ({ user, loading, login, logout, can: (action) => canRole(user?.role, action) }),
    [user, loading, login, logout],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
