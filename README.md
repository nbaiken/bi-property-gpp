# Шаблон проекта: Django + React + Postgres

## О проекте

Это **шаблон-заготовка (boilerplate)** для веб-приложений на стеке
Django + React + Postgres — не готовый продукт, а стартовая точка, чтобы не
настраивать одно и то же с нуля в каждом новом проекте.

**Цель** — дать команде готовый каркас с уже решёнными «скучными» задачами:
аутентификация, разделение прав (обычный пользователь / админ), связка
фронтенд–бэкенд–БД и контейнеризация. Разработчик клонирует репозиторий,
поднимает `docker compose up` и сразу начинает писать бизнес-логику, а не
возится с настройкой авторизации и окружения.

Стартовый монорепозиторий:

- `backend/` — API на Django + Django REST Framework с JWT-аутентификацией
- `frontend/` — React + TypeScript (Vite), UI на Mantine, защищённые маршруты
- `docker-compose.yml` — запускает бэкенд, фронтенд и базу данных Postgres

Доступ к приложению закрыт авторизацией: access-токен (JWT) возвращается в теле
ответа, а refresh-токен хранится в httpOnly-cookie. Описание эндпоинтов и того,
как создать первого администратора, см. в разделе
[Аутентификация](#аутентификация).

## Быстрый старт

```bash
cp .env.example .env
docker compose up --build
```

Сервисы:

| Сервис      | URL                                  |
| ----------- | ------------------------------------ |
| Фронтенд    | http://localhost:3000                |
| API бэкенда | http://localhost:8000                |
| Проверка API | http://localhost:8000/api/health/   |
| Postgres    | localhost:5432                       |

Фронтенд (`frontend/`) проксирует запросы `/api/*` на бэкенд Django, поэтому
главная страница обращается к `/api/health/` и показывает, доступен ли бэкенд.

Остановить стек: `docker compose down` (данные сохраняются в томе `pgdata`).

## Аутентификация

Вход выполняется по **email + паролю**. Бэкенд выдаёт короткоживущий
**access-токен** (JWT, возвращается в JSON-теле и хранится в памяти фронтенда) и
долгоживущий **refresh-токен** (JWT, хранится в httpOnly `Secure`-cookie).
Refresh-токены ротируются при использовании и попадают в чёрный список при выходе.

| Метод  | Эндпоинт             | Авторизация | Назначение                               |
| ------ | -------------------- | ----------- | ---------------------------------------- |
| POST   | `/api/auth/login/`   | публичный   | email + пароль → access (+ refresh-cookie) |
| POST   | `/api/auth/refresh/` | cookie      | новый access-токен; ротирует refresh-cookie |
| POST   | `/api/auth/logout/`  | cookie      | заносит refresh-токен в чёрный список, очищает cookie |
| GET    | `/api/auth/me/`      | bearer      | текущий пользователь                     |
| —      | `/api/users/`        | админ       | CRUD управления пользователями (только `is_staff`) |
| GET    | `/api/health/`       | публичный   | проверка соединения                      |

Страницы фронтенда: `/login`, дашборд на `/` (требует авторизации) и `/users`
(только для админов). Выход — в меню пользователя в шапке.

### Создание первого администратора

```bash
docker compose exec backend python manage.py create_admin \
  --email admin@example.com --password '<password>'
```

Команда идемпотентна и также читает `ADMIN_EMAIL` / `ADMIN_PASSWORD` из
окружения (см. `.env.example`). Встроенная команда Django `createsuperuser`
тоже остаётся доступной.

## Продакшн

`docker-compose.prod.yml` запускает стек так, как вы развернули бы его в бою —
без bind-монтирования исходников, код запечён в образы:

- **backend** — `gunicorn` (не `runserver`), при старте выполняет `migrate` +
  `collectstatic`, `DEBUG=False`. Собственная статика Django (admin) раздаётся
  через WhiteNoise.
- **frontend** — многоэтапная сборка (`frontend/Dockerfile.prod`): `npm run build`,
  затем статический бандл раздаётся через **nginx**, который также проксирует
  `/api/`, `/admin/` и `/static/` на бэкенд.
- **db** — Postgres, не доступен с хоста.

```bash
cp .env.example .env   # задайте реальный SECRET_KEY, DEBUG=False, ALLOWED_HOSTS, надёжный POSTGRES_PASSWORD
docker compose -f docker-compose.prod.yml up --build -d
```

После этого всё приложение раздаётся с **http://localhost** (порт 80). Перед
запуском в бой убедитесь, что в `.env` указаны уникальный `SECRET_KEY`,
`DEBUG=False` и ваш реальный домен в `ALLOWED_HOSTS`.

## Структура проекта

```
backend/
  config/        Проект Django (настройки, urls, wsgi/asgi)
  api/           Приложение: health, auth (JWT), управление пользователями
    auth.py        JWT-сериализатор на основе email
    serializers.py сериализаторы пользователей
    views.py       эндпоинты auth + пользователей
    management/commands/create_admin.py
  requirements.txt
frontend/
  src/
    api.ts       API-клиент (работа с токенами, авто-обновление)
    App.tsx      авторизованный layout (шапка, навигация, выход)
    auth/        AuthContext + защита маршрутов (RequireAuth/RequireAdmin)
    pages/       LoginPage, DashboardPage, UsersPage
  vite.config.ts
docker-compose.yml
.env.example
```

## Частые задачи

Запуск management-команд Django внутри контейнера:

```bash
docker compose exec backend python manage.py createsuperuser
docker compose exec backend python manage.py makemigrations
docker compose exec backend python manage.py migrate
```

Добавить зависимость фронтенда:

```bash
docker compose exec frontend npm install <package>
```

## Локальная разработка без Docker

Бэкенд:

```bash
cd backend
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
# укажите POSTGRES_HOST на работающий Postgres (например, localhost)
python manage.py migrate
python manage.py runserver
```

Фронтенд:

```bash
cd frontend
npm install
npm run dev
```
