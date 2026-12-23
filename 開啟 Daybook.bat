@echo off
REM Open Daybook (any Python 3.9+; installs nothing; works offline).
REM Uses pythonw when it can, so no black window stays open.
chcp 65001 >nul
set PYTHONUTF8=1
cd /d "%~dp0"
REM The no-install version brings its own Python in the "python" folder.
set "PYW="
if exist "%~dp0python\pythonw.exe" set PYW="%~dp0python\pythonw.exe"
if not defined PYW where pyw >nul 2>nul && set "PYW=pyw -3"
if not defined PYW if exist "%USERPROFILE%\anaconda3\pythonw.exe" set PYW="%USERPROFILE%\anaconda3\pythonw.exe"
if not defined PYW where pythonw >nul 2>nul && set "PYW=pythonw"
if not defined PYW if exist "%LOCALAPPDATA%\Programs\Python\Python312\pythonw.exe" set PYW="%LOCALAPPDATA%\Programs\Python\Python312\pythonw.exe"
if defined PYW goto run
set "PY="
where py >nul 2>nul && set "PY=py -3"
if not defined PY if exist "%USERPROFILE%\anaconda3\python.exe" set PY="%USERPROFILE%\anaconda3\python.exe"
if not defined PY where python >nul 2>nul && set "PY=python"
if not defined PY if exist "%LOCALAPPDATA%\Programs\Python\Python312\python.exe" set PY="%LOCALAPPDATA%\Programs\Python\Python312\python.exe"
if not defined PY goto nopython
set PYW=%PY%

:run
start "" %PYW% "%~dp0Daybook.pyw"
exit /b

:nopython
echo  [ERROR] Python not found. Install Python 3.9 or newer (python.org) or Anaconda first.
pause
exit /b 1
