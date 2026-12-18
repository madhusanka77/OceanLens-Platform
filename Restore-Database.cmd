@echo off
setlocal
cd /d "%~dp0"
if exist ".venv\Scripts\python.exe" goto venv
where py >nul 2>nul
if errorlevel 1 goto python
py -3 -m deploy.stack restore %*
goto result
:venv
".venv\Scripts\python.exe" -m deploy.stack restore %*
goto result
:python
python -m deploy.stack restore %*
:result
if errorlevel 1 goto fail
pause
exit /b 0
:fail
echo Check Docker Desktop, Python 3.11 or newer, and README.md.
pause
exit /b 1
