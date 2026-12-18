@echo off
cd /d "%~dp0"
docker compose -p oceanlens --env-file .env.postgis -f compose.yaml stop db
if errorlevel 1 pause
