@echo off
chcp 65001 >nul
setlocal
set "ROOT=%~dp0"
if "%ROOT:~-1%"=="\" set "ROOT=%ROOT:~0,-1%"

powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$desktop = [Environment]::GetFolderPath('Desktop');" ^
  "$lnkPath = Join-Path $desktop 'KasaOS Sanal Masaüstü.lnk';" ^
  "$shell = New-Object -ComObject WScript.Shell;" ^
  "$sc = $shell.CreateShortcut($lnkPath);" ^
  "$sc.TargetPath = 'wscript.exe';" ^
  "$sc.Arguments = '\"%ROOT%\KasaOS-Gizli-Baslat.vbs\"';" ^
  "$sc.WorkingDirectory = '%ROOT%';" ^
  "$sc.Description = 'KasaOS Şifreli Sanal Masaüstü';" ^
  "$sc.IconLocation = '%ROOT%\assets\kasaos.ico,0';" ^
  "$sc.Save();" ^
  "Write-Host 'Kisayol olusturuldu:' $lnkPath"
pause
