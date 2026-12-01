import { ApiError, api } from "@did/ui";
import { ReactNode, createContext, useCallback, useContext, useMemo, useState } from "react";

interface AdminInfo {
  id: string;
  email: string;
  role: string;
}

interface AuthCtx {
  admin: AdminInfo | null;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
  /** Authenticated API call; logs out automatically if the token is rejected. */
  call: <T>(path: string, opts?: { method?: "GET" | "POST"; body?: unknown }) => Promise<T>;
}

const Ctx = createContext<AuthCtx>(null as unknown as AuthCtx);
export const useAuth = () => useContext(Ctx);

// sessionStorage: the token disappears when the tab closes.
const KEY = "did-admin-session";

function load(): { token: string; admin: AdminInfo } | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState(load);

  const logout = useCallback(() => {
    try {
      sessionStorage.removeItem(KEY);
    } catch {
      /* ignore */
    }
    setSession(null);
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const r = await api<{ token: string; admin: AdminInfo }>("/api/admin/login", { method: "POST", body: { email, password } });
    try {
      sessionStorage.setItem(KEY, JSON.stringify(r));
    } catch {
      /* ignore */
    }
    setSession(r);
  }, []);

  const token = session?.token ?? null;
  const call = useCallback(
    async <T,>(path: string, opts: { method?: "GET" | "POST"; body?: unknown } = {}) => {
      try {
        return await api<T>(path, { ...opts, token });
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) logout();
        throw e;
      }
    },
    [token, logout]
  );

  const value = useMemo(() => ({ admin: session?.admin ?? null, login, logout, call }), [session, login, logout, call]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
