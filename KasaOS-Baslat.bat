@echo off
chcp 65001 >nul
setlocal
set "ROOT=%~dp0"
if "%ROOT:~-1%"=="\" set "ROOT=%ROOT:~0,-1%"
cd /d "%ROOT%"

if not exist "%ROOT%\node_modules\electron\dist\electron.exe" (
    echo [KasaOS] Electron bulunamadi, kurulum baslatiliyor...
    call npm.cmd install --save-dev electron
    if errorlevel 1 (
        echo [KasaOS] Hata: Electron yuklenemedi. Internet baglantinizi ve Node.js kurulumunu kontrol edin.
        pause
        exit /b 1
    )
)

echo [KasaOS] Sifreli Sanal Masaustu baslatiliyor...
start "" "%ROOT%\node_modules\electron\dist\electron.exe" "%ROOT%"
exit /b 0
