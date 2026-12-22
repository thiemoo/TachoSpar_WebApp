<p align="center"><img src="public/bilder/logo-192.png" alt="TachoSpar" width="96"></p>

<h1 align="center">TachoSpar</h1>

**Was kostet mich das Pendeln wirklich – mal mit dem Auto, mal mit dem Zug?**
Fahrten eintragen, die App rechnet aus, ob sich das Deutschland-Ticket für dich lohnt.

<p align="center">
  <img src="entwicklung/bilder/uebersicht.jpg" alt="Übersicht mit den Pendelkosten des Monats" width="68%">
  &nbsp;
  <img src="entwicklung/bilder/fahrt-handy.jpg" alt="Neue Fahrt auf dem Handy: Kilometerstand eintippen" width="26%">
</p>

<p align="center"><sub>Mit Beispieldaten</sub></p>

## Starten

**`App starten.bat`** doppelklicken – die App öffnet sich im Browser.
Beim ersten Mal **„Konto anlegen“**, dann sind deine Fahrten auf jedem Gerät dabei.

<sub>Voraussetzung: [Python](https://www.python.org). Zum Beenden das Fenster „TachoSpar Server“ schließen.</sub>

## So geht's

| | |
|---|---|
| **Fahrt** | Auto oder Zug wählen. Beim Auto nur den **Kilometerstand** vom Tacho eintippen – die Strecke rechnet die App aus. |
| **Tanken** | Betrag, Liter und Kilometerstand. Daraus ergibt sich, was dich ein Kilometer mit dem Auto kostet. |
| **Übersicht** | Deine Kosten im Monat, und der Tacho zeigt, ab wie vielen Zugfahrten sich das Ticket lohnt. |
| **Auswertung** | Alle Monate im Vergleich: tatsächlich, „nur Auto“ und „nur Zug“. Monat antippen zeigt die Beträge. |
| **Einstellungen** | Einmalig Ticketpreis und übliche Pendelstrecke eintragen. |

Ausflüge oder Einkaufen als **Privatfahrt** markieren – sie zählen nicht zum Pendeln.

## Gut zu wissen

- **Route statt Kilometerstand:** z. B. Zuhause → Tankstelle → Hochschule, bei Zugfahrten Start- und Zielbahnhof.
- **Verbrauch als Spanne:** Weichen dein errechneter Verbrauch und der vom Bordcomputer ab, zeigt die App beide Ergebnisse.
- **Sicherung:** Unter *Einstellungen → Deine Daten* alles als Datei herunterladen und wieder einspielen.
- **Datenschutz:** Deine Daten sieht nur dein Konto. Für Routen werden die Orte an
  [OpenStreetMap](https://www.openstreetmap.org) bzw. [Transitous](https://transitous.org) geschickt.

---

<sub>Für Entwickler: Aufbau, Firebase und Veröffentlichung stehen in [`entwicklung/`](entwicklung/README.md).</sub>
