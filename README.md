# Property GPP

Система для отдела развития BI Property: управление перспективными проектами развития (ГПП/ГПР).

## О проекте

Отдел развития заводит в Property GPP перспективные проекты и ведёт их до БИК. После БИК проект передаётся дальше и сопровождается в DLC (BI Design).

Задача системы — собрать в одном окне то, что сейчас разбросано по разным инструментам: дорожные карты в Excel, задачи и поручения в Teams и Word. Вся информация по проекту (статус, этапы, задачи, ответственные) хранится в одном месте и доступна команде.

## Текущее состояние

Проект на старте. Сейчас в репозитории готов технический каркас:

- вход по email и паролю, разделение прав (пользователь / администратор);
- управление пользователями (для администраторов);
- связка фронтенд — бэкенд — Postgres в Docker Compose.

Бизнес-функции (карточка проекта, этапы, дорожная карта, поручения) ещё предстоит реализовать. Данные на дашборде пока демонстрационные.

## Стек

- `backend/` — Django 5 + Django REST Framework, JWT-аутентификация
- `frontend/` — React 19 + TypeScript (Vite), UI на Mantine
- `docker-compose.yml` — бэкенд, фронтенд и Postgres 17

Интерфейс на русском языке. Правила для разработки и AI-агентов описаны в [AGENTS.md](AGENTS.md).

## Быстрый старт

```bash
cp .env.example .env
docker compose up --build
```

| Сервис       | Адрес                              |
| ------------ | ---------------------------------- |
| Фронтенд     | http://localhost:3000              |
| API бэкенда  | http://localhost:8000              |
| Проверка API | http://localhost:8000/api/health/  |
| Postgres     | localhost:5432                     |

Фронтенд проксирует запросы `/api/*` на бэкенд. Остановить стек: `docker compose down` (данные сохраняются в томе `pgdata`).

### Первый администратор

```bash
docker compose exec backend python manage.py create_admin \
  --email admin@example.com --password '<password>'
```

Команда идемпотентна и также читает `ADMIN_EMAIL` / `ADMIN_PASSWORD` из окружения (см. `.env.example`).

## Аутентификация

Вход по email и паролю. Бэкенд выдаёт короткоживущий access-токен (в теле ответа, хранится только в памяти фронтенда) и refresh-токен в httpOnly-cookie. Refresh-токены ротируются при использовании и попадают в чёрный список при выходе.

| Метод | Эндпоинт             | Доступ    | Назначение                                   |
| ----- | -------------------- | --------- | -------------------------------------------- |
| POST  | `/api/auth/login/`   | публичный | email + пароль → access (+ refresh-cookie)   |
| POST  | `/api/auth/refresh/` | cookie    | новый access-токен, ротация refresh-cookie   |
| POST  | `/api/auth/logout/`  | cookie    | отзыв refresh-токена, очистка cookie         |
| GET   | `/api/auth/me/`      | bearer    | текущий пользователь                         |
| —     | `/api/users/`        | админ     | управление пользователями (`is_staff`)       |
| GET   | `/api/health/`       | публичный | проверка соединения                          |

Страницы фронтенда: `/login`, дашборд `/` (после входа), `/users` (только для администраторов).

## Структура

```
backend/
  config/        настройки Django, urls, wsgi/asgi
  api/           health, аутентификация (JWT), пользователи
  requirements.txt
frontend/
  src/
    api.ts       API-клиент (токены, автообновление)
    App.tsx      layout: шапка, навигация, выход
    auth/        AuthContext, RequireAuth / RequireAdmin
    pages/       LoginPage, DashboardPage, UsersPage
docker-compose.yml
.env.example
AGENTS.md
```

## Частые задачи

```bash
docker compose exec backend python manage.py makemigrations
docker compose exec backend python manage.py migrate
docker compose logs backend      # или frontend / db
```

После добавления зависимости фронтенда пересоберите контейнер с обновлением тома `node_modules`:

```bash
docker compose up -d --build --force-recreate --renew-anon-volumes frontend
```

## Локальный запуск без Docker

```bash
# бэкенд (POSTGRES_HOST=localhost)
cd backend
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
python manage.py migrate
python manage.py runserver

# фронтенд
cd frontend
npm install
npm run dev
```
