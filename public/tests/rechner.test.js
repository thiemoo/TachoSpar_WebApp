// Die Tests aus core/src/test (KostenrechnerTest, PendelVergleichTest, KmStandPruefungTest, PolylineTest,
// OrtstrefferTest), übertragen auf JavaScript. Im Browser öffnen: http://localhost:8000/tests/

import {
    Kostenrechner, kostenspanne, Grundlage, STANDARD_EINSTELLUNGEN, einstellungen, tankbeleg, fahrt, ticketpreis,
    pruefeKmStand, kmStandVorFahrt, streckeAusKmStand, aktuellerKmStand, dekodierePolyline, polylineLaengeKm, luftlinieKm, nachEntfernung, koordinate,
} from '../js/rechner.js';
import { zahlLesen, ganzzahlLesen, euro, datumLesen, tag } from '../js/format.js';
import { leseStrecke, typischeAbfahrt } from '../js/dienste.js';
import { test, gleich, wahr, wirft, EPS } from './lauf.js';

const beleg = (datum, betragEur, liter, kmStand) => tankbeleg({ datum, betragEur, liter, kmStand, vollgetankt: true });
const teil = (datum, betragEur, liter, kmStand) => tankbeleg({ datum, betragEur, liter, kmStand, vollgetankt: false });
const auto = (datum, km) => fahrt({ datum, verkehrsmittel: 'AUTO', km });
const zug = (datum, km = 0, privat = false) => fahrt({ datum, verkehrsmittel: 'ZUG', km, privat });
const privat = f => ({ ...f, notiz: 'privat', privat: true });
const preis = (gueltigAb, preisEur) => ticketpreis({ gueltigAb, preisEur });
const E = (standardstreckeKm, fixkostenAutoEurMonat, verbrauchBordcomputerL100, spritpreisEurProLiter, ticketLaeuftSowieso = false) =>
    einstellungen({ standardstreckeKm, fixkostenAutoEurMonat, verbrauchBordcomputerL100, spritpreisEurProLiter, ticketLaeuftSowieso });
const mitStandardstrecke = km => E(km, 0, 0, 0);

// ---------- KostenrechnerTest ----------

test('Teilfüllung zwischen Volltankungen wird genau gerechnet', () => {
    const r = new Kostenrechner([beleg('2026-10-01', 80, 45, 10000), teil('2026-10-10', 36, 20, 10500),
        beleg('2026-10-20', 90, 50, 11000)], [], [], STANDARD_EINSTELLUNGEN);
    gleich(Grundlage.VOLLTANKUNGEN, r.grundlage);
    gleich(7.0, r.verbrauchLiterPro100Km(), EPS);
    gleich(0.07 * 206 / 115, r.autokostenProKm(), EPS);
});

test('Teilfüllung nach letzter Volltankung wartet auf die nächste', () => {
    const r = new Kostenrechner([beleg('2026-10-01', 80, 45, 10000), beleg('2026-10-20', 126, 70, 11000),
        teil('2026-10-25', 18, 10, 11500)], [], []);
    gleich(Grundlage.VOLLTANKUNGEN, r.grundlage);
    gleich(7.0, r.verbrauchLiterPro100Km(), EPS);
});

test('Ohne zwei Volltankungen wird geschätzt', () => {
    const r = new Kostenrechner([beleg('2026-10-01', 80, 45, 10000), teil('2026-10-10', 36, 20, 10500)], [], []);
    gleich(Grundlage.SCHAETZUNG, r.grundlage);
    gleich(4.0, r.verbrauchLiterPro100Km(), EPS);
    const nurTeil = new Kostenrechner([teil('2026-10-01', 30, 20, 10000), teil('2026-10-10', 36, 20, 10400)], [], []);
    gleich(Grundlage.SCHAETZUNG, nurTeil.grundlage);
    gleich(5.0, nurTeil.verbrauchLiterPro100Km(), EPS);
});

