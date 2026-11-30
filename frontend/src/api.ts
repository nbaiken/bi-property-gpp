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
}

export interface HealthResponse {
  status: string;
}

/** Low-level fetch against the API: refresh-cookie always sent. */
function rawFetch(path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`${API_BASE}${path}`, { credentials: "include", ...init });
}

async function refreshAccess(): Promise<boolean> {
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
  if (init.body && !headers.has("Content-Type")) {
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
  return res.json();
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
