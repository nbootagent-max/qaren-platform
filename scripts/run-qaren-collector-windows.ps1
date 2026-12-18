$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$collectorDir = Join-Path $root "collector"
$python = Join-Path $collectorDir ".venv\Scripts\python.exe"
$logDir = Join-Path $root "logs"
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
if (-not (Test-Path $python)) { throw "Collector virtual environment is missing. Run setup-qaren-collector-windows.ps1 first." }
Set-Location $collectorDir
& $python -m uvicorn app:app --host 127.0.0.1 --port 8088 *>> (Join-Path $logDir "collector.log")
