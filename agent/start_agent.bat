@echo off
setlocal
cd /d "%~dp0"

echo ====================================================
echo   NexConnect - Starting Desktop Control Agent
echo ====================================================

where python >nul 2>nul
if %ERRORLEVEL%==0 (
  python --version | findstr /R "Python 3" >nul
  if %ERRORLEVEL%==0 (
    echo Checking Python dependencies...
    python -m pip install --quiet -r requirements.txt
    echo Starting Python pyautogui agent...
    echo Desktop Control Agent is RUNNING on ws://localhost:9001
    python agent.py
    pause
    exit /b 0
  )
)

where node >nul 2>nul
if %ERRORLEVEL%==0 (
  echo Starting Node.js Windows input agent on ws://localhost:9001 ...
  node node-agent.js
  pause
  exit /b 0
)

if exist "C:\Users\rithika\AppData\Local\Programs\nodejs-portable\node-v26.15.1-win-x64\node.exe" (
  echo Starting portable Node.js Windows input agent on ws://localhost:9001 ...
  "C:\Users\rithika\AppData\Local\Programs\nodejs-portable\node-v26.15.1-win-x64\node.exe" node-agent.js
  pause
  exit /b 0
)

echo Python 3 or Node.js is required to run the Desktop Control Agent.
echo Install Python from https://www.python.org/downloads/ and re-run start_agent.bat.
pause