test('Ohne zwei Belege sind Autokosten unbekannt', () => {
    const r = new Kostenrechner([beleg('2026-10-01', 70, 40, 10000)], [], []);
    gleich(null, r.autokostenProKm());
    gleich(null, r.verbrauchLiterPro100Km());
    wahr(!r.auswerten('2026-10').autokostenBekannt);
});

test('Volltank-Methode ignoriert ersten Beleg', () => {
    const r = new Kostenrechner([beleg('2026-10-20', 60, 35, 10700), beleg('2026-10-01', 99, 99, 10000),
        beleg('2026-10-10', 40, 25, 10300)], [], []);
    gleich(60 / 700 * 100, r.verbrauchLiterPro100Km(), EPS);
    gleich(60 / 700 * 199 / 159, r.autokostenProKm(), EPS);
});

test('Ticketpreis nimmt den damals gültigen Preis', () => {
    const r = new Kostenrechner([], [], [preis('2026-01-01', 43), preis('2025-01-01', 38.47)]);
    gleich(0, r.ticketpreisFuer('2024-12'), EPS);
    gleich(38.47, r.ticketpreisFuer('2025-06'), EPS);
    gleich(43, r.ticketpreisFuer('2026-01'), EPS);
    gleich(43, r.ticketpreisFuer('2026-11'), EPS);
});

test('Preis ab Monatsmitte gilt schon für diesen Monat', () => {
    const r = new Kostenrechner([], [], [preis('2026-03-15', 43)]);
    gleich(0, r.ticketpreisFuer('2026-02'), EPS);
    gleich(43, r.ticketpreisFuer('2026-03'), EPS);
});

test('Monatsauswertung vergleicht mit nur Auto und nur Zug', () => {
    const r = new Kostenrechner(
        [beleg('2026-10-01', 50, 30, 10000), beleg('2026-10-30', 100, 50, 11000)],
        [auto('2026-11-02', 40), fahrt({ datum: '2026-11-03', verkehrsmittel: 'ZUG', notiz: 'Hochschule' }),
            auto('2026-11-04', 40), auto('2026-10-31', 999)],
        [preis('2026-01-01', 43)], mitStandardstrecke(50));
    const m = r.auswerten('2026-11');
    wahr(m.autokostenBekannt);
    gleich(0.10, m.autokostenProKm, EPS);
    gleich(80, m.autoKm, EPS);
    gleich(2, m.autoFahrten);
    gleich(1, m.zugFahrten);
    gleich(8, m.autokosten, EPS);
    gleich(43, m.ticketpreis, EPS);
    gleich(51, m.gesamtkosten(), EPS);
    gleich(13, m.nurAuto, EPS);
    gleich(43, m.nurZug, EPS);
    gleich(43, m.ticketProZugfahrt(), EPS);
    gleich(5, m.autokostenProPendelfahrt, EPS);
    gleich(9, m.zugfahrtenBisTicketSichLohnt());
    gleich(2 / 3, m.anteilAutoFahrten(), EPS);
});

test('Zugfahrten haben optionale km', () => {
    gleich(37, zug('2026-11-01', 37).km, EPS);
    gleich(0, zug('2026-11-01').km, EPS);
    wirft(() => zug('2026-11-01', -1));
});

test('Alle Monate laufen vom ersten Eintrag bis heute', () => {
    const r = new Kostenrechner([], [zug('2026-09-10', 30)], [preis('2026-08-01', 43)]);
    const monate = r.alleMonate('2026-11');
    gleich(['2026-08', '2026-09', '2026-10', '2026-11'], monate.map(m => m.monat));
    wahr(monate.every(m => m.ticketpreis === 43));
});

test('Jahreswechsel bei den Monaten', () => {
    gleich(['2025-11', '2025-12', '2026-01'], new Kostenrechner([], [zug('2025-11-10')], []).alleMonate('2026-01').map(m => m.monat));
});

