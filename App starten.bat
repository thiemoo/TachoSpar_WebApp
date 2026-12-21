@echo off
rem Startet die Web-App lokal: kleiner Webserver auf http://localhost:8000 und Browser.
rem Zum Beenden das Fenster "Fahrtkosten-Tracker Server" schliessen.
cd /d "%~dp0"

set PY=
where py >nul 2>nul && set PY=py
if not defined PY where python >nul 2>nul && set PY=python
if not defined PY (
    echo Python wurde nicht gefunden. Bitte von https://www.python.org installieren.
    pause
    exit /b 1
)

start "Fahrtkosten-Tracker Server" /min %PY% entwicklung\server.py
timeout /t 2 /nobreak >nul
start "" http://localhost:8000
