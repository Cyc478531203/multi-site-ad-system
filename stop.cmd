@echo off
powershell.exe -NoProfile -File "%~dp0local.ps1" stop %*
if errorlevel 1 exit /b 1
echo Sites stopped. Local data retained.
