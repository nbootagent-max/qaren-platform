param(
    [string]$ProjectPath = (Join-Path $env:USERPROFILE "Desktop\qaren-platform-windows")
)
$ErrorActionPreference = "Stop"
$root = [System.IO.Path]::GetFullPath($ProjectPath)

Write-Host "Qaren Collector Windows setup" -ForegroundColor Cyan
if (-not (Test-Path (Join-Path $root ".git"))) {
    $backupEnv = $null
    if (Test-Path $root) {
        $existingEnv = Join-Path $root ".env.collector"
        $backupPath = "$root.backup-$(Get-Date -Format 'yyyyMMdd-HHmmss')"
        if (Test-Path $existingEnv) {
            $backupEnv = Join-Path $env:TEMP ("qaren-env-" + [guid]::NewGuid().ToString("N") + ".txt")
            Copy-Item $existingEnv $backupEnv
        }
        Move-Item $root $backupPath
        Write-Host "Existing folder preserved at: $backupPath" -ForegroundColor Yellow
    }
    git clone https://github.com/nbootagent-max/qaren-platform.git $root
    if ($LASTEXITCODE -ne 0) { throw "Could not clone qaren-platform." }
    if ($backupEnv) {
        Copy-Item $backupEnv (Join-Path $root ".env.collector") -Force
        Remove-Item $backupEnv -Force
    }
}
Set-Location $root

$gitStatus = git status --porcelain
if ($LASTEXITCODE -ne 0) { throw "Git is not available or repository status could not be read." }
if ($gitStatus) {
    throw "There are local changes in this folder. Commit or back them up before updating; this script will not overwrite them."
}

git fetch origin
if ($LASTEXITCODE -ne 0) { throw "git fetch failed." }
git switch main
if ($LASTEXITCODE -ne 0) {
    git switch --track -c main origin/main
    if ($LASTEXITCODE -ne 0) { throw "Could not switch to the main branch." }
}
git pull --ff-only origin main
if ($LASTEXITCODE -ne 0) { throw "Could not fast-forward to origin/main." }

$envPath = Join-Path $root ".env.collector"
if (-not (Test-Path $envPath)) {
    throw ".env.collector is missing. Copy .env.collector.example to .env.collector and fill SUPABASE_SERVICE_ROLE_KEY and WORKER_TOKEN. Keep this file private."
}
$envText = Get-Content -Raw $envPath
foreach ($required in @("SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "WORKER_TOKEN")) {
    if ($envText -notmatch "(?m)^\s*$required\s*=\s*(?!replace_with)(\S.+|\S)\s*$") {
        throw "$required is missing or still has its example placeholder in .env.collector."
    }
}

$pythonVersion = & py -3.12 --version 2>&1
if ($LASTEXITCODE -ne 0) { throw "Python 3.12 is required. Install Python 3.12 with the Python launcher, then rerun this script." }

$collectorDir = Join-Path $root "collector"
$venvPython = Join-Path $collectorDir ".venv\Scripts\python.exe"
if (-not (Test-Path $venvPython)) {
    py -3.12 -m venv (Join-Path $collectorDir ".venv")
    if ($LASTEXITCODE -ne 0) { throw "Could not create the Python virtual environment." }
}
& $venvPython -m pip install --upgrade pip
if ($LASTEXITCODE -ne 0) { throw "Could not upgrade pip." }
& $venvPython -m pip install -r (Join-Path $collectorDir "requirements.txt")
if ($LASTEXITCODE -ne 0) { throw "Could not install collector dependencies." }

Push-Location $collectorDir
try {
    & $venvPython -m unittest discover -v
    if ($LASTEXITCODE -ne 0) { throw "Collector unit tests failed. The running service was not replaced." }
}
finally { Pop-Location }

$taskName = "Qaren Price Collector"
$listener = Get-NetTCPConnection -LocalPort 8088 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
if ($listener) {
    $process = Get-CimInstance Win32_Process -Filter "ProcessId = $($listener.OwningProcess)"
    if ($process.CommandLine -notmatch "uvicorn.*app:app") {
        throw "Port 8088 is occupied by another process (PID $($listener.OwningProcess)). It was not stopped."
    }
    Stop-Process -Id $listener.OwningProcess -Force
    Start-Sleep -Seconds 2
}

$runner = Join-Path $PSScriptRoot "run-qaren-collector-windows.ps1"
$actionArgs = '-NoProfile -ExecutionPolicy Bypass -File "' + $runner + '"'
$action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument $actionArgs -WorkingDirectory $root
$trigger = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Description "Starts Qaren price collector and its smart store schedule at Windows sign-in." -Force | Out-Null
Start-ScheduledTask -TaskName $taskName

$health = $null
for ($i = 0; $i -lt 20; $i++) {
    Start-Sleep -Seconds 1
    try {
        $health = Invoke-RestMethod -Uri "http://127.0.0.1:8088/health" -TimeoutSec 3
        if ($health.status -eq "ok" -and $health.scheduler_running -eq $true) { break }
    } catch { }
}
if (-not $health -or $health.status -ne "ok" -or $health.scheduler_running -ne $true) {
    throw "The scheduled collector did not become healthy. Check logs\collector.log and Task Scheduler."
}

Write-Host ""
Write-Host "Collector is running and scheduled at Windows sign-in." -ForegroundColor Green
Write-Host "Local health: http://127.0.0.1:8088/health"
Write-Host "Logs: $root\logs\collector.log"
try {
    $external = Invoke-RestMethod -Uri "https://api-qaren.mzaiabot.bid/health" -TimeoutSec 8
    Write-Host "Cloudflare tunnel health: $($external.status)" -ForegroundColor Green
} catch {
    Write-Warning "Local collector is healthy, but api-qaren.mzaiabot.bid did not respond. Check the existing Cloudflare Tunnel service."
}
