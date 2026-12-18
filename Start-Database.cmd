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
if exist ".venv\oceanlens-08-installed" goto launch
".venv\Scripts\python.exe" -m pip install --only-binary=:all: -r requirements-ml.txt
if errorlevel 1 goto basic
".venv\Scripts\python.exe" -c "import backend.ml"
if errorlevel 1 goto basic
echo ok > ".venv\oceanlens-08-installed"
goto launch
:basic
echo ML setup incomplete. Run Install-ML.cmd to retry. Starting the core dashboard.
".venv\Scripts\python.exe" -m pip install -r requirements.txt
if errorlevel 1 goto fail
:launch
".venv\Scripts\python.exe" -m backend.launch %*
if errorlevel 1 goto fail
exit /b 0
:fail
echo Check Docker Desktop, internet and Python 3.11+. See README.md
pause
exit /b 1

:wrongfolder
echo This patch belongs inside your existing OceanLens folder.
echo Copy the backend folder and both CMD files next to your existing requirements.txt.
pause
exit /b 1
