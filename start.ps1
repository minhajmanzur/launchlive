# Starts LaunchLive and opens the studio.
#   .\start.ps1          live mode if a key is in .env (http://localhost:8040)
#   .\start.ps1 -Https   also lets phones use the microphone (https on port 8443, self-signed certificate)
#   .\start.ps1 -Demo    force the offline crew (no internet needed)
param([switch]$Demo, [switch]$Https)
Set-Location $PSScriptRoot
if (-not (Test-Path .venv)) {
    python -m venv .venv
    .\.venv\Scripts\pip install -r requirements.txt
}
if ($Demo) { $env:LAUNCHLIVE_DEMO = "1" } else { Remove-Item Env:LAUNCHLIVE_DEMO -ErrorAction SilentlyContinue }
if ($Https) {
    .\.venv\Scripts\python -m app.certs
    Start-Process "https://localhost:8443"
    .\.venv\Scripts\python -m uvicorn app.main:app --host 0.0.0.0 --port 8443 --ssl-keyfile certs\key.pem --ssl-certfile certs\cert.pem
} else {
    Start-Process "http://localhost:8040"
    .\.venv\Scripts\python -m uvicorn app.main:app --host 0.0.0.0 --port 8040
}