test('Ohne Daten gibt es keine Monate', () => {
    gleich(0, new Kostenrechner([], [], []).alleMonate('2026-11').length);
});

test('Ungültige Eingaben werden abgelehnt', () => {
    wirft(() => beleg('2026-11-01', 0, 30, 100));
    wirft(() => auto('2026-11-01', 0));
    wirft(() => fahrt({ datum: '2026-11-01', verkehrsmittel: null, km: 10 }));
});

test('Notiz ist optional und wird getrimmt', () => {
    gleich('', fahrt({ datum: '2026-11-01', verkehrsmittel: 'AUTO', km: 10, notiz: null }).notiz);
    gleich('', fahrt({ datum: '2026-11-01', verkehrsmittel: 'AUTO', km: 10, notiz: '   ' }).notiz);
    gleich('Hochschule', fahrt({ datum: '2026-11-01', verkehrsmittel: 'ZUG', km: 10, notiz: '  Hochschule ' }).notiz);
});

const BORDCOMPUTER_6_5 = E(40, 0, 6.5, 1.80);

test('Ohne Belege rechnet Bordcomputer mit Start-Spritpreis', () => {
    const r = new Kostenrechner([], [auto('2026-11-02', 100)], [], BORDCOMPUTER_6_5);
    gleich(Grundlage.BORDCOMPUTER, r.grundlage);
    gleich(6.5, r.verbrauchLiterPro100Km(), EPS);
    gleich(0.065 * 1.80, r.autokostenProKm(), EPS);
    gleich(6.5 * 1.80, r.auswerten('2026-11').autokosten, EPS);
});

test('Sobald es einen Beleg gibt, zählt dessen Spritpreis', () => {
    const r = new Kostenrechner([beleg('2026-10-01', 80, 40, 10000), teil('2026-11-03', 39, 20, 10400)], [], [], BORDCOMPUTER_6_5);
    gleich(Grundlage.BORDCOMPUTER, r.grundlage);
    gleich(0.065 * 1.95, r.autokostenProKm(), EPS);
});

test('Zwei Volltankungen lösen den Bordcomputer ab', () => {
    const r = new Kostenrechner([beleg('2026-10-01', 80, 45, 10000), beleg('2026-10-20', 126, 70, 11000)], [], [], BORDCOMPUTER_6_5);
    gleich(Grundlage.VOLLTANKUNGEN, r.grundlage);
    gleich(7.0, r.verbrauchLiterPro100Km(), EPS);
});

test('Bordcomputer ohne Spritpreis kennt Verbrauch, aber keine Kosten', () => {
    const r = new Kostenrechner([], [], [], E(40, 0, 6.5, 0));
    gleich(6.5, r.verbrauchLiterPro100Km(), EPS);
    gleich(null, r.autokostenProKm());
});

test('Unplausible Startwerte werden abgelehnt', () => {
    wirft(() => E(40, 0, 65, 0));
    wirft(() => E(40, 0, 0, 179));
});

// ---------- Spanne: Verbrauch aus Tankbelegen bis Bordcomputer ----------

test('Spanne: zwei Rechnungen, wenn Belege und Bordcomputer verschiedene Verbräuche ergeben', () => {
    // Volltankungen: 27,56 l auf 787 km ≈ 3,5 l/100 km; Bordcomputer 5,4; Sprit 50,96 € / 27,56 l
    const belege = [beleg('2026-11-16', 44.81, 23.72, 150759), beleg('2026-12-08', 50.96, 27.56, 151546)];
    const sp = kostenspanne(belege, [auto('2026-12-09', 100)], [], E(62, 0, 5.4, 0));
    gleich(27.56 / 787 * 100, sp.belege.verbrauchLiterPro100Km(), EPS);
    gleich(5.4, sp.bordcomputer.verbrauchLiterPro100Km(), EPS);
    const preis = 50.96 / 27.56;
    gleich(27.56 / 787 * preis * 100, sp.belege.auswerten('2026-12').autokosten, 1e-6);
    gleich(5.4 * preis, sp.bordcomputer.auswerten('2026-12').autokosten, 1e-6);
});

