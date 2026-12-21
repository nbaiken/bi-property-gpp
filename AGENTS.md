# AGENTS.md

Guidance for AI coding agents working in this repository. Keep changes
consistent with the patterns described here.

## Team workflow

- Working branch is **`feature/gpp-tool`** (`main` is still the bare template).
  Branch from a fresh `feature/gpp-tool` and open PRs **into `feature/gpp-tool`**.
  The repo owner (`nbaiken`) decides what merges and what ships.
- Onboarding, current status, open work and deploy rules for people joining
  the project: [docs/ONBOARDING.md](docs/ONBOARDING.md). Update it in the same
  PR when you change something it describes.

## Overview

BI Property project-management tool (templates → auto-scheduled projects,
roles, dashboard). Docker Compose services:

- **backend** — Django 5 + DRF. `api/` = auth/users, `projects/` = everything
  domain (catalogs, templates, projects, scheduling, permissions).
- **frontend** — React 19 + TypeScript (Vite) + Mantine 9. Code in `frontend/`.
- **db** — Postgres 17.
- **s3** — RustFS (S3-compatible; MinIO images are no longer on Docker Hub).
- **keycloak** — only with `--profile keycloak`, for testing `AUTH_MODE=keycloak`.

The frontend dev server proxies `/api/*` to the backend (service name
`backend`). State lives in the `pgdata` named volume.

## Where things live (read this first)

Backend `backend/projects/` — one Django app, split by area. Each file has a
docstring on top; start from the one that matches the task.

| Area | Rules (services) | HTTP (views/) | Notes |
|---|---|---|---|
| Date math, calendar, critical path | `scheduling.py` (pure, no DB) | — | `tests/test_scheduling.py` |
| Projects & tasks: create, complete, fact/forecast/plan, cascades | `services.py` | `views/projects.py`, `views/tasks.py` | every change → `services.log()` |
| Templates (ГПР): CRUD, preview, Excel | `services.template_preview`, `excel.py` | `views/templates.py` | |
| Roles & permissions | `permissions.py`, `rbac.py` (role constructor) | `views/admin.py` | is_staff/superuser = all rights |
| Escalations / tier board | `escalations.py` | `views/tiers.py` | |
| Dashboard rows, health | `summary.py` | `views/workspace.py` | |
| Catalogs (cities, milestones, calendar…) | — | `views/catalogs.py` | |

`views/__init__.py` re-exports everything for `urls.py`. Views stay thin:
parse the request → call a `services` function → return a serializer.

Frontend `frontend/src/`: pages in `pages/` (admin screens in `pages/admin/`),
shared pieces in `components/` — `TaskTable` (project ГПР table), `TaskDialogs`
(date cells, add task, shift), `TaskDrawer` (task side panel), `TaskGantt`
(MS Project–style Gantt for projects and templates), `Gantt`/`PortfolioRoadmap`
(dashboard roadmaps), `taskui` (task actions/menus).

## Domain glossary

- **План (base_*)** — approved baseline dates; **прогноз (forecast_*)** — current
  expected dates; **факт (actual_*)** — what really happened. Facts cannot be
  in the future.
- **Шаблон ГПР** → project. `Template.version` / `Project.schedule_version`:
  **ver. 1** (old imported projects) shifts successors by the same delta and keeps
  gaps; **ver. 2** reflows tight by links like MS Project, keeps manual dates as
  `not_before`, shows a critical path. Never change ver. 1 project dates silently.
- **Links**: FS (after finish), SS (with start), FF, SF; `lag` in working days,
  negative = overlap. Cycles are rejected with a readable error (`CycleError`).
- **Веха / КТ** — key milestone (`Milestone`); moving one notifies the owner.
- **Тиры** — escalation levels 2…5 (manager → owner → region → CEO).
- Durations are **working days** (`CalendarDay` overrides Mon–Fri).
- UI text is Russian.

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

The local compose project is named `monorepo-main` (`docker compose -p monorepo-main …`).
Ports on the host (see `.env`): frontend `3100`, backend `8100`, Postgres
`5433`, S3 `9100`/`9101`, Keycloak `8180` — shifted because another local stack
uses the defaults. The backend entrypoint runs migrate, `seed`, `ensure_bucket`,
`create_admin` and (with `DEMO_IMPORT=1`) `import_portfolio`.

## Backend conventions

- Apps: `api/` (auth, users) and `projects/` (domain). Domain endpoints in
  `backend/projects/urls.py`.
- Business rules live in `projects/services.py` (never in views); role checks
  in `projects/permissions.py`; date math is pure in `projects/scheduling.py`
  and covered by `projects/tests/` — run them after touching scheduling.
- Durations are working days (`CalendarDay` overrides Mon–Fri). Cascades only
  push successors later; imported project dates must never change on import.
- Every date/status change goes through `services.log(...)` (ChangeLog).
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
- Brand: `src/theme.ts` (BI Group digital palette, Inter font) and
  `src/brand/Logo.tsx`. The private `@bi-education/design-system` package is
  not used. Light theme only.
- Domain types in `src/types.ts`, formatting/labels in `src/lib.ts`; use
  `api.get/post/patch/del/upload/download` from `src/api.ts`.

## Gotchas

- Never create file names that differ only by letter case (Windows checkouts).
- Windows checkout: keep LF line endings (`.gitattributes`). A CRLF
  `backend/entrypoint.sh` fails with "no such file or directory". When editing
  files from Python on Windows, write with `newline="\n"`.
- `POSTGRES_HOST` must be `db` inside Docker (set in compose) and `localhost`
  for non-Docker local runs; compose `environment` overrides `.env`.
- `ALLOWED_HOSTS` must include `backend` (the proxy uses that Host header).
- Cookies are `Secure` only when `DEBUG=False`; `SameSite=Strict`.

## Verifying changes

Run these before saying a change works:

```bash
docker compose -p monorepo-main exec -T backend python manage.py test          # all backend tests
docker compose -p monorepo-main exec -T frontend npx tsc -p tsconfig.json --noEmit
docker compose -p monorepo-main exec -T frontend npx vite build               # → frontend/dist
```

- New business logic gets a test in `backend/projects/tests/` (see
  `test_add_task.py` for a small project fixture).
- Querysets with `.annotate(Count…)` lose `Meta.ordering` (GROUP BY) — add an
  explicit `.order_by(...)` when order matters (task tables do).
- Backend: hit endpoints with `curl` against `http://localhost:8100` or the DRF
  browsable API.
- Frontend: `http://localhost:3100`. Check with demo users per role (see
  README): manager closes a task, owner approves a draft, admin edits a template.

## Deploying to production

Only when the user explicitly says so, one person at a time, from a clean,
up-to-date `feature/gpp-tool` checkout (the script ships the local working copy,
not the GitHub branch). One command from the repo root (Git Bash):

```bash
scripts/deploy.sh                 # tests + build + ship backend and frontend
scripts/deploy.sh backend         # or: frontend
scripts/deploy.sh rollback <tag>  # tag printed by the deploy, e.g. before-20261211-1030
```

The server cannot reach PyPI/npm: images are the previous base image plus fresh
code, so new dependencies need a full image build. Migrations run on backend
start — take a DB backup on the server before risky data changes. Server address
is `DEPLOY_HOST` in `.env` (never commit it or any credentials; the repo is public).

## Conventions for changes

- Match surrounding code style; keep comments at the existing density.
- Commit/push only when asked. If touching auth, see the "next steps" list in
  the project (throttling on login, password reset, tests) before expanding scope.
