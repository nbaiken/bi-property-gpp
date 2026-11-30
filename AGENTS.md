# AGENTS.md

Guidance for AI coding agents working in this repository. Keep changes
consistent with the patterns described here.

## Overview

Monorepo with three Docker Compose services:

- **backend** — Django 5 + Django REST Framework, JWT auth. Code in `backend/`.
- **frontend** — React 19 + TypeScript (Vite) + Mantine 9. Code in `frontend/`.
- **db** — Postgres 17.

The frontend dev server proxies `/api/*` to the backend (service name
`backend`). State lives in the `pgdata` named volume.

## Running & building

Everything runs via Docker Compose — manage the stack as a unit, do not
start/stop individual containers manually (that has caused detached-network
issues before):

```bash
docker compose up -d --build      # start everything
docker compose down               # stop everything (pgdata persists)
docker compose logs <service>     # backend | frontend | db
```

- Backend runs `migrate` automatically on start.
- After adding a **frontend** dependency, rebuild AND renew the anonymous
  `node_modules` volume, or the new package won't be present:
  `docker compose up -d --build --force-recreate --renew-anon-volumes frontend`
- After adding a **backend** dependency (`requirements.txt`), rebuild backend.

Ports on the host: frontend `3000`, backend `8000`, Postgres `5432`.

## Backend conventions

- Single app `api/`. Endpoints registered in `backend/api/urls.py`.
- Auth uses `djangorestframework-simplejwt`. Login is by **email** via
  `EmailTokenObtainPairSerializer` (`backend/api/auth.py`) on top of the
  built-in `auth.User` (no custom user model). `username` is kept equal to the
  email; email is enforced unique at the API layer (`serializers.py`).
- Token model: **access** JWT in the response body; **refresh** JWT in an
  httpOnly cookie (name/flags from `REFRESH_COOKIE_*` in `settings.py`).
  Refresh rotates and is blacklisted on logout (`token_blacklist` app).
- DRF defaults: `IsAuthenticated` + `JWTAuthentication`. Public endpoints must
  opt out explicitly with `AllowAny`; admin-only uses `IsAdminUser` (`is_staff`).
- Settings read from env via `os.environ` / `env_bool`. `.env` is loaded from
  the repo root. New config should follow the same pattern and be added to
  `.env.example`.
- Create an admin with the idempotent `python manage.py create_admin` command.

## Frontend conventions

- Mantine for all UI; prefer existing components and `@mantine/form`,
  `@mantine/modals`, `@mantine/notifications` (already wired in `main.tsx`).
- Routing via `react-router-dom`. Route guards live in `src/auth/RequireAuth.tsx`
  (`RequireAuth`, `RequireAdmin`). Pages go in `src/pages/`.
- Auth state via `src/auth/AuthContext.tsx` (`useAuth()`); the access token is
  held in memory only — never persist tokens to `localStorage`.
- All API calls go through `apiFetch` in `src/api.ts`, which attaches the Bearer
  token, sends credentials (refresh cookie), and retries once on 401 after a
  silent refresh. Add new API functions there.
- UI text is in Russian — match the existing language.

## Gotchas

- `POSTGRES_HOST` must be `db` inside Docker (set in compose) and `localhost`
  for non-Docker local runs; compose `environment` overrides `.env`.
- `ALLOWED_HOSTS` must include `backend` (the proxy uses that Host header).
- Cookies are `Secure` only when `DEBUG=False`; `SameSite=Strict`.

## Verifying changes

- Backend: hit endpoints with `curl` against `http://localhost:8000` or the DRF
  browsable API.
- Frontend: the dev server is at `http://localhost:3000`. Auth flow to check:
  login → dashboard → `/users` (as admin) → logout.

## Conventions for changes

- Match surrounding code style; keep comments at the existing density.
- Commit/push only when asked. If touching auth, see the "next steps" list in
  the project (throttling on login, password reset, tests) before expanding scope.