test('Spanne: keine, wenn ein Wert fehlt oder beide fast gleich sind', () => {
    const belege = [beleg('2026-10-01', 80, 45, 10000), beleg('2026-10-20', 126, 70, 11000)];  // 7,0 l/100 km
    gleich(null, kostenspanne(belege, [], [], E(62, 0, 0, 0)));        // kein Bordcomputer-Wert
    gleich(null, kostenspanne([], [], [], E(62, 0, 5.4, 1.8)));        // keine Belege
    gleich(null, kostenspanne(belege, [], [], E(62, 0, 7.05, 0)));     // praktisch gleich
    wahr(kostenspanne(belege, [], [], E(62, 0, 6.0, 0)) !== null);
});

test('Spanne: auch mit geschätztem Verbrauch (ohne zwei Volltankungen)', () => {
    const sp = kostenspanne([teil('2026-10-01', 30, 20, 10000), teil('2026-10-10', 36, 20, 10400)], [], [], E(62, 0, 6.5, 0));
    gleich(5.0, sp.belege.verbrauchLiterPro100Km(), EPS);
    gleich(6.5, sp.bordcomputer.verbrauchLiterPro100Km(), EPS);
});

// ---------- PendelVergleichTest ----------

const NOV = '2026-11';
const KUENDBAR = E(60, 0, 5, 2.0, false);
const SEMESTERTICKET = E(60, 0, 5, 2.0, true);
const TICKET_43 = [preis('2026-01-01', 43)];
const november = (fahrten, e) => new Kostenrechner([], fahrten, TICKET_43, e).auswerten(NOV);

test('Kündbares Ticket: nur Auto ohne Ticket', () => {
    const m = november([auto('2026-11-02', 60), auto('2026-11-03', 60)], KUENDBAR);
    gleich(12, m.autokosten, EPS);
    gleich(55, m.gesamtkosten(), EPS);
    gleich(12, m.nurAuto, EPS);
    gleich(43, m.nurZug, EPS);
    gleich(8, m.zugfahrtenBisTicketSichLohnt());
});

test('Semesterticket kostet auch bei nur Auto', () => {
    const m = november([auto('2026-11-02', 60), auto('2026-11-03', 60)], SEMESTERTICKET);
    gleich(55, m.gesamtkosten(), EPS);
    gleich(55, m.nurAuto, EPS);
    gleich(43, m.nurZug, EPS);
    gleich(null, m.zugfahrtenBisTicketSichLohnt());
});

test('Break-even bei genau passendem Preis rundet nicht auf', () => {
    gleich(10, november([], E(43, 0, 5, 2.0, false)).zugfahrtenBisTicketSichLohnt());
});

test('Privatfahrten zählen nicht im Pendel-Vergleich', () => {
    const m = november([auto('2026-11-02', 60), zug('2026-11-03'), privat(zug('2026-11-07')), privat(auto('2026-11-08', 30))], KUENDBAR);
    gleich(1, m.autoFahrten);
    gleich(1, m.zugFahrten);
    gleich(1, m.privatZugFahrten);
    gleich(1, m.privatAutoFahrten);
    gleich(30, m.privatAutoKm, EPS);
    gleich(3, m.privatAutokosten, EPS);
    gleich(6, m.autokosten, EPS);
    gleich(43, m.ticketProZugfahrt(), EPS);
    gleich(12, m.nurAuto, EPS);
    gleich(6, m.durchZugGespart(), EPS);
});

