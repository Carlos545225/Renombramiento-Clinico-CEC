@echo off
setlocal
chcp 65001 >nul
title Publicar Nueva Actualizacion (.EXE) - Renombramiento Clinico CEC

cd /d "%~dp0"

echo ============================================================================
echo   PUBLICADOR DE NUEVA ACTUALIZACION (.EXE) EN GITHUB RELEASES
echo   Repositorio: Carlos545225/Renombramiento-Clinico-CEC
echo ============================================================================
echo.
echo Este asistente compilara el nuevo Renombramiento-Clinico-CEC.exe y lo subira
echo a GitHub para que todos los equipos con el .exe reciban la actualizacion.
echo.

set "VER_UPD="
set /p "VER_UPD=Version a publicar (ej. 1.1.0, o pulse Enter para usar la sugerida): "

set "NOTAS_UPD="
set /p "NOTAS_UPD=Escriba brevemente que cambio (o pulse Enter para continuar): "

set "PS_ARGS="
if not "%VER_UPD%"=="" set "PS_ARGS=%PS_ARGS% -Version ""%VER_UPD%"""
if not "%NOTAS_UPD%"=="" set "PS_ARGS=%PS_ARGS% -Notas ""%NOTAS_UPD%"""

powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\publish-release.ps1"%PS_ARGS%

if errorlevel 1 (
  echo.
  echo [ERROR] No se pudo completar la publicacion de la actualizacion.
  pause
  exit /b 1
)

echo.
pause
exit /b 0
