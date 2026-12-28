@echo off
REM Double-click to open the PixelMatter studio. ASCII only: cmd.exe reads batch files with the OEM code page.
where node >nul 2>nul
if errorlevel 1 goto nonode
chcp 65001 >nul
node "%~dp0studio.js" %*
if errorlevel 1 pause
exit /b
:nonode
echo Node.js is required: https://nodejs.org
pause
exit /b 1