test('Mit Privatfahrten zählt der Sprit überall mit', () => {
    const m = november([auto('2026-11-02', 60), zug('2026-11-03'), privat(zug('2026-11-07')), privat(auto('2026-11-08', 30))], KUENDBAR);
    gleich(49, m.gesamtkosten(false), EPS);
    gleich(12, m.nurAutoGesamt(false), EPS);
    gleich(43, m.nurZugGesamt(false), EPS);
    gleich(43, m.ticketProZugfahrt(false), EPS);
    gleich(90, m.autoKmGesamt(true), EPS);
    gleich(2, m.autoFahrtenGesamt(true));
    gleich(2, m.zugFahrtenGesamt(true));
    gleich(9, m.autokostenGesamt(true), EPS);
    gleich(52, m.gesamtkosten(true), EPS);
    gleich(15, m.nurAutoGesamt(true), EPS);
    gleich(46, m.nurZugGesamt(true), EPS);
    gleich(21.5, m.ticketProZugfahrt(true), EPS);
});

test('Bahn-km ergeben Ticketpreis pro km', () => {
    const m = november([zug('2026-11-02', 150), zug('2026-11-03', 150), zug('2026-11-08', 320, true)], KUENDBAR);
    gleich(300, m.zugKmGesamt(false), EPS);
    gleich(43 / 300, m.ticketProZugKm(false), EPS);
    gleich(620, m.zugKmGesamt(true), EPS);
    gleich(43 / 620, m.ticketProZugKm(true), EPS);
    wahr(m.zugKmVollstaendig(true));
    gleich(2 * 60 * 0.10, m.nurAutoGesamt(false), EPS);
    gleich(12 + 32, m.nurAutoGesamt(true), EPS);
    gleich(43, m.nurZugGesamt(true), EPS);
});

test('Fehlende Bahn-km werden als unvollständig erkannt', () => {
    const m = november([zug('2026-11-02', 150), zug('2026-11-03')], KUENDBAR);
    wahr(!m.zugKmVollstaendig(false));
    gleich(1, m.zugFahrtenMitKmGesamt(false));
    gleich(150, m.zugKmGesamt(false), EPS);
    wahr(Number.isNaN(november([zug('2026-11-03')], KUENDBAR).ticketProZugKm(false)));
});

test('Alte Monate behalten ihren Spritpreis', () => {
    const r = new Kostenrechner([beleg('2026-10-05', 50, 25, 10000), beleg('2026-11-05', 55, 25, 10500)],
        [auto('2026-10-10', 100), auto('2026-11-10', 100)], [], mitStandardstrecke(60));
    gleich(5, r.verbrauchLiterPro100Km(), EPS);
    gleich(10.0, r.auswerten('2026-10').autokosten, EPS);
    gleich(11.0, r.auswerten(NOV).autokosten, EPS);
    gleich(0.11, r.autokostenProKm(), EPS);
});

test('Spritpreis im Monat ist der Durchschnitt der Belege', () => {
    const r = new Kostenrechner([teil('2026-11-02', 20, 10, 10000), teil('2026-11-20', 66, 30, 10400)], [], []);
    gleich(86 / 40, r.literpreisFuer(NOV), EPS);
    gleich(2.2, r.literpreisFuer('2026-12'), EPS);
    gleich(2.0, r.literpreisFuer('2026-09'), EPS);
});

test('Start-Spritpreis gilt für Monate vor dem ersten Beleg', () => {
    const r = new Kostenrechner([teil('2026-11-02', 20, 10, 10000)], [], [], E(0, 0, 5, 1.80));
    gleich(1.80, r.literpreisFuer('2026-10'), EPS);
    gleich(2.00, r.literpreisFuer(NOV), EPS);
});

// ---------- KmStandPruefungTest ----------

const kmBeleg = (id, datum, kmStand) => tankbeleg({ id, datum, betragEur: 50, liter: 25, kmStand });
const VORHANDEN = [kmBeleg('1', '2026-11-04', 150095), kmBeleg('2', '2026-11-10', 150500)];

test('Passender km-Stand ist in Ordnung', () => {
    gleich(null, pruefeKmStand(kmBeleg(null, '2026-11-18', 150980), VORHANDEN));
    gleich(null, pruefeKmStand(kmBeleg(null, '2026-11-07', 150300), VORHANDEN));
});

