$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$nodeExe = 'C:\Users\rithika\AppData\Local\Programs\nodejs-portable\node-v26.15.1-win-x64\node.exe'

# Start isolated MySQL 8.0 on 127.0.0.1:3307 if not already listening
$listening = netstat -ano | findstr ":3307 "
if (-not $listening) {
  Write-Host 'Starting RemoteConnect MySQL 8.0 on port 3307...' -ForegroundColor Cyan
  Start-Process powershell -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$root\database\start-local-mysql.ps1`"" -WindowStyle Minimized
  Start-Sleep -Seconds 3
}

Write-Host 'Starting RemoteConnect Pro server on http://localhost:5000 ...' -ForegroundColor Green
Set-Location (Join-Path $root 'backend')
& $nodeExe server.js
