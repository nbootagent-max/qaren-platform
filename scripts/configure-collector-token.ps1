$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$envPath = Join-Path $root ".env.collector"
if (-not (Test-Path $envPath)) {
    throw "ملف .env.collector غير موجود. انسخ .env.collector.example أولاً وأدخل مفاتيح Supabase."
}

$lines = [System.Collections.Generic.List[string]]::new()
[System.IO.File]::ReadAllLines($envPath) | ForEach-Object { $lines.Add($_) }

$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
try {
    $bytes = New-Object byte[] 48
    $rng.GetBytes($bytes)
    $token = [Convert]::ToBase64String($bytes).TrimEnd("=").Replace("+", "-").Replace("/", "_")
}
finally {
    $rng.Dispose()
}

# Upload the same token as a Worker secret without printing it.
$token | npx wrangler secret put COLLECTOR_WORKER_TOKEN --name qaren-platform
if ($LASTEXITCODE -ne 0) {
    throw "تعذر حفظ السر في Cloudflare. لم يتم تعديل .env.collector."
}

$tokenLine = "WORKER_TOKEN=$token"
$found = $false
for ($i = 0; $i -lt $lines.Count; $i++) {
    if ($lines[$i] -match '^\s*WORKER_TOKEN=') {
        $lines[$i] = $tokenLine
        $found = $true
        break
    }
}
if (-not $found) {
    $lines.Add($tokenLine)
}

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllLines($envPath, $lines, $utf8NoBom)

Write-Host "تم إعداد WORKER_TOKEN محلياً وحفظ COLLECTOR_WORKER_TOKEN كسِر في Cloudflare."
Write-Host "أعد تشغيل جامع الأسعار بعد تنفيذ هذا السكربت."
