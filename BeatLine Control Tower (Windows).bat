@echo off
title BeatLine Control Tower (Windows)
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -STA -WindowStyle Hidden -File "%~dp0windows-app\ControlTower.ps1"
if errorlevel 1 (
    echo.
    echo BeatLine Control Tower exited with an error. Check windows-app\last-error.log for details.
    pause
)
