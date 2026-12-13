$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if (-not (Test-Path assets\background.webp)) { Write-Warning 'assets\background.webp missing' }
dotnet publish -c Release -o out
if ($LASTEXITCODE -ne 0) { throw 'build failed' }
Write-Host "built out\DiscordLite.exe"
