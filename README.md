<img src="public/bilder/logo-192.png" alt="" width="80">

# TachoSpar

Mit TachoSpar trägst du ein, wann du mit dem Auto und wann mit dem Zug zur Arbeit oder Hochschule fährst.
Die App rechnet aus, was dich das Pendeln im Monat kostet und ob sich das Deutschland-Ticket für dich lohnt.

<img src="entwicklung/bilder/uebersicht.jpg" alt="Übersicht mit den Pendelkosten des Monats" width="68%"> <img src="entwicklung/bilder/fahrt-handy.jpg" alt="Neue Fahrt auf dem Handy eintragen" width="26%">

Die Bilder zeigen ausgedachte Beispieldaten.

## Starten

Du brauchst [Python](https://www.python.org). Mach dann einen Doppelklick auf `App starten.bat`, die App öffnet sich im
Browser. Beim ersten Mal legst du ein Konto an, damit du deine Fahrten auf jedem Gerät siehst.

Zum Beenden schließt du das Fenster „TachoSpar Server“.

## Benutzen

Trag zuerst in den Einstellungen den Ticketpreis und deine übliche Pendelstrecke ein. Das ist nur einmal nötig.

Nach einer Autofahrt tippst du den Kilometerstand vom Tacho ein, die Strecke rechnet die App selbst aus. Du kannst sie
auch als Route berechnen lassen, z. B. Zuhause → Tankstelle → Hochschule. Bei Zugfahrten reichen Start- und Zielbahnhof.
Ausflüge und Einkäufe markierst du als Privatfahrt, dann zählen sie nicht zum Pendeln.

Beim Tanken trägst du Betrag, Liter und Kilometerstand ein. Daraus ergibt sich, was dich ein Kilometer mit dem Auto
kostet. Zeigt dein Bordcomputer einen anderen Verbrauch an, als die App ausrechnet, siehst du beide Ergebnisse.

Die Übersicht zeigt deine Kosten im Monat und ab wie vielen Zugfahrten sich das Ticket lohnt. In der Auswertung
vergleichst du alle Monate: was du tatsächlich gezahlt hast und was es nur mit dem Auto oder nur mit dem Zug gekostet hätte.

## Deine Daten

Deine Fahrten sieht nur dein Konto. In den Einstellungen kannst du alles als Datei sichern und wieder einspielen.
Berechnest du eine Route, gehen die eingegebenen Orte an [OpenStreetMap](https://www.openstreetmap.org), bei Bahnstrecken
an [Transitous](https://transitous.org).

Wie die App aufgebaut ist, steht in [entwicklung/README.md](entwicklung/README.md).
