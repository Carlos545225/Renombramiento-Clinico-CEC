@echo off
setlocal
chcp 65001 >nul
title Generador de Ejecutable - Renombramiento Clinico CEC

cd /d "%~dp0"

echo ============================================================================
echo   GENERADOR DE EJECUTABLE (.EXE) - RENOMBRAMIENTO CLINICO CEC
echo ============================================================================
echo.

where npm.cmd >nul 2>&1
if errorlevel 1 (
  if exist "C:\Program Files\nodejs\npm.cmd" set "PATH=C:\Program Files\nodejs;%PATH%"
  if exist "C:\node\npm.cmd" set "PATH=C:\node;%PATH%"
)

where npm.cmd >nul 2>&1
if errorlevel 1 (
  echo [ERROR] No se encontro npm.cmd ni Node.js en el sistema.
  echo         Instale Node.js e intente nuevamente.
  set "EXIT_CODE=1"
  goto :fin
)

if not exist "%~dp0scripts\build-exe.ps1" (
  echo [ERROR] No se encontro el script scripts\build-exe.ps1.
  set "EXIT_CODE=1"
  goto :fin
)

if not exist "%~dp0node_modules" (
  echo [0/3] Instalando dependencias de Node.js...
  call npm.cmd install
  if errorlevel 1 (
    echo [ERROR] Fallo la instalacion de dependencias.
    set "EXIT_CODE=1"
    goto :fin
  )
)

powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\build-exe.ps1"
if errorlevel 1 (
  echo.
  echo [ERROR] No se pudo generar el archivo .exe. Revise los mensajes anteriores.
  set "EXIT_CODE=1"
  goto :fin
)

echo.
echo ============================================================================
echo   EJECUTABLE GENERADO CON EXITO EN:
echo   - %~dp0Renombramiento-Clinico-CEC.exe
echo   - %~dp0Renombramiento-CEC.exe
echo ============================================================================
set "EXIT_CODE=0"

:fin
if /i not "%~1"=="--no-pause" (
  echo.
  pause
)
exit /b %EXIT_CODE%
