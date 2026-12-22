#!/bin/sh
# Старт бэкенда: миграции, справочники, админ, демо-импорт (DEMO_IMPORT=1).
set -e
python manage.py migrate --noinput
python manage.py seed
python manage.py ensure_bucket
if [ -n "$ADMIN_EMAIL" ] && [ -n "$ADMIN_PASSWORD" ]; then python manage.py create_admin; fi
if [ "$DEMO_IMPORT" = "1" ]; then python manage.py import_portfolio; fi
exec "$@"
