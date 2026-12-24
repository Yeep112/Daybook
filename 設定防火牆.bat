@echo off
REM ============================================================
REM  Lock Daybook: Windows Firewall blocks it from going online.
REM  Needed once. Windows asks for permission; you press Yes.
REM  Only Daybook's own copy of Python is blocked.
REM  Run it again to check the lock, or to remove it.
REM ============================================================
chcp 65001 >nul
set PYTHONUTF8=1
set PYTHONIOENCODING=utf-8
cd /d "%~dp0"
if not exist "%~dp0tools\lock.py" goto notool

set "PY="
if exist "%~dp0python\python.exe" set PY="%~dp0python\python.exe"
if not defined PY where py >nul 2>nul && set "PY=py -3"
if not defined PY if exist "%USERPROFILE%\anaconda3\python.exe" set PY="%USERPROFILE%\anaconda3\python.exe"
if not defined PY where python >nul 2>nul && set "PY=python"
if not defined PY if exist "%LOCALAPPDATA%\Programs\Python\Python312\python.exe" set PY="%LOCALAPPDATA%\Programs\Python\Python312\python.exe"
if not defined PY goto nopython

%PY% -X utf8 "%~dp0tools\lock.py"
echo.
pause
exit /b

:nopython
echo  [ERROR] Python not found. Install Python 3.9 or newer (python.org) or Anaconda first.
pause
exit /b 1

:notool
echo  [ERROR] Put this file inside the Daybook folder (next to Daybook.pyw).
pause
exit /b 1
