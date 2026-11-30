import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { api, onAuthLost, refreshSession, setAccessToken } from "./api";

export type User = { id: number; org_id: number; email: string; full_name: string; role: "owner" | "manager" | "member"; is_active: boolean };

type AuthState = {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (data: { org_name: string; full_name: string; email: string; password: string }) => Promise<void>;
  logout: () => Promise<void>;
  can: (role: "manager" | "owner") => boolean;
};

const AuthContext = createContext<AuthState | null>(null);
const RANK = { member: 1, manager: 2, owner: 3 };

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    onAuthLost(() => {
      setAccessToken(null);
      setUser(null);
    });
    refreshSession()
      .then(async (ok) => {
        if (ok) setUser(await api<User>("/auth/me"));
      })
      .finally(() => setLoading(false));
  }, []);

  const finish = useCallback((data: { access_token: string; user: User }) => {
    setAccessToken(data.access_token);
    setUser(data.user);
  }, []);

  const value: AuthState = {
    user,
    loading,
    login: async (email, password) => finish(await api("/auth/login", { body: { email, password } })),
    register: async (data) => finish(await api("/auth/register", { body: data })),
    logout: async () => {
      await api("/auth/logout", { method: "POST" }).catch(() => undefined);
      setAccessToken(null);
      setUser(null);
    },
    can: (role) => !!user && RANK[user.role] >= RANK[role],
  };
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth outside AuthProvider");
  return ctx;
}
