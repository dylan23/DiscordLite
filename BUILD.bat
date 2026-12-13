@echo off
cd /d "%~dp0"
"C:\Program Files\dotnet\dotnet.exe" publish -c Release -o out > build.log 2>&1
if exist "out\DiscordLite.exe" (
  echo built out\DiscordLite.exe
) else (
  echo build failed, check build.log
)
pause
