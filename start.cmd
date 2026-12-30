@echo off
powershell.exe -NoProfile -File "%~dp0local.ps1" start %*
if errorlevel 1 exit /b 1
echo Four sites ready. Open the shop URL shown above.
