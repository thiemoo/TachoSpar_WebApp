"""Lokaler Webserver für die App (wird von „App starten.bat“ gestartet).

Wie `python -m http.server`, aber mit „Cache-Control: no-cache“: Der Browser fragt bei jedem Laden nach,
ob sich eine Datei geändert hat. So ist nach einer Änderung sofort die neue Version zu sehen, ohne Strg+F5.
Nur für den eigenen Rechner gedacht (lauscht auf 127.0.0.1).
"""
import functools
import http.server
import sys
from pathlib import Path

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8000   # z. B. „py server.py 8080“, falls 8000 belegt ist
ORDNER = Path(__file__).resolve().parent.parent / 'public'


class OhneZwischenspeicher(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()


if __name__ == '__main__':
    handler = functools.partial(OhneZwischenspeicher, directory=str(ORDNER))
    with http.server.ThreadingHTTPServer(('127.0.0.1', PORT), handler) as server:
        print(f'Fahrtkosten-Tracker läuft auf http://localhost:{PORT} – zum Beenden dieses Fenster schließen.')
        server.serve_forever()
