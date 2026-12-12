@echo off
chcp 65001 >nul
title Deck Board
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  O Node.js nao esta instalado. Baixe em https://nodejs.org ^(versao LTS^) e rode de novo.
  echo.
  pause
  exit /b 1
)

if not exist node_modules (
  echo Instalando dependencias pela primeira vez...
  call npm install --omit=dev
)

node server\index.js --open
pause
