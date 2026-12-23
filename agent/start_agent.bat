@echo off
setlocal
cd /d "%~dp0"

echo ====================================================
echo   NexConnect - Starting Desktop Control Agent
echo ====================================================

set PY_CMD=
where python >nul 2>nul
if %ERRORLEVEL%==0 (
  python --version 2>nul | findstr /R "Python 3" >nul
  if %ERRORLEVEL%==0 set PY_CMD=python
)
if "%PY_CMD%"=="" (
  where py >nul 2>nul
  if %ERRORLEVEL%==0 (
    py -3 --version 2>nul | findstr /R "Python 3" >nul
    if %ERRORLEVEL%==0 set PY_CMD=py -3
  )
)

if not "%PY_CMD%"=="" (
  echo Checking Python dependencies...
  %PY_CMD% -m pip install --quiet -r requirements.txt
  echo Agent RUNNING on ws://127.0.0.1:9001
  %PY_CMD% agent.py
  pause
  exit /b 0
)

where node >nul 2>nul
if %ERRORLEVEL%==0 (
  echo Agent RUNNING on ws://127.0.0.1:9001 (Node.js Windows bridge)
  node node-agent.js
  pause
  exit /b 0
)

if exist "C:\Users\rithika\AppData\Local\Programs\nodejs-portable\node-v26.15.1-win-x64\node.exe" (
  echo Agent RUNNING on ws://127.0.0.1:9001 (Portable Node.js Windows bridge)
  "C:\Users\rithika\AppData\Local\Programs\nodejs-portable\node-v26.15.1-win-x64\node.exe" node-agent.js
  pause
  exit /b 0
)

echo Python 3 or Node.js is required to run the Desktop Control Agent.
echo Install Python from https://www.python.org/downloads/ and re-run start_agent.bat.
pause