test('Zahlendreher wird erkannt', () => {
    const w = pruefeKmStand(kmBeleg(null, '2026-11-18', 15050), VORHANDEN);
    wahr(w?.includes('kleiner als beim früheren Beleg vom 10.11.2026 (150.500 km)'), w);
});

test('Zu großer km-Stand vor einem späteren Beleg wird erkannt', () => {
    const w = pruefeKmStand(kmBeleg(null, '2026-11-07', 151000), VORHANDEN);
    wahr(w?.includes('größer als beim späteren Beleg vom 10.11.2026'), w);
});

test('Großer Sprung wird erkannt', () => {
    const w = pruefeKmStand(kmBeleg(null, '2026-11-18', 155000), VORHANDEN);
    wahr(w?.includes('4.500 km'), w);
});

test('Beim Bearbeiten zählt der alte Stand nicht', () => {
    gleich(null, pruefeKmStand(kmBeleg('2', '2026-11-10', 150520), VORHANDEN));
});

// ---------- PolylineTest / OrtstrefferTest ----------

const GOOGLE_BEISPIEL = '_p~iF~ps|U_ulLnnqC_mqNvxq`@';

test('Google-Beispiel wird richtig dekodiert', () => {
    const p = dekodierePolyline(GOOGLE_BEISPIEL, 5);
    gleich(3, p.length);
    gleich(38.5, p[0].lat, EPS); gleich(-120.2, p[0].lon, EPS);
    gleich(40.7, p[1].lat, EPS); gleich(-120.95, p[1].lon, EPS);
    gleich(43.252, p[2].lat, EPS); gleich(-126.453, p[2].lon, EPS);
});

test('Länge ist Summe der Abschnitte', () => {
    const p = dekodierePolyline(GOOGLE_BEISPIEL, 5);
    gleich(luftlinieKm(p[0], p[1]) + luftlinieKm(p[1], p[2]), polylineLaengeKm(GOOGLE_BEISPIEL, 5), EPS);
    gleich(0, polylineLaengeKm('', 7), EPS);
});

test('Höherer precision-Wert teilt stärker', () => {
    gleich(3.85, dekodierePolyline(GOOGLE_BEISPIEL, 6)[0].lat, EPS);
});

test('Abgeschnittene Linie wird abgelehnt', () => {
    wirft(() => dekodierePolyline('_p~iF~ps|', 5));
});

const MUENCHEN = koordinate(48.137, 11.575), AUGSBURG = koordinate(48.366, 10.898), BERLIN = koordinate(52.520, 13.405);

test('Luftlinie ist plausibel', () => {
    gleich(55, luftlinieKm(MUENCHEN, AUGSBURG), 3);
    gleich(504, luftlinieKm(MUENCHEN, BERLIN), 5);
    gleich(0, luftlinieKm(MUENCHEN, MUENCHEN), EPS);
});

test('Nächster Treffer kommt zuerst, ohne Bezugspunkt bleibt die Reihenfolge', () => {
    const b = { beschreibung: 'Rewe Berlin', koordinate: BERLIN }, a = { beschreibung: 'Rewe Augsburg', koordinate: AUGSBURG };
    gleich([a, b], nachEntfernung([b, a], MUENCHEN));
    gleich([b, a], nachEntfernung([b, a], null));
});

test('Ungültige Koordinaten werden abgelehnt', () => {
    wirft(() => koordinate(91, 0));
    wirft(() => koordinate(0, 181));
});


// ---------- km-Stand bei Autofahrten ----------

const autoMitStand = (id, datum, km, kmStand) => fahrt({ id, datum, verkehrsmittel: 'AUTO', km, kmStand });
const belegAm = (datum, kmStand) => tankbeleg({ datum, betragEur: 50, liter: 25, kmStand });

