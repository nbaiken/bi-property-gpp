@echo off
rem Двойной клик: поднимает проект и публичную ссылку. Окно не закрывается само.
chcp 65001 >nul
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-demo.ps1"
echo.
pause
