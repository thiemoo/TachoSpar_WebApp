// Oberfläche von TachoSpar: Navigation, die fünf Ansichten, Routen- und Bahnrechner, Anmeldung.
// Entspricht den Ansicht-Klassen der Desktop-App (PendlerFenster, UebersichtAnsicht, …).

import { firebaseConfig } from './firebase-config.js';
import { FirestoreSpeicher, LokalerSpeicher } from './speicher.js';
import {
    Kostenrechner, kostenspanne, Grundlage, aktuellerMonat, heute, pruefeKmStand, streckeAusKmStand, aktuellerKmStand,
    tankbeleg, fahrt, ticketpreis, einstellungen as neueEinstellungen,
} from './rechner.js';
import * as fmt from './format.js';
import * as dienste from './dienste.js';

const FIREBASE_VERSION = '13.5.0';

const $ = (sel, wurzel = document) => wurzel.querySelector(sel);
const $$ = (sel, wurzel = document) => [...wurzel.querySelectorAll(sel)];

/** Aktiver Speicher (Firestore oder localStorage). */
let repo;

// =====================================================================
// Rückfragen und Meldungen (statt alert/confirm, damit es zur App passt)
// =====================================================================

function frage({ titel = '', text, ja = 'Ja', nein = 'Nein', eingabe = null }) {
    const dlg = $('#frage-dialog');
    $('#frage-titel').textContent = titel;
    $('#frage-text').textContent = text;
    $('#frage-ja').textContent = ja;
    $('#frage-nein').textContent = nein ?? '';
    $('#frage-nein').hidden = nein === null;
    const feld = $('#frage-eingabe');
    feld.hidden = eingabe === null;
    feld.value = eingabe ?? '';
    dlg.returnValue = '';
    dlg.showModal();
    if (eingabe !== null) feld.select();
    return new Promise(fertig => dlg.addEventListener('close', () => {
        const ok = dlg.returnValue === 'ja';
        fertig(eingabe === null ? ok : (ok ? feld.value.trim() : null));
    }, { once: true }));
}

const bestaetigen = text => frage({ text });
const meldung = (text, titel = 'Eingabe prüfen') => frage({ titel, text, ja: 'OK', nein: null });

/** Führt eine Aktion aus und zeigt Fehler als Meldung. */
async function sicher(aktion) {
    try {
        await aktion();
    } catch (e) {
        console.error(e);
        const firebase = firestoreFehler(e);
        await (firebase ? meldung(firebase, 'Speichern nicht möglich') : meldung(e.message ?? String(e)));
    }
}

/** Fehler von Firestore in verständliche Sätze übersetzen; null bei anderen Fehlern. */
function firestoreFehler(e) {
    return {
        'permission-denied': 'Firestore verweigert den Zugriff. Wahrscheinlich sind die Sicherheitsregeln noch nicht '
            + 'eingerichtet: in der Firebase-Konsole unter Firestore Database → Regeln den Inhalt von firestore.rules '
            + 'einfügen und veröffentlichen.',
        'unavailable': 'Firestore ist gerade nicht erreichbar – besteht eine Internetverbindung?',
        'unauthenticated': 'Die Anmeldung ist abgelaufen – bitte neu anmelden.',
        'not-found': 'In diesem Firebase-Projekt gibt es noch keine Firestore-Datenbank.',
    }[e?.code] ?? null;
}

// =====================================================================
// Kleine Helfer für Tabellen und Formulare
// =====================================================================

function tabelleFuellen(tabelle, eintraege, zellen, beiKlick, leerText = 'Noch keine Einträge') {
    const tbody = $('tbody', tabelle);
    tbody.replaceChildren();
    if (eintraege.length === 0) {
        const spalten = $$('thead th', tabelle).length;
        tbody.innerHTML = `<tr class="leer-zeile"><td class="leer" colspan="${spalten}">${fmt.html(leerText)}</td></tr>`;
        return;
    }
    for (const e of eintraege) {
        const tr = document.createElement('tr');
        for (const z of zellen(e)) {
            const td = document.createElement('td');
            if (z instanceof Node) td.append(z); else td.textContent = z;
            tr.append(td);
        }
        if (beiKlick) {
            tr.addEventListener('click', () => {
                $$('tr.gewaehlt', tbody).forEach(t => t.classList.remove('gewaehlt'));
                tr.classList.add('gewaehlt');
                beiKlick(e);
            });
        }
        tbody.append(tr);
    }
}

function auswahlAufheben(tabelle) {
    $$('tr.gewaehlt', tabelle).forEach(t => t.classList.remove('gewaehlt'));
}

// ---------- Datumsfelder im europäischen Format ----------
//
// <input type="date"> zeigt das Datum je nach Browsersprache (z. B. MM/DD/YYYY bei englischem Browser).
// Deshalb sind die Felder Textfelder mit „TT.MM.JJJJ“; der Kalender-Knopf öffnet trotzdem den Kalender des Browsers.

function datumsfeldEinrichten(feld) {
    feld.placeholder = 'TT.MM.JJJJ';
    feld.inputMode = 'numeric';
    feld.autocomplete = 'off';
    feld.maxLength = 10;
    const huelle = document.createElement('span');
    huelle.className = 'datum-feld';
    const kalender = document.createElement('input');
    kalender.type = 'date';
    kalender.tabIndex = -1;
    kalender.setAttribute('aria-hidden', 'true');
    const knopf = document.createElement('button');
    knopf.type = 'button';
    knopf.className = 'kalender-knopf';
    knopf.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" '
        + 'stroke-width="2" stroke-linecap="round"><rect x="3" y="5" width="18" height="16" rx="2"/>'
        + '<path d="M3 10h18M8 3v4M16 3v4"/></svg>';
    knopf.title = 'Kalender öffnen';
    feld.replaceWith(huelle);
    huelle.append(feld, kalender, knopf);

    knopf.addEventListener('click', () => {
        try {
            kalender.value = fmt.datumLesen(feld.value);
        } catch {
            kalender.value = heute();
        }
        try {
            kalender.showPicker();
        } catch {
            kalender.focus(); // ältere Browser ohne showPicker
        }
    });
    kalender.addEventListener('change', () => {
        if (kalender.value) feld.value = fmt.datum(kalender.value);
        feld.dispatchEvent(new Event('input', { bubbles: true }));
    });
    // Beim Verlassen „4.11.26“ zu „04.11.2026“ vervollständigen
    feld.addEventListener('blur', () => {
        try {
            feld.value = fmt.datum(fmt.datumLesen(feld.value));
        } catch {
            // ungültig lassen – die Meldung kommt beim Speichern
        }
    });
}

$$('input[data-datum]').forEach(datumsfeldEinrichten);

/** Setzt ein Datumsfeld auf „JJJJ-MM-TT“ (Anzeige als TT.MM.JJJJ). */
function datumSetzen(feld, iso) {
    feld.value = iso ? fmt.datum(iso) : '';
}

/** Gemeinsames Verhalten der Formulare mit „Speichern / Neu / Löschen“. */
class Bearbeitung {
    constructor(form, speichernText) {
        this.form = form;
        this.speichernText = speichernText;
        this.id = null;
    }

    bearbeiten(id) {
        this.id = id;
        this.form.elements.speichern.textContent = 'Änderung speichern';
        this.form.elements.loeschen.disabled = false;
    }

    leeren() {
        this.id = null;
        this.form.elements.speichern.textContent = this.speichernText;
        this.form.elements.loeschen.disabled = true;
    }
}

// =====================================================================
// Navigation
// =====================================================================

const ansichten = {};
let aktuelleAnsicht = null;

async function zeige(name) {
    aktuelleAnsicht = name;
    $$('.nav-knopf').forEach(k => k.classList.toggle('aktiv', k.dataset.ansicht === name));
    $$('main > .seite').forEach(s => (s.hidden = s.id !== name));
    if (location.hash !== '#' + name) history.pushState(null, '', '#' + name);
    window.scrollTo(0, 0);
    await sicher(() => ansichten[name].aktualisieren());
}

// Zurück/Vor im Browser und geänderte Adresse (#fahrt …) wechseln die Ansicht
window.addEventListener('hashchange', () => {
    const name = location.hash.slice(1);
    if (repo && ansichten[name] && name !== aktuelleAnsicht) zeige(name);
});

// =====================================================================
// Übersicht
// =====================================================================

const LETZTE_EINTRAEGE = 8;

