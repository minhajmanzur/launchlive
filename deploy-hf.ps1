# Deploy LaunchLive to a free Hugging Face Space (Docker).
#
#   .\deploy-hf.ps1 -Space your-username/launchlive
#
# First create the Space on huggingface.co (SDK: Docker, Blank template) and add
# the secret GOOGLE_API_KEY in the Space settings. Git asks you to sign in on the
# first push: use your Hugging Face username and an access token with write access.
# Your .env file, certificates and local site data are never uploaded.
param(
    [Parameter(Mandatory = $true)][string]$Space
)
$ErrorActionPreference = "Stop"
$here = $PSScriptRoot
$work = Join-Path $env:TEMP ("launchlive-space-" + [guid]::NewGuid().ToString("N").Substring(0, 8))

Write-Host "Cloning the Space $Space ..."
git clone "https://huggingface.co/spaces/$Space" $work
if ($LASTEXITCODE -ne 0) { throw "Couldn't clone the Space. Check the name, and that it exists." }

# Replace the Space's contents with the app (keep its .git folder).
Get-ChildItem $work -Force | Where-Object { $_.Name -ne ".git" } | Remove-Item -Recurse -Force
Copy-Item (Join-Path $here "app") $work -Recurse
Copy-Item (Join-Path $here "static") $work -Recurse
Copy-Item (Join-Path $here "Dockerfile"), (Join-Path $here "requirements.txt"), (Join-Path $here ".dockerignore") $work
Get-ChildItem $work -Recurse -Directory -Filter "__pycache__" | Remove-Item -Recurse -Force

# The Space's README needs this header so Hugging Face builds the Dockerfile on port 7860.
$readme = @'
---
title: LaunchLive
colorFrom: gray
colorTo: gray
sdk: docker
app_port: 7860
pinned: false
short_description: Spoken idea to a live website with an AI employee
---

# LaunchLive

Describe a business out loud. A Google ADK agent crew builds its website and hires an AI
employee that takes real bookings by voice, in English or Arabic.

Open the app directly at its `.hf.space` address so the microphone works.
'@
Set-Content -Path (Join-Path $work "README.md") -Value $readme -Encoding utf8

Push-Location $work
try {
    git add -A
    git commit -m "Deploy LaunchLive" | Out-Null
    Write-Host "Pushing to Hugging Face (sign in if asked) ..."
    git push
    if ($LASTEXITCODE -ne 0) { throw "Push failed." }
} finally {
    Pop-Location
}
Remove-Item $work -Recurse -Force -ErrorAction SilentlyContinue

$owner, $name = $Space.Split("/")
$url = "https://$($owner.ToLower())-$($name.ToLower().Replace('_','-').Replace('.','-')).hf.space"
Write-Host ""
Write-Host "Done. Hugging Face is building it now (about 2-4 minutes)."
Write-Host "Build log: https://huggingface.co/spaces/$Space"
Write-Host "Your app:  $url"
