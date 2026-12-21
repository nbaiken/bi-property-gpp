// Base URL for the Django API. Empty by default so requests go through the
// Vite dev-server proxy ("/api" -> backend). Override with VITE_API_URL for
// production builds that talk to an absolute backend origin.
const API_BASE = import.meta.env.VITE_API_URL ?? "";

// access_token lives in memory only (never in localStorage) to limit XSS
// exposure. The refresh_token is an httpOnly cookie managed by the backend.
let accessToken: string | null = null;

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

export function getAccessToken(): string | null {
  return accessToken;
}

export interface User {
  id: number;
  email: string;
  username?: string;
  first_name: string;
  last_name: string;
  is_active: boolean;
  is_staff: boolean;
  is_superuser?: boolean;
  date_joined?: string;
  role?: Role | null;
  function?: string | number | null;
  directorate?: number | null;
  middle_name?: string;
  fio?: string;
  role_name?: string | null;
  perms?: Record<string, string>;
}

/** Право из роли текущего пользователя (scope: none/owner/team/directorate/all, yes/no, read/edit). */
export const hasPerm = (u: User | null | undefined, key: string) =>
  !!u?.perms && !["none", "no", "read", undefined].includes(u.perms[key]);

export type Role =
  | "ceo"
  | "dev_director"
  | "region_director"
  | "region_dev_director"
  | "dev_head"
  | "dev_manager"
  | "executor";

export interface HealthResponse {
  status: string;
}

/** Low-level fetch against the API: refresh-cookie always sent. */
function rawFetch(path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`${API_BASE}${path}`, { credentials: "include", ...init });
}

// В режиме Keycloak токен обновляет keycloak-js (см. auth/keycloak.ts).
let externalRefresh: (() => Promise<string | null>) | null = null;
export function setExternalRefresh(fn: (() => Promise<string | null>) | null): void {
  externalRefresh = fn;
}

async function refreshAccess(): Promise<boolean> {
  if (externalRefresh) {
    accessToken = await externalRefresh();
    return Boolean(accessToken);
  }
  const res = await rawFetch("/api/auth/refresh/", { method: "POST" });
  if (!res.ok) return false;
  const data = await res.json();
  accessToken = data.access;
  return true;
}

/**
 * Authenticated fetch: attaches the Bearer access token and, on a 401, tries a
 * single silent refresh and retries the request once.
 */
export async function apiFetch(
  path: string,
  init: RequestInit = {},
  retry = true,
): Promise<Response> {
  const headers = new Headers(init.headers);
  if (accessToken) headers.set("Authorization", `Bearer ${accessToken}`);
  if (init.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const res = await rawFetch(path, { ...init, headers });
  if (res.status === 401 && retry && (await refreshAccess())) {
    return apiFetch(path, init, false);
  }
  return res;
}

async function asJson<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let detail = `Request failed: ${res.status}`;
    try {
      const body = await res.json();
      detail = body.detail ?? JSON.stringify(body);
    } catch {
      /* ignore non-JSON bodies */
    }
    throw new Error(detail);
  }
  // 204 и пустое тело — успешные действия без данных (поднять вопрос, отметить прочитанным…)
  const text = await res.text();
  return (text ? JSON.parse(text) : null) as T;
}

// --- Auth ---

export async function login(email: string, password: string): Promise<void> {
  const res = await rawFetch("/api/auth/login/", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const data = await asJson<{ access: string }>(res);
  accessToken = data.access;
}

/** Сообщение об ошибке DRF в читаемом виде. */
export function errorText(err: unknown): string {
  if (!(err instanceof Error)) return "Произошла ошибка";
  try {
    const body = JSON.parse(err.message);
    const vals = Object.values(body).flat();
    return vals.map(String).join(" ") || err.message;
  } catch {
    return err.message;
  }
}

export async function logout(): Promise<void> {
  try {
    await rawFetch("/api/auth/logout/", { method: "POST" });
  } finally {
    accessToken = null;
  }
}

/** Try to restore a session from the refresh cookie on app load. */
export async function bootstrapSession(): Promise<User | null> {
  if (!(await refreshAccess())) return null;
  try {
    return await getMe();
  } catch {
    return null;
  }
}

export async function getMe(): Promise<User> {
  return asJson<User>(await apiFetch("/api/auth/me/"));
}

// --- Users (admin only) ---

export interface UserInput {
  email: string;
  first_name?: string;
  last_name?: string;
  is_active?: boolean;
  is_staff?: boolean;
  password?: string;
  role?: Role;
  function?: number | null;
  directorate?: number | null;
  middle_name?: string;
}

export async function listUsers(): Promise<User[]> {
  return asJson<User[]>(await apiFetch("/api/users/"));
}

export async function createUser(data: UserInput): Promise<User> {
  return asJson<User>(
    await apiFetch("/api/users/", { method: "POST", body: JSON.stringify(data) }),
  );
}

export async function updateUser(id: number, data: Partial<UserInput>): Promise<User> {
  return asJson<User>(
    await apiFetch(`/api/users/${id}/`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
  );
}

export async function deleteUser(id: number): Promise<void> {
  const res = await apiFetch(`/api/users/${id}/`, { method: "DELETE" });
  if (!res.ok) await asJson(res);
}

export async function getHealth(): Promise<HealthResponse> {
  return asJson<HealthResponse>(await apiFetch("/api/health/"));
}

export interface AuthConfig {
  mode: "local" | "keycloak";
  keycloak: { url: string; realm: string; clientId: string } | null;
}

export async function getAuthConfig(): Promise<AuthConfig> {
  try {
    return await asJson<AuthConfig>(await rawFetch("/api/auth/config/"));
  } catch {
    return { mode: "local", keycloak: null };
  }
}

// --- Общие хелперы для остального API ---

export const api = {
  get: async <T>(path: string) => asJson<T>(await apiFetch(`/api${path}`)),
  post: async <T>(path: string, body?: unknown) =>
    asJson<T>(await apiFetch(`/api${path}`, { method: "POST", body: JSON.stringify(body ?? {}) })),
  patch: async <T>(path: string, body: unknown) =>
    asJson<T>(await apiFetch(`/api${path}`, { method: "PATCH", body: JSON.stringify(body) })),
  del: async (path: string) => {
    const res = await apiFetch(`/api${path}`, { method: "DELETE" });
    if (!res.ok) await asJson(res);
  },
  upload: async <T>(path: string, file: File, extra: Record<string, string> = {}) => {
    const fd = new FormData();
    fd.append("file", file);
    Object.entries(extra).forEach(([k, v]) => fd.append(k, v));
    const res = await apiFetch(`/api${path}`, { method: "POST", body: fd });
    return res.status === 204 ? (null as T) : asJson<T>(res);
  },
  /** Несколько файлов в одном запросе (поле file повторяется). */
  uploadMany: async <T>(path: string, files: File[]) => {
    const fd = new FormData();
    files.forEach((f) => fd.append("file", f));
    return asJson<T>(await apiFetch(`/api${path}`, { method: "POST", body: fd }));
  },
  /** Скачать файл с авторизацией и отдать браузеру. */
  download: async (path: string, name: string) => {
    const res = await apiFetch(`/api${path}`);
    if (!res.ok) throw new Error("Не удалось скачать файл");
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
  },
  /** Картинка с авторизацией → object URL (или null). */
  blobUrl: async (path: string) => {
    const res = await apiFetch(`/api${path}`);
    return res.ok ? URL.createObjectURL(await res.blob()) : null;
  },
};
