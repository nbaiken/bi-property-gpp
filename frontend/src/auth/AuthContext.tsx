import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  bootstrapSession,
  getAuthConfig,
  getMe,
  login as apiLogin,
  logout as apiLogout,
  type User,
} from "../api";
import { initKeycloak, keycloakLogout } from "./keycloak";

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  mode: "local" | "keycloak";
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<"local" | "keycloak">("local");

  // Режим входа задаёт бэкенд (AUTH_MODE). local — тихий вход по refresh-cookie.
  useEffect(() => {
    let active = true;
    (async () => {
      const cfg = await getAuthConfig();
      if (!active) return;
      setMode(cfg.mode);
      if (cfg.mode === "keycloak" && cfg.keycloak) {
        await initKeycloak(cfg.keycloak);
        setUser(await getMe().catch(() => null));
      } else {
        setUser(await bootstrapSession());
      }
    })().finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    await apiLogin(email, password);
    setUser(await getMe());
  }, []);

  const logout = useCallback(async () => {
    if (mode === "keycloak") return keycloakLogout();
    await apiLogout();
    setUser(null);
  }, [mode]);

  const value = useMemo(() => ({ user, loading, mode, login, logout }), [user, loading, mode, login, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within an AuthProvider");
  return ctx;
}
