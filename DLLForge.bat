@echo off
setlocal
cd /d "%~dp0"

where python >nul 2>nul
if errorlevel 1 (
  echo Python 3.10 or newer is required.
  echo Install it from https://www.python.org/downloads/ and try again.
  pause
  exit /b 1
)

python app.py %*
if errorlevel 1 (
  echo.
  echo DLL FORGE exited with an error. See logs\forge.log for details.
  pause
)
endlocal