/** Symbole für die Liste „Zuletzt“, dieselben wie in Navigation und Fahrt-Kacheln. */
const svg = inner => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" `
    + `stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
const SYMBOLE = {
    auto: svg('<path d="M3 16v-3.2l2.1-5A2 2 0 0 1 7 6.5h10a2 2 0 0 1 1.9 1.3l2.1 5V16a1 1 0 0 1-1 1h-1.2M6.2 17H4a1 1 0 0 1-1-1'
        + 'M9.8 17h4.4M3.5 12.5h17"/><circle cx="8" cy="17" r="1.8"/><circle cx="16" cy="17" r="1.8"/>'),
    zug: svg('<rect x="5" y="3" width="14" height="14" rx="3"/><path d="M5 10.5h14M8.5 21l2-4M15.5 21l-2-4"/>'),
    tank: svg('<path d="M4 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16M3 21h12M7 7h4M14 10h2a2 2 0 0 1 2 2v4a1.5 1.5 0 0 0 3 0V8l-3-3"/>'),
};

/**
 * Wert als Spanne „von – bis“: `wert` wird für beide Rechnungen ausgewertet (Verbrauch aus Tankbelegen und
 * laut Bordcomputer). Ohne zweite Rechnung oder bei gleichem Ergebnis nur ein Wert.
 */
function spanne(wert, format, a, b) {
    if (!b) return format(wert(a));
    const x = wert(a), y = wert(b);
    const [klein, gross] = x <= y ? [x, y] : [y, x];
    return format(klein) === format(gross) ? format(klein) : `${format(klein)} – ${format(gross)}`;
}

/** Die zwei Monatsauswertungen für die Spanne, oder nur die normale, wenn es keine Spanne gibt. */
function auswertungen(rechner, sp, monat) {
    return sp ? [sp.belege.auswerten(monat), sp.bordcomputer.auswerten(monat)] : [rechner.auswerten(monat), null];
}

ansichten.uebersicht = {
    async aktualisieren() {
        const [belege, fahrten, preise, einst] = await Promise.all([
            repo.alleTankbelege(), repo.alleFahrten(), repo.alleTicketpreise(), repo.ladeEinstellungen()]);
        const rechner = new Kostenrechner(belege, fahrten, preise, einst);
        const monat = aktuellerMonat();
        const m = rechner.auswerten(monat);
        const [a, b] = auswertungen(rechner, kostenspanne(belege, fahrten, preise, einst), monat);

        $('#uebersicht-titel').textContent = fmt.monat(monat);
        let hinweis = '';
        if (!m.autokostenBekannt && m.gesamtFahrten() > 0) {
            hinweis = autokostenUnbekanntHinweis(rechner);
        } else if (einst.standardstreckeKm === 0 && m.zugFahrten > 0) {
            hinweis = 'Bitte in den Einstellungen die Standardstrecke eintragen – sonst zählen Zugfahrten bei „nur Auto“ mit 0 km.';
        }
        $('#uebersicht-hinweis').textContent = hinweis;

        $('#ue-kosten').textContent = spanne(x => x.gesamtkosten(), fmt.euro, a, b);
        const privatKosten = m.privatAutoFahrten > 0 && m.autokostenBekannt
            ? ' · privat zusätzlich ' + spanne(x => x.privatAutokosten, fmt.euro, a, b) : '';
        $('#ue-kosten-detail').textContent = `Auto ${spanne(x => x.autokosten, fmt.euro, a, b)} · Ticket ${fmt.euro(m.ticketpreis)}`
            + privatKosten + (b && m.autoFahrten > 0 ? ' · Spanne: Verbrauch aus Tankbelegen bis Bordcomputer' : '');

        // Kilometerstand: nur der zuletzt eingetippte Stand – eine Hochrechnung aus Strecken wäre ungenau
        const stand = aktuellerKmStand(fahrten, belege);
        if (!stand) {
            $('#ue-kmstand').textContent = '–';
            $('#ue-kmstand-detail').textContent = 'Bei einer Autofahrt oder einem Tankbeleg eintragen';
        } else {
            $('#ue-kmstand').textContent = fmt.zahl(stand.kmStand, 0) + ' km';
            const danach = fahrten.filter(f => f.verkehrsmittel === 'AUTO' && !(f.kmStand > 0) && f.datum > stand.datum).length;
            $('#ue-kmstand-detail').textContent = `Stand vom ${fmt.datum(stand.datum)} (${stand.quelle})` + (danach > 0
                ? `. Seitdem ${danach} ${danach === 1 ? 'Autofahrt' : 'Autofahrten'} ohne km-Stand – `
                  + 'bei der nächsten Fahrt den Tacho eintragen.'
                : '');
        }

        const privatFahrten = m.privatFahrten() > 0 ? ` · dazu ${m.privatFahrten()}× privat` : '';
        if (m.gesamtFahrten() === 0) {
            $('#ue-anteil').textContent = '–';
            $('#ue-anteil-balken').style.width = '0%';
            $('#ue-anteil-detail').textContent = 'Noch keine Pendelfahrten in diesem Monat' + privatFahrten;
        } else {
            $('#ue-anteil').textContent = `${fmt.prozent(m.anteilAutoFahrten())} / ${fmt.prozent(1 - m.anteilAutoFahrten())}`;
            $('#ue-anteil-balken').style.width = (m.anteilAutoFahrten() * 100) + '%';
            $('#ue-anteil-detail').textContent = `${m.autoFahrten}× Auto (${fmt.km(m.autoKm)}) · ${m.zugFahrten}× Zug${privatFahrten}`;
        }

        vergleichAnzeigen(a, b);

        const eintraege = [
            ...belege.map(b => ({
                datum: b.datum, sort: b.kmStand, art: 'tank', titel: 'Getankt',
                text: `${fmt.zahl(b.liter, 2)} l · km-Stand ${fmt.zahl(b.kmStand, 0)}`, wert: fmt.euro(b.betragEur),
            })),
            ...fahrten.map(f => ({
                datum: f.datum, sort: f.erstellt ?? 0, art: f.verkehrsmittel === 'AUTO' ? 'auto' : 'zug',
                titel: f.notiz || (f.verkehrsmittel === 'AUTO' ? 'Autofahrt' : 'Zugfahrt'),
                text: (f.verkehrsmittel === 'AUTO' ? 'Auto' : 'Zug') + (f.privat ? ' · privat' : '')
                    + (f.kmStand > 0 ? ' · km-Stand ' + fmt.zahl(f.kmStand, 0) : ''),
                wert: f.km > 0 ? fmt.km(f.km) : '',
            })),
        ].sort((a, b) => b.datum.localeCompare(a.datum) || b.sort - a.sort).slice(0, LETZTE_EINTRAEGE);

        const liste = $('#ue-letzte');
        liste.innerHTML = eintraege.length === 0
            ? '<li class="hinweis">Noch keine Einträge – leg mit „+ Fahrt“ los.</li>'
            : eintraege.map(e => `<li><span class="chip ${e.art}">${SYMBOLE[e.art]}</span>`
                + `<span class="text"><strong>${fmt.html(e.titel)}</strong><small>${fmt.datum(e.datum)} · ${fmt.html(e.text)}</small></span>`
                + `<span class="wert">${fmt.html(e.wert)}</span></li>`).join('');
    },
};

/**
 * Ticket läuft sowieso: Zug ist immer am günstigsten, also zeigen wir, was das Auto extra gekostet hat.
 * Kündbares Ticket: ob es sich lohnt, gemessen an den Zugfahrten, die sonst Autofahrten gewesen wären.
 */
function vergleichAnzeigen(m, m2) {
    const setze = (titel, wert, detail) => {
        $('#ue-vergleich-titel').textContent = titel;
        $('#ue-vergleich').textContent = wert;
        $('#ue-vergleich-detail').textContent = detail;
    };
    const euro = wert => spanne(wert, fmt.euro, m, m2);
    if (m.ticketLaeuftSowieso) {
        const titel = 'Mehrkosten durch das Auto';
        if (m.autoFahrten === 0) setze(titel, fmt.euro(0), 'Alle Pendelfahrten mit dem Ticket ✓');
        else if (!m.autokostenBekannt) setze(titel, '–', 'Autokosten noch unbekannt');
        else setze(titel, euro(x => x.autokosten), `${m.autoFahrten}× Auto – mit dem Zug wären sie im Ticket enthalten`);
        return;
    }
    const titel = 'Lohnt sich das Ticket?';
    // Mit Spanne: höherer Verbrauch → teurere Autofahrt → Ticket lohnt sich schon früher
    const grenzen = [m, m2].filter(Boolean).map(x => x.zugfahrtenBisTicketSichLohnt());
    const ab = grenzen.includes(null) ? null : Math.min(...grenzen);
    const sicherAb = grenzen.includes(null) ? null : Math.max(...grenzen);
    const abText = ab === sicherAb ? String(ab) : `${ab}–${sicherAb}`;
    const zug = m.zugFahrten;
    const fahrten = n => `${n} ${n === 1 ? 'Zugfahrt' : 'Zugfahrten'}`;
    const autofahrt = `eine Autofahrt ≈ ${euro(x => x.autokostenProPendelfahrt)}`;
    if (m.ticketpreis === 0) {
        setze(titel, 'Kein Ticket', 'Für diesen Monat ist kein Ticketpreis eingetragen');
    } else if (ab === null) {
        setze(titel, '–', 'Dafür braucht es Standardstrecke und Autokosten pro km');
    } else if (zug >= sicherAb) {
        setze(titel, 'Ja ✓', `${zug}× Zug spart ${euro(x => x.durchZugGespart())} Sprit – mehr als das Ticket (${fmt.euro(m.ticketpreis)})`);
    } else if (zug >= ab) {
        setze(titel, 'Wahrscheinlich ✓', `${zug}× Zug – beim höheren Verbrauch lohnt es sich schon, `
            + `beim niedrigeren erst ab ${fahrten(sicherAb)} (${autofahrt})`);
    } else {
        const fehlen = ab - zug, fehlenSicher = sicherAb - zug;
        setze(titel, `Noch ${fehlen === fehlenSicher ? fehlen : `${fehlen}–${fehlenSicher}`} ${fehlenSicher === 1 ? 'Zugfahrt' : 'Zugfahrten'}`,
            `Lohnt sich ab ${abText} Pendelfahrten mit dem Zug im Monat (${autofahrt})`);
    }
}

/** Was fehlt, damit Autokosten pro km berechnet werden können. */
function autokostenUnbekanntHinweis(rechner) {
    if (rechner.grundlage === Grundlage.BORDCOMPUTER) {
        return 'Für die Autokosten fehlt noch ein Spritpreis – einen Tankbeleg erfassen oder in den Einstellungen einen Spritpreis eintragen.';
    }
    return 'Autokosten pro km sind noch unbekannt – in den Einstellungen den Verbrauch laut Bordcomputer eintragen oder zwei Tankbelege erfassen.';
}

// =====================================================================
// Tankbeleg
// =====================================================================

{
    const form = $('#beleg-form');
    const tabelle = $('#beleg-tabelle');
    const bearbeitung = new Bearbeitung(form, 'Beleg speichern');
    let belege = [];

    /** Literpreis live anzeigen, sobald Betrag und Liter eingetippt sind – zum Abgleich mit der Zapfsäule. */
    const literpreisAnzeigen = () => {
        const info = $('#literpreis-info');
        try {
            const betrag = fmt.zahlLesen(form.elements.betrag.value, 'Betrag');
            const liter = fmt.zahlLesen(form.elements.liter.value, 'Liter');
            info.textContent = betrag > 0 && liter > 0 ? `= ${fmt.zahl(betrag / liter, 3)} € pro Liter` : '';
        } catch {
            info.textContent = '';
        }
    };
    form.elements.betrag.addEventListener('input', literpreisAnzeigen);
    form.elements.liter.addEventListener('input', literpreisAnzeigen);

    const leeren = () => {
        bearbeitung.leeren();
        const voll = form.elements.vollgetankt.checked;
        form.reset();
        form.elements.vollgetankt.checked = voll; // nächster Beleg: zuletzt gewählte Füllung
        datumSetzen(form.elements.datum, heute());
        literpreisAnzeigen();
        auswahlAufheben(tabelle);
    };

    const bearbeiten = b => {
        bearbeitung.bearbeiten(b.id);
        datumSetzen(form.elements.datum, b.datum);
        form.elements.betrag.value = fmt.eingabe(b.betragEur, 2);
        form.elements.liter.value = fmt.eingabe(b.liter, 2);
        form.elements.kmStand.value = String(b.kmStand);
        form.elements.vollgetankt.checked = b.vollgetankt;
        literpreisAnzeigen();
    };

    form.addEventListener('submit', e => {
        e.preventDefault();
        sicher(async () => {
            const b = tankbeleg({
                id: bearbeitung.id,
                datum: fmt.datumLesen(form.elements.datum.value),
                betragEur: fmt.zahlLesen(form.elements.betrag.value, 'Betrag'),
                liter: fmt.zahlLesen(form.elements.liter.value, 'Liter'),
                kmStand: fmt.ganzzahlLesen(form.elements.kmStand.value, 'km-Stand'),
                vollgetankt: form.elements.vollgetankt.checked,
            });
            // Tippfehler beim km-Stand verderben die ganze Verbrauchsrechnung – lieber einmal nachfragen
            const warnung = pruefeKmStand(b, belege);
            if (warnung && !await bestaetigen(warnung + '\n\nTippfehler? Mit „Nein“ kannst du ihn korrigieren.\nTrotzdem so speichern?')) {
                form.elements.kmStand.focus();
                return;
            }
            await repo.speichereTankbeleg(b);
            leeren();
            await ansichten.tankbeleg.aktualisieren();
        });
    });

    form.elements.neu.addEventListener('click', leeren);
    form.elements.loeschen.addEventListener('click', () => sicher(async () => {
        if (bearbeitung.id === null || !await bestaetigen('Diesen Tankbeleg löschen?')) return;
        await repo.loescheTankbeleg(bearbeitung.id);
        leeren();
        await ansichten.tankbeleg.aktualisieren();
    }));

    ansichten.tankbeleg = {
        async aktualisieren() {
            belege = await repo.alleTankbelege();
            if (bearbeitung.id === null && !form.elements.datum.value) datumSetzen(form.elements.datum, heute());
            tabelleFuellen(tabelle, belege, b => [
                fmt.datum(b.datum), fmt.euro(b.betragEur), fmt.zahl(b.liter, 2), fmt.zahl(b.betragEur / b.liter, 3),
                fmt.zahl(b.kmStand, 0), b.vollgetankt ? 'voll' : 'teil',
            ], bearbeiten);
        },
    };
}

// =====================================================================
// Fahrt
// =====================================================================

/** Wird vom Routen- und Bahnrechner aufgerufen, um km und Notiz zu übernehmen. */
let fahrtUebernehmen;

{
    const form = $('#fahrt-form');
    const tabelle = $('#fahrt-tabelle');
    const bearbeitung = new Bearbeitung(form, 'Fahrt speichern');
    let fahrten = [];
    let belege = [];
    let einst = null;
    const info = $('#kmstand-info');

    const verkehrsmittel = () => form.elements.verkehrsmittel.value;

    /**
     * km-Stand am Ende der Fahrt → Strecke = neuer Stand − Stand am Ende der vorigen Fahrt (bzw. letzter Tankbeleg).
     * Mit `fuellen = false` (beim Öffnen einer gespeicherten Fahrt) nur anzeigen, die gespeicherte Strecke bleibt.
     */
    const kmStandAuswerten = (fuellen = true) => {
        info.textContent = '';
        info.classList.remove('warnung');
        const text = form.elements.kmStand.value.trim();
        if (verkehrsmittel() !== 'AUTO' || !text) return;
        let neu;
        try {
            neu = fmt.ganzzahlLesen(text, 'km-Stand');
        } catch (e) {
            info.textContent = e.message;
            info.classList.add('warnung');
            return;
        }
        let datum;
        try {
            datum = fmt.datumLesen(form.elements.datum.value);
        } catch {
            datum = heute();
        }
        const r = streckeAusKmStand(neu, fahrten, belege, datum, bearbeitung.id);
        if (!r) {
            info.textContent = 'Noch kein früherer km-Stand – Strecke bitte diesmal selbst eintragen, ab der nächsten Fahrt rechnet die App.';
            return;
        }
        const { start, seitStart, km } = r;
        const seit = `${start.quelle === 'Fahrt' ? 'der Fahrt' : 'dem Tankbeleg'} vom ${fmt.datum(start.datum)} (${fmt.zahl(start.kmStand, 0)})`;
        const fahrtenText = n => `${n} ${n === 1 ? 'Fahrt' : 'Fahrten'}`;
        if (seitStart <= 0) {
            info.textContent = `Kleiner als der Stand bei ${seit} – Tippfehler?`;
            info.classList.add('warnung');
            return;
        }
        if (km <= 0) {
            info.textContent = `Seit ${seit} sind es laut Tacho ${fmt.km(seitStart)}, deine ${fahrtenText(start.ohneKmStand)} `
                + `dazwischen haben aber schon ${fmt.km(start.kmOhneStand)} – bitte km-Stand prüfen.`;
            info.classList.add('warnung');
            return;
        }
        if (fuellen) form.elements.km.value = fmt.eingabe(km, Number.isInteger(km) ? 0 : 1);
        info.textContent = start.ohneKmStand === 0
            ? `= ${fmt.km(km)} seit ${seit}`
            : `= ${fmt.km(km)}: laut Tacho ${fmt.km(seitStart)} seit ${seit}, `
              + `davon ${fmt.km(start.kmOhneStand)} schon in ${fahrtenText(start.ohneKmStand)} ohne km-Stand eingetragen`;
    };

    form.elements.kmStand.addEventListener('input', () => kmStandAuswerten());
    form.elements.datum.addEventListener('input', () => kmStandAuswerten());

    /** Auto: km Pflicht (Standardstrecke vorausgefüllt). Zug: Bahn-km optional, nur für die Auswertung. */
    const verkehrsmittelAnzeigen = () => {
        const istAuto = verkehrsmittel() === 'AUTO';
        $('#fahrt-kmstand-zeile').hidden = !istAuto;
        $('#fahrt-km-label').textContent = istAuto ? 'Strecke (km)' : 'Bahn-km (optional)';
        form.elements.km.placeholder = istAuto ? 'Strecke in km' : 'leer lassen = unbekannt';
        $('#route-oeffnen').hidden = !istAuto;
        $('#bahn-oeffnen').hidden = istAuto;
    };

    /** Auto: Standardstrecke. Zug: Bahn-km der letzten Pendel-Zugfahrt mit km (meist dieselbe Strecke), sonst leer. */
    const kmVorbelegen = () => {
        if (verkehrsmittel() === 'ZUG') {
            const letzte = fahrten.find(f => f.verkehrsmittel === 'ZUG' && !f.privat && f.km > 0)?.km ?? 0;
            form.elements.km.value = letzte > 0 ? fmt.eingabe(letzte, 1) : '';
            return;
        }
        const standard = einst?.standardstreckeKm ?? 0;
        form.elements.km.value = standard > 0 ? fmt.eingabe(standard, Number.isInteger(standard) ? 0 : 1) : '';
    };

    const leeren = () => {
        bearbeitung.leeren();
        datumSetzen(form.elements.datum, heute());
        kmVorbelegen();
        form.elements.kmStand.value = '';
        kmStandAuswerten();
        form.elements.notiz.value = '';
        form.elements.privat.checked = false; // die meisten Fahrten sind Pendelfahrten
        auswahlAufheben(tabelle);
    };

    const bearbeiten = f => {
        bearbeitung.bearbeiten(f.id);
        bearbeitung.erstellt = f.erstellt;
        datumSetzen(form.elements.datum, f.datum);
        form.elements.verkehrsmittel.value = f.verkehrsmittel;
        verkehrsmittelAnzeigen();
        form.elements.km.value = f.km > 0 ? fmt.eingabe(f.km, 1) : '';
        form.elements.kmStand.value = f.kmStand > 0 ? String(f.kmStand) : '';
        kmStandAuswerten(false);
        form.elements.notiz.value = f.notiz;
        form.elements.privat.checked = f.privat;
    };

    $$('input[name=verkehrsmittel]', form).forEach(r => r.addEventListener('change', () => {
        verkehrsmittelAnzeigen();
        kmVorbelegen();
        kmStandAuswerten();
    }));

    form.addEventListener('submit', e => {
        e.preventDefault();
        sicher(async () => {
            const vm = verkehrsmittel();
            const strecke = vm === 'ZUG'
                ? fmt.optionaleZahlLesen(form.elements.km.value, 'Bahn-km')
                : fmt.zahlLesen(form.elements.km.value, 'Strecke');
            await repo.speichereFahrt(fahrt({
                id: bearbeitung.id,
                datum: fmt.datumLesen(form.elements.datum.value),
                verkehrsmittel: vm, km: strecke,
                kmStand: vm === 'AUTO' ? fmt.optionaleZahlLesen(form.elements.kmStand.value, 'km-Stand') : null,
                notiz: form.elements.notiz.value,
                privat: form.elements.privat.checked,
                erstellt: bearbeitung.id !== null ? bearbeitung.erstellt : undefined,
            }));
            await ansichten.fahrt.aktualisieren();
            leeren(); // Verkehrsmittel bleibt für die nächste Eingabe stehen
        });
    });

    form.elements.neu.addEventListener('click', leeren);
    form.elements.loeschen.addEventListener('click', () => sicher(async () => {
        if (bearbeitung.id === null || !await bestaetigen('Diese Fahrt löschen?')) return;
        await repo.loescheFahrt(bearbeitung.id);
        await ansichten.fahrt.aktualisieren();
        leeren();
    }));

    $('#route-oeffnen').addEventListener('click', () => routenrechner.oeffnen());
    $('#bahn-oeffnen').addEventListener('click', () => bahnrechner.oeffnen());

    fahrtUebernehmen = (km, beschreibung) => {
        form.elements.km.value = fmt.eingabe(km, 1);
        // Route als Notiz übernehmen, aber nichts überschreiben, was schon drinsteht
        if (!form.elements.notiz.value.trim()) form.elements.notiz.value = beschreibung;
    };

    ansichten.fahrt = {
        async aktualisieren() {
            [fahrten, belege, einst] = await Promise.all([repo.alleFahrten(), repo.alleTankbelege(), repo.ladeEinstellungen()]);
            if (bearbeitung.id === null) {
                if (!form.elements.datum.value) datumSetzen(form.elements.datum, heute());
                kmVorbelegen();
            }
            verkehrsmittelAnzeigen();
            kmStandAuswerten(bearbeitung.id === null);
            tabelleFuellen(tabelle, fahrten, f => [
                fmt.datum(f.datum), f.verkehrsmittel === 'AUTO' ? 'Auto' : 'Zug', f.km > 0 ? fmt.km(f.km) : '–',
                f.kmStand > 0 ? fmt.zahl(f.kmStand, 0) : '', f.privat ? 'Privat' : 'Pendeln', f.notiz,
            ], bearbeiten);

            // Bisherige Notizen als Vorschläge, die häufigsten zuerst
            const haeufigkeit = new Map();
            for (const f of fahrten) if (f.notiz) haeufigkeit.set(f.notiz, (haeufigkeit.get(f.notiz) ?? 0) + 1);
            const notizen = [...haeufigkeit].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([n]) => n);
            $('#notiz-vorschlaege').innerHTML = notizen.map(n => `<option value="${fmt.html(n)}">`).join('');
        },
    };
}

// =====================================================================
// Auswertung
// =====================================================================

const MONATE_IM_DIAGRAMM = 12;

{
    let mitPrivat = localStorage.getItem('pendler:auswertungMitPrivat') === 'ja';

    const umschalterAnzeigen = () => $$('#auswertung .umschalter button')
        .forEach(k => k.classList.toggle('aktiv', (k.dataset.privat === 'ja') === mitPrivat));

    $$('#auswertung .umschalter button').forEach(k => k.addEventListener('click', () => {
        mitPrivat = k.dataset.privat === 'ja';
        localStorage.setItem('pendler:auswertungMitPrivat', mitPrivat ? 'ja' : 'nein');
        ansichten.auswertung.aktualisieren();
    }));

    /** Beträge mit Autoanteil sind ohne Autokosten pro km nicht aussagekräftig; mit zweiter Rechnung als Spanne. */
    const autoBetrag = (m, m2, wert, autofahrtenImBetrag) =>
        !m.autokostenBekannt && autofahrtenImBetrag > 0 ? '–' : spanne(wert, fmt.euro, m, m2);

    /** Bahn-km des Monats; „(2 von 3)“, wenn nicht bei jeder Zugfahrt km eingetragen sind. */
    const bahnKmText = m => {
        if (m.zugFahrtenMitKmGesamt(mitPrivat) === 0) return '–';
        const text = fmt.km(m.zugKmGesamt(mitPrivat));
        return m.zugKmVollstaendig(mitPrivat) ? text
            : `${text} (${m.zugFahrtenMitKmGesamt(mitPrivat)} von ${m.zugFahrtenGesamt(mitPrivat)})`;
    };

    /** Privatfahrten des Monats, z. B. „2× Zug · 1× Auto (3,20 €)“ – nicht in den Pendelkosten enthalten. */
    const privatText = m => {
        if (m.privatFahrten() === 0) return '–';
        const teile = [];
        if (m.privatZugFahrten > 0) teile.push(`${m.privatZugFahrten}× Zug`);
        if (m.privatAutoFahrten > 0) {
            teile.push(`${m.privatAutoFahrten}× Auto` + (m.autokostenBekannt ? ` (${fmt.euro(m.privatAutokosten)})` : ''));
        }
        return teile.join(' · ');
    };

    ansichten.auswertung = {
        async aktualisieren() {
            umschalterAnzeigen();
            const [belege, fahrten, preise, einst] = await Promise.all([
                repo.alleTankbelege(), repo.alleFahrten(), repo.alleTicketpreise(), repo.ladeEinstellungen()]);
            const r = new Kostenrechner(belege, fahrten, preise, einst);
            const sp = kostenspanne(belege, fahrten, preise, einst);
            const proKm = r.autokostenProKm();
            const lPro100 = r.verbrauchLiterPro100Km();
            if (sp && proKm !== null) {
                // Spanne: Verbrauch aus den Tankbelegen bis laut Bordcomputer
                const vonBis = (x, y, format) => {
                    const [k, g] = x <= y ? [x, y] : [y, x];
                    return `${format(k)} – ${format(g)}`;
                };
                $('#aw-pro-km').textContent = vonBis(sp.belege.autokostenProKm(), sp.bordcomputer.autokostenProKm(),
                    w => fmt.zahl(w, 3)) + ' €/km';
                $('#aw-verbrauch').textContent = vonBis(sp.belege.verbrauch, sp.bordcomputer.verbrauch,
                    w => fmt.zahl(w, 1)) + ' l/100 km';
                const text = `${fmt.zahl(sp.belege.verbrauch, 1)} l aus den Tankbelegen`
                    + (r.verbrauchAusBelegenExakt ? ' (von Volltankung zu Volltankung)' : ' (geschätzt)')
                    + `, ${fmt.zahl(sp.bordcomputer.verbrauch, 1)} l laut Bordcomputer`;
                $('#aw-pro-km-detail').textContent = 'Spanne: ' + text;
                $('#aw-verbrauch-detail').textContent = text;
            } else {
                $('#aw-pro-km').textContent = proKm !== null ? fmt.euroProKm(proKm) : '–';
                $('#aw-verbrauch').textContent = lPro100 !== null ? fmt.zahl(lPro100, 1) + ' l/100 km' : '–';
                const grundlage = {
                    [Grundlage.VOLLTANKUNGEN]: 'Genau: von Volltankung zu Volltankung',
                    [Grundlage.BORDCOMPUTER]: 'Laut Bordcomputer – genau ab zwei Volltankungen',
                    [Grundlage.SCHAETZUNG]: 'Schätzung – genau ab zwei Volltankungen',
                    [Grundlage.UNBEKANNT]: '',
                }[r.grundlage];
                $('#aw-pro-km-detail').textContent = grundlage;
                $('#aw-verbrauch-detail').textContent = grundlage;
            }

            const standard = einst.standardstreckeKm;
            let hinweis;
            if (proKm === null) {
                hinweis = autokostenUnbekanntHinweis(r);
            } else if (standard === 0) {
                hinweis = 'Bitte in den Einstellungen die Standardstrecke eintragen – sonst zählen Zugfahrten bei „nur Auto“ mit 0 km.';
            } else {
                hinweis = (mitPrivat
                    ? 'Mit Privatfahrten: private Autofahrten zählen mit ihrem Sprit überall mit (auch bei „nur Zug“, '
                    + 'denn sie gingen nicht mit dem Zug), private Zugfahrten senken den Ticketpreis pro Fahrt. '
                    : 'Nur Pendelfahrten, Privatfahrten stehen extra. ')
                    + `„Nur Auto“ rechnet jede Pendel-Zugfahrt mit der Standardstrecke (${fmt.km(standard)})`
                    + (einst.ticketLaeuftSowieso ? ' und enthält das Ticket, weil es sowieso läuft.' : ' und ohne Ticket, weil es kündbar ist.')
                    + ' Jeder Monat nutzt den Spritpreis, der damals galt.'
                    + (sp ? ' Autokosten stehen als Spanne da: vom Verbrauch aus den Tankbelegen bis zum Bordcomputer-Wert.' : '');
            }
            $('#aw-hinweis').textContent = hinweis;

            // Ticket pro Zugfahrt im aktuellen Monat
            const [a, a2] = auswertungen(r, sp, aktuellerMonat());
            const mitAuto = Number.isNaN(a.autokostenProPendelfahrt) ? ''
                : ' · mit Auto ' + spanne(x => x.autokostenProPendelfahrt, fmt.euro, a, a2);
            const grenzen = [a, a2].filter(Boolean).map(x => x.zugfahrtenBisTicketSichLohnt());
            const lohntAb = grenzen.includes(null) ? ''
                : ` · lohnt sich ab ${spanne(x => x.zugfahrtenBisTicketSichLohnt(), String, a, a2).replace(' – ', '–')} Pendelfahrten`;
            const zugfahrten = a.zugFahrtenGesamt(mitPrivat);
            if (zugfahrten === 0) {
                $('#aw-ticket').textContent = '–';
                $('#aw-ticket-detail').textContent = (mitPrivat ? 'Noch keine Zugfahrt' : 'Noch keine Pendel-Zugfahrt') + lohntAb;
            } else {
                $('#aw-ticket').textContent = fmt.euro(a.ticketProZugfahrt(mitPrivat));
                const privatAnteil = mitPrivat && a.privatZugFahrten > 0 ? ` (davon ${a.privatZugFahrten} privat)` : '';
                // Ticket pro Bahn-km nur, wenn bei allen Zugfahrten km eingetragen sind – sonst wäre der Wert zu hoch
                const autoProKmText = sp ? $('#aw-pro-km').textContent : proKm !== null ? fmt.euroProKm(proKm) : '–';
                const proKmZug = a.zugKmVollstaendig(mitPrivat) && !Number.isNaN(a.ticketProZugKm(mitPrivat))
                    ? ` · ${fmt.euroProKm(a.ticketProZugKm(mitPrivat))} (Auto ${autoProKmText})` : '';
                $('#aw-ticket-detail').textContent = `${fmt.euro(a.ticketpreis)} / ${zugfahrten} Fahrten${privatAnteil}${proKmZug}${mitAuto}${lohntAb}`;
            }

            // Monate: bei einer Spanne zwei Rechnungen, Monat für Monat in derselben Reihenfolge
            const monate = (sp ? sp.belege : r).alleMonate(aktuellerMonat());
            const monate2 = sp ? sp.bordcomputer.alleMonate(aktuellerMonat()) : null;
            const paare = monate.map((m, i) => [m, monate2 ? monate2[i] : null]);
            tabelleFuellen($('#aw-tabelle'), [...paare].reverse(), ([m, m2]) => [
                fmt.monatKurz(m.monat),
                fmt.km(m.autoKmGesamt(mitPrivat)),
                String(m.zugFahrtenGesamt(mitPrivat)),
                bahnKmText(m),
                autoBetrag(m, m2, x => x.autokostenGesamt(mitPrivat), m.autoFahrtenGesamt(mitPrivat)),
                fmt.euro(m.ticketpreis),
                autoBetrag(m, m2, x => x.gesamtkosten(mitPrivat), m.autoFahrtenGesamt(mitPrivat)),
                autoBetrag(m, m2, x => x.nurAutoGesamt(mitPrivat), m.gesamtFahrten() + (mitPrivat ? m.privatAutoFahrten : 0)),
                autoBetrag(m, m2, x => x.nurZugGesamt(mitPrivat), mitPrivat ? m.privatAutoFahrten : 0),
                Number.isNaN(m.ticketProZugfahrt(mitPrivat)) ? '–' : fmt.euro(m.ticketProZugfahrt(mitPrivat)),
                privatText(m),
            ]);

            // Diagramm: pro Wert [von, bis]; ohne Spanne sind beide gleich
            const werte = m => [m.gesamtkosten(mitPrivat), m.nurAutoGesamt(mitPrivat), m.nurZugGesamt(mitPrivat)];
            diagrammZeichnen(paare.slice(-MONATE_IM_DIAGRAMM).map(([m, m2]) => {
                const w1 = werte(m), w2 = m2 ? werte(m2) : w1;
                return { monat: fmt.monatKurz(m.monat), werte: w1.map((w, k) => [Math.min(w, w2[k]), Math.max(w, w2[k])]) };
            }), !!sp);
        },
    };
}

/**
 * Gruppiertes Säulendiagramm als SVG: pro Monat „Tatsächlich“, „Nur Auto“, „Nur Zug“.
 * Jeder Wert ist [von, bis]: die Säule reicht bis „von“, ein heller Aufsatz bis „bis“ zeigt die Spanne.
 */
function diagrammZeichnen(daten, mitSpanne = false) {
    const ziel = $('#aw-diagramm');
    const reihen = [['Tatsächlich', 'var(--reihe-1)'], ['Nur Auto', 'var(--reihe-2)'], ['Nur Zug', 'var(--reihe-3)']];
    if (daten.length === 0) {
        ziel.innerHTML = '<p class="hinweis">Noch keine Daten für das Diagramm.</p>';
        return;
    }
    const B = 900, H = 300, links = 56, unten = 26, oben = 10, rechts = 8;
    const max = Math.max(1, ...daten.flatMap(d => d.werte.map(([, bis]) => bis)));
    const schritt = schoeneSchrittweite(max / 5);
    const obergrenze = Math.ceil(max / schritt) * schritt;
    const y = w => oben + (H - oben - unten) * (1 - w / obergrenze);
    const gruppe = (B - links - rechts) / daten.length;
    const saeule = Math.min(26, (gruppe - 14) / 3);

    let svg = `<svg viewBox="0 0 ${B} ${H}" role="img" aria-label="Kosten pro Monat">`;
    for (let w = 0; w <= obergrenze + 1e-9; w += schritt) {
        svg += `<line class="gitter" x1="${links}" x2="${B - rechts}" y1="${y(w)}" y2="${y(w)}"/>`;
        svg += `<text x="${links - 6}" y="${y(w) + 4}" text-anchor="end">${fmt.zahl(w, 0)} €</text>`;
    }
    daten.forEach((d, i) => {
        const mitte = links + gruppe * (i + 0.5);
        d.werte.forEach(([von, bis], k) => {
            const x = mitte + (k - 1.5) * saeule;
            const titel = `${d.monat} · ${reihen[k][0]}: ${fmt.euro(von)}${bis - von >= 0.005 ? ' – ' + fmt.euro(bis) : ''}`;
            svg += `<g><title>${titel}</title>`
                + `<rect x="${x}" y="${y(von)}" width="${saeule - 2}" height="${y(0) - y(von)}" rx="2" fill="${reihen[k][1]}"/>`;
            if (bis - von >= 0.005) {
                svg += `<rect x="${x}" y="${y(bis)}" width="${saeule - 2}" height="${y(von) - y(bis)}" rx="2" `
                    + `fill="${reihen[k][1]}" fill-opacity="0.3"/>`;
            }
            svg += '</g>';
        });
        svg += `<text x="${mitte}" y="${H - 8}" text-anchor="middle">${d.monat}</text>`;
    });
    svg += `<line class="achse" x1="${links}" x2="${B - rechts}" y1="${y(0)}" y2="${y(0)}"/></svg>`;
    svg += '<div class="legende">' + reihen.map(([n, f]) => `<span style="--farbe:${f}">${n}</span>`).join('')
        + (mitSpanne ? '<span class="spanne">heller Teil: Spanne bis Bordcomputer-Verbrauch</span>' : '') + '</div>';
    ziel.innerHTML = svg;
}

function schoeneSchrittweite(roh) {
    const zehner = 10 ** Math.floor(Math.log10(roh));
    return [1, 2, 2.5, 5, 10].map(f => f * zehner).find(s => s >= roh);
}

// =====================================================================
// Einstellungen
// =====================================================================

{
    const preisForm = $('#preis-form');
    const preisTabelle = $('#preis-tabelle');
    const bearbeitung = new Bearbeitung(preisForm, 'Preis speichern');
    const allgemein = $('#allgemein-form');
    const sowieso = $('#ticket-sowieso');

    const erstesDesMonats = () => heute().slice(0, 8) + '01';

    const preisLeeren = () => {
        bearbeitung.leeren();
        datumSetzen(preisForm.elements.gueltigAb, erstesDesMonats());
        preisForm.elements.preis.value = '';
        auswahlAufheben(preisTabelle);
    };

    preisForm.addEventListener('submit', e => {
        e.preventDefault();
        sicher(async () => {
            await repo.speichereTicketpreis(ticketpreis({
                id: bearbeitung.id,
                gueltigAb: fmt.datumLesen(preisForm.elements.gueltigAb.value, 'Gültig ab'),
                preisEur: fmt.zahlLesen(preisForm.elements.preis.value, 'Preis'),
            }));
            preisLeeren();
            await ansichten.einstellungen.aktualisieren();
        });
    });
    preisForm.elements.neu.addEventListener('click', preisLeeren);
    preisForm.elements.loeschen.addEventListener('click', () => sicher(async () => {
        if (bearbeitung.id === null || !await bestaetigen('Diesen Ticketpreis löschen?')) return;
        await repo.loescheTicketpreis(bearbeitung.id);
        preisLeeren();
        await ansichten.einstellungen.aktualisieren();
    }));

    sowieso.addEventListener('change', () => sicher(async () => {
        const e = await repo.ladeEinstellungen();
        await repo.speichereEinstellungen({ ...e, ticketLaeuftSowieso: sowieso.checked });
    }));

    allgemein.addEventListener('submit', e => {
        e.preventDefault();
        sicher(async () => {
            await repo.speichereEinstellungen(neueEinstellungen({
                standardstreckeKm: fmt.zahlLesen(allgemein.elements.standardstrecke.value, 'Standardstrecke'),
                fixkostenAutoEurMonat: fmt.optionaleZahlLesen(allgemein.elements.fixkosten.value, 'Fixkosten'),
                verbrauchBordcomputerL100: fmt.optionaleZahlLesen(allgemein.elements.bordcomputer.value, 'Verbrauch laut Bordcomputer'),
                spritpreisEurProLiter: fmt.optionaleZahlLesen(allgemein.elements.spritpreis.value, 'Spritpreis'),
                ticketLaeuftSowieso: sowieso.checked,
            }));
            $('#allgemein-gespeichert').textContent = 'Gespeichert ✓';
        });
    });

    // Sicherung: Export als JSON-Datei, Import aus einer solchen Datei
    $('#export').addEventListener('click', () => sicher(async () => {
        const daten = await repo.exportieren();
        const link = document.createElement('a');
        link.href = URL.createObjectURL(new Blob([JSON.stringify(daten, null, 2)], { type: 'application/json' }));
        link.download = `tachospar-sicherung-${heute()}.json`;
        link.click();
        URL.revokeObjectURL(link.href);
    }));
    $('#import').addEventListener('click', () => $('#import-datei').click());
    $('#import-datei').addEventListener('change', e => sicher(async () => {
        const datei = e.target.files[0];
        e.target.value = '';
        if (!datei) return;
        const daten = JSON.parse(await datei.text());
        if (!await bestaetigen(`Sicherung „${datei.name}“ einspielen? Vorhandene Einträge bleiben erhalten, `
            + 'Einträge mit gleicher Kennung werden überschrieben, die Einstellungen ersetzt.')) return;
        const anzahl = await repo.importieren(daten);
        await meldung(`${anzahl} Einträge übernommen.`, 'Sicherung eingespielt');
        await ansichten.einstellungen.aktualisieren();
    }));

    ansichten.einstellungen = {
        async aktualisieren() {
            const [preise, orte, e] = await Promise.all([repo.alleTicketpreise(), repo.alleOrte(), repo.ladeEinstellungen()]);
            if (bearbeitung.id === null && !preisForm.elements.gueltigAb.value) datumSetzen(preisForm.elements.gueltigAb, erstesDesMonats());
            tabelleFuellen(preisTabelle, preise, p => [fmt.datum(p.gueltigAb), fmt.euro(p.preisEur)], p => {
                bearbeitung.bearbeiten(p.id);
                datumSetzen(preisForm.elements.gueltigAb, p.gueltigAb);
                preisForm.elements.preis.value = fmt.eingabe(p.preisEur, 2);
            });
            tabelleFuellen($('#orte-tabelle'), orte, o => {
                const knopf = document.createElement('button');
                knopf.type = 'button';
                knopf.className = 'gefahr klein';
                knopf.textContent = 'Löschen';
                knopf.addEventListener('click', () => sicher(async () => {
                    if (!await bestaetigen(`Ort „${o.name}“ löschen?`)) return;
                    await repo.loescheOrt(o.id);
                    await ansichten.einstellungen.aktualisieren();
                }));
                return [o.name, o.adresse, knopf];
            }, null, 'Noch keine Orte – im Routenrechner mit ★ speichern');

            allgemein.elements.standardstrecke.value = e.standardstreckeKm > 0 ? fmt.eingabe(e.standardstreckeKm, 1) : '';
            allgemein.elements.fixkosten.value = fmt.eingabe(e.fixkostenAutoEurMonat, 2);
            allgemein.elements.bordcomputer.value = e.verbrauchBordcomputerL100 > 0 ? fmt.eingabe(e.verbrauchBordcomputerL100, 1) : '';
            allgemein.elements.spritpreis.value = e.spritpreisEurProLiter > 0 ? fmt.eingabe(e.spritpreisEurProLiter, 3) : '';
            sowieso.checked = e.ticketLaeuftSowieso;
            $('#allgemein-gespeichert').textContent = '';
            $('#speicherort').textContent = repo.art === 'firebase'
                ? `Deine Daten liegen in Firebase (Projekt „${firebaseConfig.projectId}“) unter deinem Konto. `
                + 'Eine Sicherung als Datei kannst du hier herunterladen oder wieder einspielen.'
                : 'Lokaler Modus: Die Daten liegen nur in diesem Browser. Trage in public/js/firebase-config.js dein Firebase-Projekt ein, '
                + 'um sie in der Cloud zu speichern – mit „Sicherung herunterladen“ und danach „einspielen“ ziehst du sie um.';
        },
    };
}

// =====================================================================
// Routenrechner
// =====================================================================

const runden = km => Math.round(km * 10) / 10;

const routenrechner = (() => {
    const dlg = $('#route-dialog');
    const liste = $('#stationen');
    const status = $('#route-status');
    const gesamt = $('#route-gesamt');
    const rueckfahrt = $('#rueckfahrt');
    const berechnenKnopf = $('#route-berechnen');
    const uebernehmenKnopf = $('#route-uebernehmen');
    let stationen = [];
    let orte = [];
    let ergebnis = null;      // { km, beschreibung }
    let beschaeftigt = false;

    /** Eine Station: Eingabefeld, ★ und ✕, darunter die gefundenen Treffer. */
    function station(text) {
        const li = document.createElement('li');
        li.className = 'station';
        li.innerHTML = `<span class="nummer"></span>
            <input list="orte-vorschlaege" placeholder="Adresse, Ort oder gespeicherter Ort">
            <button type="button" title="Diesen Ort speichern (z. B. als „Zuhause“)" disabled>★</button>
            <button type="button" title="Station entfernen">✕</button>
            <div class="treffer-zeile" hidden><select title="Gefundener Ort – bei Bedarf einen anderen Treffer wählen"></select>
                <span class="abschnitt"></span></div>`;
        const [eingabe, merken, entfernen] = [$('input', li), ...$$('button', li)];
        const s = {
            li, eingabe, merken,
            auswahl: $('select', li),
            trefferZeile: $('.treffer-zeile', li),
            abschnitt: $('.abschnitt', li),
            treffer: [],
            aufgeloestFuer: null, // Eingabetext, zu dem die Treffer gehören
            text: () => eingabe.value.trim(),
            gewaehlt: () => (s.aufgeloestFuer !== null && s.aufgeloestFuer === s.text() ? s.treffer[s.auswahl.selectedIndex] : null),
        };
        eingabe.value = text;
        eingabe.addEventListener('input', () => {
            if (s.aufgeloestFuer !== null && s.aufgeloestFuer !== s.text()) {
                s.aufgeloestFuer = null;
                trefferAusblenden(s);
                verwerfen();
            }
        });
        eingabe.addEventListener('keydown', e => {
            if (e.key === 'Enter') { e.preventDefault(); berechnen(); }
        });
        s.auswahl.addEventListener('change', () => berechnen());
        merken.addEventListener('click', () => merkeOrt(s));
        entfernen.addEventListener('click', () => {
            if (stationen.length <= 2) {
                eingabe.value = '';
                eingabe.dispatchEvent(new Event('input'));
                return;
            }
            stationen = stationen.filter(x => x !== s);
            li.remove();
            nummerieren();
            verwerfen();
        });
        return s;
    }

    function trefferAusblenden(s) {
        s.trefferZeile.hidden = true;
        s.merken.disabled = true;
        s.abschnitt.textContent = '';
    }

    function hinzufuegen(text) {
        const s = station(text);
        stationen.push(s);
        liste.append(s.li);
        nummerieren();
        verwerfen();
        return s;
    }

    function nummerieren() {
        stationen.forEach((s, i) => ($('.nummer', s.li).textContent = (i + 1) + '.'));
    }

    function verwerfen() {
        ergebnis = null;
        gesamt.textContent = '';
        uebernehmenKnopf.disabled = true;
    }

    function setzeBeschaeftigt(an, text) {
        beschaeftigt = an;
        berechnenKnopf.disabled = an;
        $('#station-neu').disabled = an;
        status.textContent = text;
    }

    async function merkeOrt(s) {
        const t = s.gewaehlt();
        if (!t) return;
        const name = await frage({ titel: 'Ort speichern', text: `${t.beschreibung}\n\nName, z. B. Zuhause oder Hochschule:`,
            ja: 'Speichern', nein: 'Abbrechen', eingabe: s.text() });
        if (!name) return;
        await sicher(async () => {
            await repo.speichereOrt({ id: null, name, adresse: t.beschreibung, lat: t.koordinate.lat, lon: t.koordinate.lon });
            await orteLaden();
            s.eingabe.value = name;
            s.aufgeloestFuer = name; // Treffer bleibt gültig, auch wenn der Text jetzt der Name ist
            if (ergebnis) ergebnis.beschreibung = beschreibung();
            status.textContent = `„${name}“ gespeichert – ab jetzt einfach den Namen eingeben oder aus der Liste wählen.`;
        });
    }

    async function orteLaden() {
        orte = await repo.alleOrte();
        $('#orte-vorschlaege').innerHTML = orte.map(o => `<option value="${fmt.html(o.name)}">`).join('');
    }

    function beschreibung() {
        const namen = stationen.map(s => s.text());
        if (rueckfahrt.checked) namen.push(namen[0]);
        return namen.join(' → ');
    }

    async function berechnen() {
        if (beschaeftigt) return;
        const texte = stationen.map(s => s.text());
        if (texte.some(t => !t)) {
            status.textContent = 'Bitte alle Stationen ausfüllen oder leere mit ✕ entfernen.';
            return;
        }
        const vorher = stationen.map(s => s.gewaehlt());
        const zurueck = rueckfahrt.checked;
        setzeBeschaeftigt(true, vorher.some(v => !v)
            ? 'Suche Orte bei OpenStreetMap … (etwa eine Sekunde pro Station)' : 'Berechne Strecke …');
        try {
            const listen = [], wahl = [];
            let vorige = null;
            for (let i = 0; i < stationen.length; i++) {
                const favorit = orte.find(o => o.name.toLowerCase() === texte[i].toLowerCase());
                let l, w;
                if (vorher[i]) {
                    l = stationen[i].treffer;
                    w = vorher[i];
                } else if (favorit) {
                    w = { beschreibung: favorit.name + (favorit.adresse ? ' – ' + favorit.adresse : ''),
                        koordinate: { lat: favorit.lat, lon: favorit.lon } };
                    l = [w];
                } else {
                    l = await dienste.sucheOrt(texte[i], vorige);
                    if (l.length === 0) throw new Error(`Nichts gefunden für „${texte[i]}“ – bitte genauer eingeben, z. B. mit Straße oder Ort.`);
                    w = l[0];
                }
                listen.push(l);
                wahl.push(w);
                vorige = w.koordinate;
            }
            const punkte = wahl.map(w => w.koordinate);
            if (zurueck) punkte.push(punkte[0]);
            const r = await dienste.route(punkte);

            if (texte.join('\n') !== stationen.map(s => s.text()).join('\n') || zurueck !== rueckfahrt.checked) {
                setzeBeschaeftigt(false, 'Eingaben wurden geändert – bitte erneut „Strecke berechnen“.');
                return;
            }
            stationen.forEach((s, i) => {
                s.treffer = listen[i];
                s.auswahl.innerHTML = listen[i].map(t => `<option>${fmt.html(t.beschreibung)}</option>`).join('');
                s.auswahl.selectedIndex = listen[i].indexOf(wahl[i]);
                s.aufgeloestFuer = s.text();
                s.trefferZeile.hidden = false;
                s.merken.disabled = false;
                s.abschnitt.textContent = i === 0 ? 'Start' : '+ ' + fmt.km(runden(r.abschnitteKm[i - 1]));
            });
            ergebnis = { km: runden(r.gesamtKm), beschreibung: beschreibung() };
            gesamt.textContent = 'Gesamt: ' + fmt.km(ergebnis.km);
            uebernehmenKnopf.disabled = false;
            const rueckweg = zurueck ? ` (davon Rückweg ${fmt.km(runden(r.abschnitteKm.at(-1)))})` : '';
            setzeBeschaeftigt(false, `Strecke mit dem Auto laut OpenStreetMap${rueckweg}.`);
        } catch (e) {
            setzeBeschaeftigt(false, e.message);
        }
    }

    $('#station-neu').addEventListener('click', () => hinzufuegen('').eingabe.focus());
    rueckfahrt.addEventListener('change', verwerfen);
    berechnenKnopf.addEventListener('click', berechnen);
    $('#route-abbrechen').addEventListener('click', () => dlg.close());
    uebernehmenKnopf.addEventListener('click', () => {
        if (!ergebnis) return;
        fahrtUebernehmen(ergebnis.km, ergebnis.beschreibung);
        dlg.close();
    });

    return {
        async oeffnen() {
            await sicher(orteLaden);
            stationen = [];
            liste.replaceChildren();
            rueckfahrt.checked = true;
            status.textContent = '';
            hinzufuegen(orte.find(o => o.name.toLowerCase() === 'zuhause')?.name ?? '');
            hinzufuegen('');
            dlg.showModal();
            (stationen.find(s => !s.text()) ?? stationen[0]).eingabe.focus();
        },
    };
})();

// =====================================================================
// Bahnstrecke
// =====================================================================

const bahnrechner = (() => {
    const dlg = $('#bahn-dialog');
    const status = $('#bahn-status');
    const gesamt = $('#bahn-gesamt');
    const hinZurueck = $('#bahn-hin-zurueck');
    const berechnenKnopf = $('#bahn-berechnen');
    const uebernehmenKnopf = $('#bahn-uebernehmen');
    let strecke = null;
    let beschaeftigt = false;

    /** Eingabefeld plus Auswahl der gefundenen Haltestellen darunter. */
    function feld(eingabe, auswahl) {
        const f = {
            eingabe, auswahl, treffer: [], aufgeloestFuer: null,
            text: () => eingabe.value.trim(),
            gewaehlt: () => (f.aufgeloestFuer !== null && f.aufgeloestFuer === f.text() ? f.treffer[auswahl.selectedIndex] : null),
            zeigen(liste, wahl) {
                f.treffer = liste;
                auswahl.innerHTML = liste.map(h => `<option>${fmt.html(h.name)}</option>`).join('');
                auswahl.selectedIndex = liste.indexOf(wahl);
                f.aufgeloestFuer = f.text();
                auswahl.hidden = false;
            },
        };
        eingabe.addEventListener('input', () => {
            if (f.aufgeloestFuer !== null && f.aufgeloestFuer !== f.text()) {
                f.aufgeloestFuer = null;
                auswahl.hidden = true;
                verwerfen();
            }
        });
        eingabe.addEventListener('keydown', e => {
            if (e.key === 'Enter') { e.preventDefault(); berechnen(); }
        });
        auswahl.addEventListener('change', () => berechnen());
        return f;
    }

    const von = feld($('#bahn-von'), $('#bahn-von-treffer'));
    const nach = feld($('#bahn-nach'), $('#bahn-nach-treffer'));

    function verwerfen() {
        strecke = null;
        gesamt.textContent = '';
        $('#bahn-abschnitte').textContent = '';
        uebernehmenKnopf.disabled = true;
    }

    function setzeBeschaeftigt(an, text) {
        beschaeftigt = an;
        berechnenKnopf.disabled = an;
        status.textContent = text;
    }

    const km = () => strecke.km * (hinZurueck.checked ? 2 : 1);

    function gesamtAnzeigen() {
        localStorage.setItem('pendler:bahnHinZurueck', hinZurueck.checked ? 'ja' : 'nein');
        if (strecke) gesamt.textContent = 'Bahn-km: ' + fmt.km(runden(km()));
    }

    async function suche(text) {
        const l = await dienste.sucheHaltestelle(text);
        if (l.length === 0) throw new Error(`Keine Haltestelle gefunden für „${text}“ – z. B. „Landshut Hbf“ versuchen.`);
        return l;
    }

    async function berechnen() {
        if (beschaeftigt) return;
        const textVon = von.text(), textNach = nach.text();
        if (!textVon || !textNach) {
            status.textContent = 'Bitte Start- und Zielbahnhof eingeben.';
            return;
        }
        const vorherVon = von.gewaehlt(), vorherNach = nach.gewaehlt();
        setzeBeschaeftigt(true, 'Frage den Fahrplan … (dauert ein paar Sekunden)');
        try {
            const lv = vorherVon ? von.treffer : await suche(textVon);
            const hv = vorherVon ?? lv[0];
            const ln = vorherNach ? nach.treffer : await suche(textNach);
            const hn = vorherNach ?? ln[0];
            if (hv.id === hn.id) throw new Error('Start und Ziel sind dieselbe Haltestelle.');
            const s = await dienste.bahnstrecke(hv, hn);
            if (textVon !== von.text() || textNach !== nach.text()) {
                setzeBeschaeftigt(false, 'Eingaben wurden geändert – bitte erneut „Strecke berechnen“.');
                return;
            }
            von.zeigen(lv, hv);
            nach.zeigen(ln, hn);
            strecke = s;
            $('#bahn-abschnitte').textContent = 'Verbindung: ' + s.abschnitte
                .map(a => `${a.linie} ${a.von} → ${a.nach} (${fmt.km(runden(a.km))})`).join('  ·  ');
            localStorage.setItem('pendler:bahnVon', textVon);
            localStorage.setItem('pendler:bahnNach', textNach);
            gesamtAnzeigen();
            uebernehmenKnopf.disabled = false;
            setzeBeschaeftigt(false, '');
        } catch (e) {
            setzeBeschaeftigt(false, e.message);
        }
    }

    hinZurueck.addEventListener('change', gesamtAnzeigen);
    berechnenKnopf.addEventListener('click', berechnen);
    $('#bahn-abbrechen').addEventListener('click', () => dlg.close());
    uebernehmenKnopf.addEventListener('click', () => {
        if (!strecke) return;
        const pfeil = hinZurueck.checked ? ' ⇄ ' : ' → ';
        fahrtUebernehmen(runden(km()), von.gewaehlt().name + pfeil + nach.gewaehlt().name);
        dlg.close();
    });

    return {
        oeffnen() {
            if (!von.text()) von.eingabe.value = localStorage.getItem('pendler:bahnVon') ?? '';
            if (!nach.text()) nach.eingabe.value = localStorage.getItem('pendler:bahnNach') ?? '';
            hinZurueck.checked = localStorage.getItem('pendler:bahnHinZurueck') !== 'nein';
            status.textContent = '';
            dlg.showModal();
        },
    };
})();

// =====================================================================
// Start und Anmeldung
// =====================================================================

$$('.nav-knopf').forEach(k => k.addEventListener('click', () => zeige(k.dataset.ansicht)));
// Schnellknöpfe, z. B. „+ Fahrt“ in der Übersicht
$$('[data-sprung]').forEach(k => k.addEventListener('click', () => zeige(k.dataset.sprung)));

async function appStarten(speicher, kontoText) {
    repo = speicher;
    $('#konto-text').textContent = kontoText;
    $('#laden').hidden = true;
    $('#anmeldung').hidden = true;
    $('#app').hidden = false;
    // Erster Start: noch kein Ticketpreis -> direkt zu den Einstellungen
    const gewuenscht = location.hash.slice(1);
    let start = ansichten[gewuenscht] ? gewuenscht : 'uebersicht';
    if ((await repo.alleTicketpreise()).length === 0) start = 'einstellungen';
    await zeige(start);
}

/** Firebase-Fehlercodes in verständliche Sätze übersetzen. */
function anmeldeFehler(e) {
    return {
        'auth/invalid-email': 'Die E-Mail-Adresse ist ungültig.',
        'auth/invalid-credential': 'E-Mail oder Passwort stimmt nicht.',
        'auth/wrong-password': 'E-Mail oder Passwort stimmt nicht.',
        'auth/user-not-found': 'E-Mail oder Passwort stimmt nicht.',
        'auth/email-already-in-use': 'Für diese E-Mail gibt es schon ein Konto – bitte anmelden.',
        'auth/weak-password': 'Das Passwort braucht mindestens 6 Zeichen.',
        'auth/too-many-requests': 'Zu viele Versuche – bitte kurz warten.',
        'auth/network-request-failed': 'Keine Verbindung zu Firebase – besteht eine Internetverbindung?',
        'auth/operation-not-allowed': 'Anmeldung mit E-Mail/Passwort ist im Firebase-Projekt nicht aktiviert (Authentication → Sign-in method).',
        'auth/configuration-not-found': 'Authentication ist im Firebase-Projekt noch nicht eingerichtet.',
    }[e.code] ?? e.message;
}

async function firebaseStarten() {
    const basis = `https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}/`;
    const [{ initializeApp }, auth, fs] = await Promise.all([
        import(basis + 'firebase-app.js'), import(basis + 'firebase-auth.js'), import(basis + 'firebase-firestore.js')]);
    const app = initializeApp(firebaseConfig);
    const authInstanz = auth.getAuth(app);
    auth.useDeviceLanguage(authInstanz);
    const db = fs.getFirestore(app);

    const form = $('#anmelde-form');
    const fehler = $('#anmelde-fehler');
    form.addEventListener('submit', async e => {
        e.preventDefault();
        fehler.textContent = '';
        const email = form.elements.email.value.trim(), passwort = form.elements.passwort.value;
        try {
            if (e.submitter?.dataset.aktion === 'registrieren') {
                await auth.createUserWithEmailAndPassword(authInstanz, email, passwort);
            } else {
                await auth.signInWithEmailAndPassword(authInstanz, email, passwort);
            }
        } catch (err) {
            fehler.textContent = anmeldeFehler(err);
        }
    });
    $('#passwort-vergessen').addEventListener('click', async () => {
        const email = form.elements.email.value.trim();
        if (!email) {
            fehler.textContent = 'Bitte zuerst die E-Mail-Adresse eintragen.';
            return;
        }
        try {
            await auth.sendPasswordResetEmail(authInstanz, email);
            fehler.textContent = 'E-Mail zum Zurücksetzen ist unterwegs.';
        } catch (err) {
            fehler.textContent = anmeldeFehler(err);
        }
    });
    $('#abmelden').hidden = false;
    $('#abmelden').addEventListener('click', () => auth.signOut(authInstanz));

    auth.onAuthStateChanged(authInstanz, benutzer => {
        if (benutzer) {
            appStarten(new FirestoreSpeicher(fs, db, benutzer.uid), benutzer.email ?? '');
        } else {
            repo = null;
            $('#laden').hidden = true;
            $('#app').hidden = true;
            $('#anmeldung').hidden = false;
            form.elements.passwort.value = '';
        }
    });
}

// Testmodus: index.html?lokal läuft mit Browser-Speicher statt Firebase – zum Ausprobieren,
// ohne die echten Daten in der Cloud anzufassen
const testmodus = new URLSearchParams(location.search).has('lokal');

if (firebaseConfig.apiKey && !testmodus) {
    firebaseStarten().catch(e => {
        console.error(e);
        $('#laden').textContent = 'Firebase konnte nicht geladen werden: ' + e.message;
    });
} else {
    appStarten(new LokalerSpeicher(), testmodus
        ? 'Testmodus – Daten nur in diesem Browser, nicht in Firebase'
        : 'Lokaler Modus – Daten nur in diesem Browser');
}
