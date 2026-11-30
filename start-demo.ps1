# Запуск демо и временной публичной ссылки Cloudflare.
# Запуск: правый клик по файлу -> «Выполнить с помощью PowerShell»
# или в терминале:  powershell -ExecutionPolicy Bypass -File start-demo.ps1
Set-Location $PSScriptRoot

docker info *> $null
if ($LASTEXITCODE -ne 0) {
    Write-Host "Docker не запущен. Откройте Docker Desktop, дождитесь 'Engine running' и запустите скрипт снова." -ForegroundColor Red
    Read-Host "Enter - выход"; exit 1
}

Write-Host "Поднимаю проект..." -ForegroundColor Cyan
docker compose up -d
if ($LASTEXITCODE -ne 0) { Read-Host "Ошибка запуска. Enter - выход"; exit 1 }

# сеть, в которой работает фронтенд (имя зависит от папки проекта)
$frontend = docker compose ps -q frontend
$net = docker inspect -f "{{range `$k, `$v := .NetworkSettings.Networks}}{{`$k}}{{end}}" $frontend

Write-Host "Жду, пока приложение ответит..." -ForegroundColor Cyan
$port = (Select-String -Path .env -Pattern '^FRONTEND_PORT=(\d+)' | ForEach-Object { $_.Matches[0].Groups[1].Value })
if (-not $port) { $port = 3100 }
for ($i = 0; $i -lt 60; $i++) {
    try { Invoke-WebRequest "http://localhost:$port/api/health/" -UseBasicParsing -TimeoutSec 3 | Out-Null; break } catch { Start-Sleep 3 }
}

Write-Host "Запускаю туннель Cloudflare (адрес будет новый)..." -ForegroundColor Cyan
docker rm -f gpp-tunnel *> $null
docker run -d --name gpp-tunnel --restart unless-stopped --network $net cloudflare/cloudflared:latest tunnel --no-autoupdate --url http://frontend:3000 | Out-Null

$url = $null
for ($i = 0; $i -lt 30 -and -not $url; $i++) {
    Start-Sleep 2
    $url = (docker logs gpp-tunnel 2>&1 | Select-String -Pattern 'https://[a-z0-9-]+\.trycloudflare\.com' | Select-Object -First 1).Matches.Value
}

Write-Host ""
Write-Host "Локально:  http://localhost:$port" -ForegroundColor Green
if ($url) { Write-Host "Публично:  $url" -ForegroundColor Green } else { Write-Host "Ссылку получить не удалось: docker logs gpp-tunnel" -ForegroundColor Yellow }
Write-Host "Выключить публичную ссылку: docker rm -f gpp-tunnel"
Read-Host "Enter - закрыть окно"
