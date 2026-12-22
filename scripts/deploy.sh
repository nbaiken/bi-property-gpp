#!/usr/bin/env bash
# Выкатка на прод одной командой: тесты → сборка фронта → код на сервер → образы → перезапуск → проверка.
# Сервер не ходит в PyPI/npm, поэтому новый образ = прошлый базовый (gpp-*:prev) + свежий код.
# Новые зависимости (requirements.txt, package.json) так НЕ выкатываются — для них нужна полная сборка.
#
#   scripts/deploy.sh            — бэкенд и фронтенд
#   scripts/deploy.sh backend    — только бэкенд (или frontend)
#   scripts/deploy.sh rollback before-20261211-1030   — вернуть прошлые образы
#
# Адрес сервера: DEPLOY_HOST в .env (например root@1.2.3.4), ключ: DEPLOY_KEY (по умолчанию ~/.ssh/gpp_deploy).
set -euo pipefail
cd "$(dirname "$0")/.."

env_get() { grep -E "^$1=" .env 2>/dev/null | tail -1 | cut -d= -f2- || true; }
HOST=${DEPLOY_HOST:-$(env_get DEPLOY_HOST)}
KEY=${DEPLOY_KEY:-$(env_get DEPLOY_KEY)}
KEY=${KEY:-$HOME/.ssh/gpp_deploy}
[ -n "$HOST" ] || { echo "Укажите DEPLOY_HOST в .env (например root@1.2.3.4)"; exit 1; }
SSH=(ssh -i "$KEY" "$HOST")
DC="docker compose -p monorepo-main"
REMOTE_UP='cd /opt/gpp && docker compose -f docker-compose.prod.yml'

health() {
  "${SSH[@]}" 'for i in $(seq 1 24); do c=$(curl -s -o /dev/null -w "%{http_code}" https://gpp.biproperty.kz/api/health/); [ "$c" = 200 ] && break; sleep 5; done
    echo "health: $c"; cd /opt/gpp; echo "ошибок в логе за 2 мин: $(docker compose -f docker-compose.prod.yml logs --since 2m backend 2>&1 | grep -ci traceback || true)"
    [ "$c" = 200 ]'
}

if [ "${1:-}" = rollback ]; then
  TAG=${2:?укажите тег, например before-20261211-1030 (список: docker images на сервере)}
  "${SSH[@]}" "set -e; for s in backend frontend; do docker image inspect gpp-\$s:$TAG >/dev/null 2>&1 && docker tag gpp-\$s:$TAG gpp-\$s:latest; done; $REMOTE_UP up -d --no-build backend frontend"
  health; exit
fi

WHAT=${1:-all}
case "$WHAT" in all|backend|frontend) ;; *) echo "неизвестно: $WHAT"; exit 1 ;; esac
[ -z "$(git status --porcelain)" ] || echo "⚠ есть незакоммиченные изменения — выкатится рабочая копия"

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
SERVICES=""
if [ "$WHAT" != frontend ]; then
  echo "== тесты бэкенда"
  $DC exec -T backend python manage.py test 2>&1 | tail -3
  $DC exec -T backend python manage.py test >/dev/null 2>&1 || { echo "тесты упали — выкатка отменена"; exit 1; }
  tar -czf "$TMP/be.tgz" -C backend projects api
  SERVICES="$SERVICES backend"
fi
if [ "$WHAT" != backend ]; then
  echo "== проверка типов и сборка фронтенда"
  $DC exec -T frontend npx tsc -p tsconfig.json --noEmit
  $DC exec -T frontend npx vite build | tail -1
  tar -czf "$TMP/fe.tgz" -C frontend/dist .
  SERVICES="$SERVICES frontend"
fi

TAG=before-$(date +%Y%m%d-%H%M)
echo "== выкатка:$SERVICES (откат: scripts/deploy.sh rollback $TAG)"
"${SSH[@]}" "mkdir -p /root/deploy && rm -f /root/deploy/*.tgz"
scp -q -i "$KEY" "$TMP"/*.tgz "$HOST:/root/deploy/"
"${SSH[@]}" "set -e
  if [ -f /root/deploy/be.tgz ]; then
    docker tag gpp-backend:latest gpp-backend:$TAG
    rm -rf /root/bld/be && mkdir -p /root/bld/be && tar -xzf /root/deploy/be.tgz -C /root/bld/be
    # старый код из базового образа убираем, чтобы удалённые файлы не остались жить
    printf 'FROM gpp-backend:prev\nRUN rm -rf /app/projects /app/api\nCOPY projects/ /app/projects/\nCOPY api/ /app/api/\n' > /root/bld/be/Dockerfile
    docker build -q -t gpp-backend:latest /root/bld/be >/dev/null
  fi
  if [ -f /root/deploy/fe.tgz ]; then
    docker tag gpp-frontend:latest gpp-frontend:$TAG
    rm -rf /root/bld/fe && mkdir -p /root/bld/fe/dist && tar -xzf /root/deploy/fe.tgz -C /root/bld/fe/dist
    printf 'FROM gpp-frontend:prev\nCOPY dist/ /usr/share/nginx/html/\n' > /root/bld/fe/Dockerfile
    docker build -q -t gpp-frontend:latest /root/bld/fe >/dev/null
  fi
  $REMOTE_UP up -d --no-build$SERVICES 2>&1 | tail -1
  echo \"$(git rev-parse --short HEAD) $TAG$SERVICES\" >> /opt/gpp/DEPLOYED"
health || { echo "сайт не поднялся — откат: scripts/deploy.sh rollback $TAG"; exit 1; }
echo "готово"
