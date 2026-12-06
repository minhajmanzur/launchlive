# Starts LaunchLive and opens the studio. Usage:  .\start.ps1        (live if a key is in .env)
#                                                 .\start.ps1 -Demo  (force the offline crew)
param([switch]$Demo)
Set-Location $PSScriptRoot
if (-not (Test-Path .venv)) {
    python -m venv .venv
    .\.venv\Scripts\pip install -r requirements.txt
}
if ($Demo) { $env:LAUNCHLIVE_DEMO = "1" } else { Remove-Item Env:LAUNCHLIVE_DEMO -ErrorAction SilentlyContinue }
Start-Process "http://localhost:8040"
.\.venv\Scripts\python -m uvicorn app.main:app --host 0.0.0.0 --port 8040
