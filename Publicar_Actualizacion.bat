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
echo Este asistente incrementara automaticamente la version, compilara el nuevo
echo Renombramiento-Clinico-CEC.exe y lo subira a GitHub para que todos los
echo equipos con el .exe reciban el aviso de nueva actualizacion.
echo.

set "NOTAS_UPD="
set /p "NOTAS_UPD=Escriba brevemente que cambio (o pulse Enter para continuar): "

if "%NOTAS_UPD%"=="" (
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\publish-release.ps1"
) else (
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\publish-release.ps1" -Notas "%NOTAS_UPD%"
)

if errorlevel 1 (
  echo.
  echo [ERROR] No se pudo completar la publicacion de la actualizacion.
  pause
  exit /b 1
)

echo.
pause
exit /b 0
