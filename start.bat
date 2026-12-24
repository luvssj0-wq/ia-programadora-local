@echo off
setlocal
cd /d "%~dp0"
where python >nul 2>nul
if %errorlevel%==0 (
  python server.py
  goto :eof
)
where py >nul 2>nul
if %errorlevel%==0 (
  py server.py
  goto :eof
)
echo No se encontro Python. Ejecuta install.ps1 en PowerShell.
pause