test('km-Stand: nur bei Autofahrten, ganze Zahl', () => {
    gleich(151608, autoMitStand('a', '2026-12-09', 62, 151608).kmStand);
    gleich(null, autoMitStand('a', '2026-12-09', 62, 0).kmStand);
    gleich(null, fahrt({ datum: '2026-12-09', verkehrsmittel: 'ZUG', kmStand: 151608 }).kmStand);
    wirft(() => autoMitStand('a', '2026-12-09', 62, 151608.5));
});

test('km-Stand: Start ist das Ende der vorigen Fahrt', () => {
    const s = kmStandVorFahrt([autoMitStand('a', '2026-12-07', 62, 151484)], [belegAm('2026-11-16', 150759)], '2026-12-09');
    gleich({ kmStand: 151484, datum: '2026-12-07', quelle: 'Fahrt', ohneKmStand: 0, kmOhneStand: 0 }, s);
});

test('km-Stand: Tankbeleg am selben Tag liegt mitten in der Fahrt und zählt nicht', () => {
    const s = kmStandVorFahrt([autoMitStand('a', '2026-12-07', 62, 151484)], [belegAm('2026-12-08', 151546)], '2026-12-08');
    gleich('Fahrt', s.quelle);
    gleich(151484, s.kmStand);
});

test('km-Stand: Tankbeleg an einem späteren Tag als die letzte Fahrt zählt', () => {
    const s = kmStandVorFahrt([autoMitStand('a', '2026-12-01', 62, 151000)], [belegAm('2026-12-08', 151546)], '2026-12-09');
    gleich('Tankbeleg', s.quelle);
    gleich(151546, s.kmStand);
});

test('km-Stand: ohne Fahrt mit Stand zählt der letzte Tankbeleg, sonst nichts', () => {
    gleich(150759, kmStandVorFahrt([], [belegAm('2026-11-16', 150759)], '2026-12-08').kmStand);
    gleich(null, kmStandVorFahrt([], [], '2026-12-08'));
    gleich(null, kmStandVorFahrt([], [belegAm('2026-12-10', 151700)], '2026-12-08'));  // erst danach
});

test('km-Stand: Autofahrten dazwischen ohne Stand werden gezählt', () => {
    const fahrten = [autoMitStand('a', '2026-12-01', 62, 151000), auto('2026-12-03', 62), auto('2026-12-04', 61),
        zug('2026-12-05'), autoMitStand('b', '2026-12-09', 62, 151300)];
    const s = kmStandVorFahrt(fahrten, [], '2026-12-09', 'b');  // Fahrt b wird gerade bearbeitet
    gleich(151000, s.kmStand);
    gleich(2, s.ohneKmStand);
});

test('km-Stand: Autofahrt am Tag des Tankbelegs ohne Stand wird gezählt', () => {
    const s = kmStandVorFahrt([auto('2026-12-08', 62.1)], [belegAm('2026-12-08', 151546)], '2026-12-14');
    gleich('Tankbeleg', s.quelle);
    gleich(1, s.ohneKmStand);
});

test('Strecke aus km-Stand: Fahrten dazwischen ohne Stand werden abgezogen', () => {
    // Tankbeleg 151.546, danach drei Fahrten mit 62 + 62 + 61 km, jetzt zeigt der Tacho 152.004
    const fahrten = [auto('2026-12-09', 62), auto('2026-12-10', 62), auto('2026-12-11', 61)];
    const r = streckeAusKmStand(152004, fahrten, [belegAm('2026-12-08', 151546)], '2026-12-13');
    gleich(458, r.seitStart);
    gleich(185, r.start.kmOhneStand);
    gleich(273, r.km);
    // ohne Fahrten dazwischen ist es einfach die Differenz
    gleich(62, streckeAusKmStand(151608, [], [belegAm('2026-12-08', 151546)], '2026-12-09').km);
    gleich(null, streckeAusKmStand(151608, [], [], '2026-12-09'));
});

