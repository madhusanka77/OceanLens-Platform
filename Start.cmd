@echo off
setlocal
cd /d "%~dp0"
if not exist "backend\web\index.html" goto wrongfolder
if not exist "requirements.txt" goto wrongfolder
if exist ".venv\Scripts\python.exe" goto deps
py -3.11 -m venv .venv
if errorlevel 1 python -m venv .venv
if not exist ".venv\Scripts\python.exe" goto fail
:deps
if exist ".venv\oceanlens-installed" goto launch
".venv\Scripts\python.exe" -m pip install -r requirements.txt
if errorlevel 1 goto fail
echo ok > ".venv\oceanlens-installed"
:launch
".venv\Scripts\python.exe" -m backend.serve
if errorlevel 1 goto fail
exit /b 0
:fail
echo Check Python 3.11+, network access for setup, and the error above.
pause
exit /b 1

:wrongfolder
echo This patch belongs inside your existing OceanLens folder.
echo Copy the backend folder and both CMD files next to your existing requirements.txt.
pause
exit /b 1
