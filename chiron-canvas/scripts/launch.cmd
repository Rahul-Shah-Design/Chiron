@echo off
title Chiron Studio
if "%~1"=="--slides" title Chiron Slides
cd /d "%~dp0.."
node scripts\launch.js %*
if errorlevel 1 pause