test('km-Stand: zwei Fahrten am selben Tag, auch beim Bearbeiten der ersten', () => {
    const fahrten = [autoMitStand('v', '2026-12-10', 60, 1000), autoMitStand('x', '2026-12-11', 60, 1060), autoMitStand('y', '2026-12-11', 40, 1100)];
    gleich(60, streckeAusKmStand(1060, fahrten, [], '2026-12-11', 'x').km);
    gleich(40, streckeAusKmStand(1100, fahrten, [], '2026-12-11', 'y').km);
    gleich(25, streckeAusKmStand(1125, fahrten, [], '2026-12-11').km);
    wahr(streckeAusKmStand(112, fahrten, [], '2026-12-11').seitStart < 0);  // Tippfehler bleibt erkennbar
});

test('Aktueller km-Stand: neuester Eintrag aus Fahrten und Tankbelegen', () => {
    gleich(null, aktuellerKmStand([], []));
    const s = aktuellerKmStand([autoMitStand('a', '2026-12-07', 62, 151484)], [belegAm('2026-12-08', 151546)]);
    gleich({ kmStand: 151546, datum: '2026-12-08', quelle: 'Tankbeleg' }, s);
});

// ---------- Web-spezifisch: Eingaben, Dienste ----------

test('Kilometerstand mit Tausenderpunkt', () => {
    gleich(151546, ganzzahlLesen('151.546', 'x'));
    gleich(151546, ganzzahlLesen(' 151 546 ', 'x'));
    gleich(1151546, ganzzahlLesen('1.151.546', 'x'));
    wirft(() => ganzzahlLesen('151,5', 'x'));
    wirft(() => ganzzahlLesen('12.5', 'x'));
});

test('Wochentag und Datum für Listen', () => {
    gleich('Di, 08.12.', tag('2026-12-08'));
    gleich('So, 01.03.', tag('2026-03-01'));
});

test('Zahlen mit Komma oder Punkt', () => {
    gleich(1234.56, zahlLesen('1.234,56', 'x'), EPS);
    gleich(12.5, zahlLesen('12,5', 'x'), EPS);
    gleich(12.5, zahlLesen('12.5', 'x'), EPS);
    gleich(72.4, zahlLesen('72,40 €', 'x'), EPS);
    wirft(() => zahlLesen('', 'x'));
    wirft(() => zahlLesen('abc', 'x'));
    gleich('43,00 €', euro(43).replace(/\s/g, ' '));
});


test('Datum im europäischen Format', () => {
    gleich('2026-11-04', datumLesen('04.11.2026'));
    gleich('2026-11-04', datumLesen('4.11.26'));
    gleich('2024-02-29', datumLesen('29.02.2024'));
    wirft(() => datumLesen('31.02.2026'));
    wirft(() => datumLesen('2026-11-04'));
    wirft(() => datumLesen('11/04/2026'));
    wirft(() => datumLesen(''));
});

test('Transitous-Antwort: Fußwege zählen nicht', () => {
    const s = leseStrecke({ itineraries: [{ legs: [
        { mode: 'WALK', legGeometry: { points: GOOGLE_BEISPIEL, precision: 5 } },
        { mode: 'REGIONAL_RAIL', displayName: 'RE25', from: { name: 'A' }, to: { name: 'B' },
            legGeometry: { points: GOOGLE_BEISPIEL, precision: 5 } },
    ] }] });
    gleich(1, s.abschnitte.length);
    gleich('RE25', s.abschnitte[0].linie);
    gleich(polylineLaengeKm(GOOGLE_BEISPIEL, 5), s.km, EPS);
    wirft(() => leseStrecke({ itineraries: [] }));
});

test('Typische Abfahrt: nächster Werktag 7:30 deutscher Zeit', () => {
    gleich('2026-12-14T07:30:00+01:00', typischeAbfahrt(new Date(2026, 11, 11)));  // Freitag -> Montag, Winterzeit
    gleich('2026-07-02T07:30:00+02:00', typischeAbfahrt(new Date(2026, 6, 1)));    // Mittwoch -> Donnerstag, Sommerzeit
});
