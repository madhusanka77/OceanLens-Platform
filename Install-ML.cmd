@echo off
setlocal
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" goto missing
".venv\Scripts\python.exe" -m pip install --only-binary=:all: -r requirements-ml.txt
if errorlevel 1 goto fail
".venv\Scripts\python.exe" -c "import backend.ml"
if errorlevel 1 goto fail
echo ok > ".venv\oceanlens-08-installed"
echo Models ready. Restart Start-Database.cmd.
pause
exit /b 0
:missing
echo Run Start-Database.cmd first.
pause
exit /b 1
:fail
echo Check the errors above. Use 64-bit Python 3.11 and an internet connection.
pause
exit /b 1
