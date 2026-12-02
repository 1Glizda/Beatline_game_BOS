@echo off
title BeatLine Control Tower (Windows)
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -STA -WindowStyle Hidden -File "%~dp0windows-app\ControlTower.ps1"
