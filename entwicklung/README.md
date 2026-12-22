# TachoSpar – Entwicklung

Web-Version der Desktop-App [PendlerApp](https://github.com/thiemoo/PendlerApp): HTML, CSS und JavaScript ohne
Build-Schritt. Daten liegen in **Firebase** (Cloud Firestore, Anmeldung mit E-Mail und Passwort). Solange in
`public/js/firebase-config.js` kein Projekt eingetragen ist, bleiben sie im Browser (localStorage).

## Lokal starten

`App starten.bat` oder von Hand:

```powershell
py entwicklung/server.py
```

Ein Webserver ist nötig, weil der Browser von `file://` keine JavaScript-Module lädt und die Firebase-Anmeldung
eine Webadresse braucht. `server.py` ist `python -m http.server` mit `Cache-Control: no-cache`, damit nach
Änderungen sofort die neue Version im Browser ist; ein anderer Port geht mit `py entwicklung/server.py 8080`.

## Design

Die Farben kommen aus dem Logo (Marineblau, Grün, Weiß) und von deutschen Straßenschildern: Gelb steht für das Auto,
Blau für den Zug, Weiß für das, was man tatsächlich zahlt. Die Monatskosten stehen auf einer Entfernungstafel wie an der
Autobahn. Überschriften und Zahlen verwenden Bahnschrift, die Schrift der Verkehrsschilder. Sie ist bei Windows dabei,
andere Geräte nehmen eine ähnliche.

Alle Farben stehen als Variablen oben in `public/css/style.css`. Texte haben mindestens 4,5:1 Kontrast, die
Diagrammfarben sind auch bei Farbfehlsichtigkeit unterscheidbar. Straße, Tacho, Zählwerk und Diagramm zeichnet
`public/js/grafik.js` ohne Bibliothek. Straße, Nadel und Ziffern bewegen sich einmal beim Öffnen und bleiben still, wenn
das Gerät „weniger Bewegung“ verlangt.

- Tests der Rechenlogik: <http://localhost:8000/tests/>
- Testmodus ohne Firebase: <http://localhost:8000/?lokal> – Daten nur im Browser, die Cloud-Daten bleiben unberührt

## Firebase einrichten

1. In der [Firebase-Konsole](https://console.firebase.google.com) ein Projekt anlegen.
2. **Authentication** → *Sign-in method* → **E-Mail-Adresse/Passwort** aktivieren.
3. **Firestore Database** → Datenbank erstellen (Standort z. B. `eur3`), im Produktionsmodus.
4. Unter **Firestore → Regeln** den Inhalt von [`firestore.rules`](firestore.rules) einfügen und veröffentlichen:
   jeder Benutzer sieht nur seine eigenen Daten.
5. **Projekteinstellungen** → *Meine Apps* → Web-App (`</>`) hinzufügen → die angezeigte `firebaseConfig`
   in [`public/js/firebase-config.js`](../public/js/firebase-config.js) eintragen.

Die Werte in `firebase-config.js` sind nicht geheim; geschützt werden die Daten durch die Regeln und die Anmeldung.

### Datenaufbau in Firestore

Die App beobachtet alle Sammlungen (`onSnapshot`) und hält sie im Speicher: Seitenwechsel lesen nichts neu, und
Änderungen von einem anderen Gerät erscheinen von selbst. Eine Kopie liegt auf dem Gerät, damit Einträge ohne Netz
nicht verloren gehen; beim Abmelden wird sie gelöscht.

Gleich nutzbar für eine spätere Android-App (Datum immer als Text `JJJJ-MM-TT`):

```
users/{uid}                    { einstellungen: { standardstreckeKm, fixkostenAutoEurMonat,
                                   verbrauchBordcomputerL100, spritpreisEurProLiter, ticketLaeuftSowieso } }
users/{uid}/tankbelege/{id}    { datum, betragEur, liter, kmStand, vollgetankt }
users/{uid}/fahrten/{id}       { datum, verkehrsmittel: "AUTO" | "ZUG", km, notiz, privat, erstellt,
                                 kmStand }   // kmStand: Tacho am Ende der Fahrt oder null
users/{uid}/ticketpreise/{id}  { gueltigAb, preisEur }
users/{uid}/orte/{id}          { name, adresse, lat, lon }
```

## Online stellen (Firebase Hosting)

Einmalig die [Firebase CLI](https://firebase.google.com/docs/cli) installieren, dann im Projektordner:

```powershell
firebase login
firebase deploy
```

[`firebase.json`](../firebase.json) veröffentlicht den Ordner `public` und die Firestore-Regeln;
`.firebaserc` wählt das Projekt `pendlerapp-webapp-55209`.

## So wird gerechnet

- **Verbrauch:** von Volltankung zu Volltankung, sobald es zwei gibt; vorher der Bordcomputer-Wert aus den
  Einstellungen, sonst eine Schätzung über alle Belege.
- **Spanne:** Gibt es einen Verbrauch aus den Tankbelegen *und* einen Bordcomputer-Wert (Unterschied ≥ 0,1 l/100 km),
  rechnet die App zweimal (`kostenspanne()` in `rechner.js`) und zeigt alle Autokosten als „von – bis“.
- **Auto pro km** = Verbrauch × Spritpreis des jeweiligen Monats.
- **Tatsächlich** = Auto-km × €/km + Ticketpreis. **Nur Zug** = Ticketpreis.
  **Nur Auto** = alle Pendelfahrten mit dem Auto (Zugfahrten mit der Standardstrecke), plus Ticket, wenn es
  sowieso läuft (Semesterticket).
- **Ticket lohnt sich** ab Ticketpreis ÷ Kosten einer Autofahrt Zugfahrten im Monat.

### km-Stand bei Autofahrten

Strecke = neuer Stand − Stand am Ende der vorigen Fahrt mit km-Stand. Gibt es keine solche Fahrt oder liegt ein
Tankbeleg an einem späteren Tag, zählt der Tankbeleg. Ein Tankbeleg vom selben Tag zählt nicht, weil meist
unterwegs getankt wird. Autofahrten dazwischen ohne km-Stand werden abgezogen, damit alle Fahrten zusammen genau
die Tacho-Differenz ergeben.

## Aufbau

| Datei                          | Inhalt                                                                   |
|--------------------------------|--------------------------------------------------------------------------|
| `public/index.html`            | alle Ansichten und Dialoge                                               |
| `public/css/style.css`         | Aussehen, auch fürs Handy                                                |
| `public/js/rechner.js`         | Rechenlogik (Kostenrechner, Monatsauswertung, km-Stand)                  |
| `public/js/speicher.js`        | Datenzugriff: Firestore (live) oder localStorage, Sicherung prüfen       |
| `public/js/grafik.js`          | Straße, Tacho, Zählwerk und Kostendiagramm                               |
| `public/js/dienste.js`         | OpenStreetMap (Ortssuche, Autostrecke) und Transitous (Bahnstrecke)      |
| `public/js/format.js`          | Zahlen, Beträge, Datum auf Deutsch                                       |
| `public/js/app.js`             | Oberfläche, Navigation, Anmeldung                                        |
| `public/js/firebase-config.js` | Zugangsdaten des Firebase-Projekts                                       |
| `public/manifest.webmanifest`  | Name und Symbol, wenn man die App auf dem Startbildschirm ablegt         |
| `public/tests/`                | Tests von Rechenlogik und Datenzugriff (im Browser öffnen)               |
| `entwicklung/server.py`        | lokaler Webserver ohne Zwischenspeicher (für `App starten.bat`)          |
| `entwicklung/firestore.rules`  | Sicherheitsregeln: jeder Benutzer nur seine Daten                        |
