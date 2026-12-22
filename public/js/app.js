// Oberfläche von TachoSpar: Navigation, die fünf Ansichten, Routen- und Bahnrechner, Anmeldung.
// Entspricht den Ansicht-Klassen der Desktop-App (PendlerFenster, UebersichtAnsicht, …).

import { firebaseConfig } from './firebase-config.js';
import { FirestoreSpeicher, LokalerSpeicher } from './speicher.js';
import {
    Kostenrechner, kostenspanne, Grundlage, aktuellerMonat, heute, monatVon, monatsende, naechsterMonat,
    pruefeKmStand, streckeAusKmStand, aktuellerKmStand,
    tankbeleg, fahrt, ticketpreis, einstellungen as neueEinstellungen,
} from './rechner.js';
import * as fmt from './format.js';
import * as dienste from './dienste.js';
import { strasse, tacho, kilometerzaehler, kostendiagramm } from './grafik.js';

const FIREBASE_VERSION = '13.5.0';

const $ = (sel, wurzel = document) => wurzel.querySelector(sel);
const $$ = (sel, wurzel = document) => [...wurzel.querySelectorAll(sel)];

/** Symbol aus dem Vorrat in index.html. Größe steht auch im HTML, damit es nie ungestylt riesig erscheint. */
const symbol = (name, bedeutung) =>
    `<svg class="symbol" width="20" height="20" role="img" aria-label="${bedeutung}"><use href="#i-${name}"/></svg>`;

/** Sanft scrollen, außer das Gerät verlangt weniger Bewegung. */
const scrollen = () => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');

const anzahl = (n, einzahl, mehrzahl) => `${n} ${n === 1 ? einzahl : mehrzahl}`;

/** Aktiver Speicher (Firestore oder localStorage). */
let repo;

// =====================================================================
// Rückfragen und Meldungen (statt alert/confirm, damit es zur App passt)
// =====================================================================

function frage({ titel = '', text, ja = 'Ja', nein = 'Nein', eingabe = null, art = 'primaer' }) {
    const dlg = $('#frage-dialog');
    $('#frage-titel').textContent = titel;
    $('#frage-text').textContent = text;
    $('#frage-ja').textContent = ja;
    $('#frage-ja').className = art;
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

const loeschenBestaetigen = text => frage({ titel: 'Löschen?', text, ja: 'Löschen', nein: 'Behalten', art: 'gefahr' });
const meldung = (text, titel = 'Eingabe prüfen') => frage({ titel, text, ja: 'OK', nein: null });

/** Kurze Rückmeldung am unteren Rand, verschwindet von selbst. */
let kurzmeldungUhr = 0;
function kurzmeldung(text) {
    const el = $('#kurzmeldung');
    el.textContent = text;
    el.classList.add('sichtbar');
    clearTimeout(kurzmeldungUhr);
    kurzmeldungUhr = setTimeout(() => el.classList.remove('sichtbar'), 3500);
}

/** Führt eine Aktion aus und zeigt Fehler als Meldung. */
async function sicher(aktion) {
    try {
        await aktion();
    } catch (e) {
        console.error(e);
        const cloud = cloudFehler(e);
        await (cloud ? meldung(cloud, 'Das hat nicht geklappt') : meldung(e.message ?? String(e)));
    }
}

/** Fehler von Firestore in verständliche Sätze übersetzen; null bei anderen Fehlern. */
function cloudFehler(e) {
    return {
        'permission-denied': 'Die Cloud verweigert den Zugriff auf deine Daten. Melde dich einmal ab und wieder an. '
            + 'Hilft das nicht, fehlen in der Firebase-Konsole die Regeln (Firestore Database → Regeln).',
        'unavailable': 'Die Cloud ist gerade nicht erreichbar. Hast du Internet?',
        'unauthenticated': 'Deine Anmeldung ist abgelaufen. Melde dich bitte neu an.',
        'not-found': 'In diesem Firebase-Projekt gibt es noch keine Firestore-Datenbank.',
        'resource-exhausted': 'Das kostenlose Kontingent der Cloud ist für heute aufgebraucht. Morgen geht es weiter.',
    }[e?.code] ?? null;
}

// =====================================================================
// Formulare
// =====================================================================

/** Speichern per Knopf oder Enter; ein zweiter Klick, während noch gespeichert wird, zählt nicht. */
function beimAbsenden(form, aktion) {
    let laeuft = false;
    form.addEventListener('submit', async e => {
        e.preventDefault();
        if (laeuft) return;
        laeuft = true;
        form.classList.add('speichert');
        await sicher(aktion);
        form.classList.remove('speichert');
        laeuft = false;
    });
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
    knopf.setAttribute('aria-label', 'Kalender öffnen');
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
        if (kalender.value) datumWaehlen(feld, kalender.value);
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

/** Setzt ein Datumsfeld auf „JJJJ-MM-TT“ (Anzeige als TT.MM.JJJJ). */
function datumSetzen(feld, iso) {
    feld.value = iso ? fmt.datum(iso) : '';
    schnellwahlMarkieren(feld);
}

/** Wie datumSetzen, aber als Eingabe des Benutzers: löst die Reaktionen auf „input“ aus. */
function datumWaehlen(feld, iso) {
    datumSetzen(feld, iso);
    feld.dispatchEvent(new Event('input', { bubbles: true }));
}

function gestern() {
    const d = new Date(heute() + 'T12:00:00Z');
    d.setUTCDate(d.getUTCDate() - 1);
    return d.toISOString().slice(0, 10);
}

/** „Heute“ und „Gestern“ unter dem Datumsfeld. */
function schnellwahlMarkieren(feld) {
    $$('button', feld.closest('.feld') ?? document.createElement('div')).forEach(k => {
        if (k.dataset.tag) k.classList.toggle('aktiv', feld.value === fmt.datum(k.dataset.tag === 'heute' ? heute() : gestern()));
    });
}

$$('input[data-datum]').forEach(datumsfeldEinrichten);
$$('[data-datum-wahl]').forEach(wahl => {
    const feld = $('input[data-datum]', wahl.closest('.feld'));
    wahl.innerHTML = '<button type="button" data-tag="heute">Heute</button><button type="button" data-tag="gestern">Gestern</button>';
    wahl.addEventListener('click', e => {
        const tag = e.target.closest('button')?.dataset.tag;
        if (tag) datumWaehlen(feld, tag === 'heute' ? heute() : gestern());
    });
    feld.addEventListener('input', () => schnellwahlMarkieren(feld));
});

/**
 * Gemeinsames Verhalten der Formulare, in denen man Einträge neu anlegt oder bearbeitet.
 * `geaendert` ist true, sobald etwas eingetippt wurde: Dann darf ein Neuladen der Daten nichts überschreiben.
 */
class Bearbeitung {
    /** @param h1 Überschrift der Seite, die beim Bearbeiten den Eintrag nennt; fehlt bei Formularen mitten auf der Seite */
    constructor(form, speichernText, h1 = null) {
        this.form = form;
        this.speichernText = speichernText;
        this.h1 = h1;
        this.titel = h1?.textContent;
        this.id = null;
        this.geaendert = false;
        form.addEventListener('input', () => (this.geaendert = true));
    }

    /** @param was z. B. „Fahrt vom 04.11.2026“ */
    bearbeiten(id, was) {
        this.id = id;
        this.was = was;
        this.geaendert = false;
        this.#zeige('Änderung speichern', true, `${was} bearbeiten`);
        // Das Formular steht über der Liste und wäre nach dem Antippen oft außerhalb des Bildschirms
        if (this.h1) {
            window.scrollTo({ top: 0, behavior: scrollen() });
            this.h1.focus({ preventScroll: true });
        } else {
            this.form.scrollIntoView({ block: 'center', behavior: scrollen() });
        }
    }

    leeren() {
        this.id = null;
        this.geaendert = false;
        this.#zeige(this.speichernText, false, this.titel);
    }

    #zeige(speichern, bearbeitet, titel) {
        const { elements } = this.form;
        elements.speichern.textContent = speichern;
        elements.neu.hidden = !bearbeitet;
        elements.loeschen.hidden = !bearbeitet;
        if (this.h1) this.h1.textContent = titel;
    }
}

// =====================================================================
// Listen
// =====================================================================

/** Wie viele Zeilen eine Liste zeigt, bevor „Alle anzeigen“ kommt; merkt sich aufgeklappte Listen. */
const ZEILEN = 15;
const aufgeklappt = new WeakSet();

/**
 * Einträge als Zeilen wie im Fahrtenbuch. Anders als eine Tabelle passt das aufs Handy und geht mit der Tastatur.
 *
 * @param zeile     e => ({ symbol, wann, was, neben, wert }); nur symbol und was sind Pflicht
 * @param beiKlick  macht jede Zeile zum Knopf
 * @param gruppe    e => Überschrift; aufeinanderfolgende Einträge mit gleicher Überschrift gehören zusammen
 * @param summe     (Einträge der Gruppe) => Text rechts neben der Überschrift
 */
function listeFuellen(ziel, eintraege, { zeile, beiKlick = null, gewaehlt = null, gruppe = null, summe = null, leer }) {
    ziel.replaceChildren();
    if (eintraege.length === 0) {
        ziel.innerHTML = `<li class="leer">${fmt.html(leer)}</li>`;
        return;
    }
    const alle = aufgeklappt.has(ziel) || eintraege.length <= ZEILEN + 3; // wegen drei Zeilen lohnt kein Knopf
    let letzte = null;
    for (const e of alle ? eintraege : eintraege.slice(0, ZEILEN)) {
        const g = gruppe?.(e) ?? null;
        if (g !== null && g !== letzte) {
            letzte = g;
            const kopf = document.createElement('li');
            kopf.className = 'gruppe';
            kopf.innerHTML = `<strong>${fmt.html(g)}</strong><span>${fmt.html(summe(eintraege.filter(x => gruppe(x) === g)))}</span>`;
            ziel.append(kopf);
        }
        const { symbol: bild, wann, was, neben, wert, knopf } = zeile(e);
        const li = document.createElement('li');
        const inhalt = document.createElement(beiKlick ? 'button' : 'div');
        inhalt.className = 'eintragszeile';
        inhalt.innerHTML = bild + [['wann', wann], ['was', was], ['neben', neben], ['wert', wert]]
            .filter(([, text]) => text).map(([art, text]) => `<span class="${art}">${fmt.html(text)}</span>`).join('');
        if (knopf) inhalt.append(knopf);
        if (beiKlick) {
            inhalt.type = 'button';
            inhalt.classList.toggle('gewaehlt', e.id === gewaehlt);
            inhalt.addEventListener('click', () => beiKlick(e));
        }
        li.append(inhalt);
        ziel.append(li);
    }
    if (!alle) {
        const li = document.createElement('li');
        li.className = 'mehr';
        li.innerHTML = `<button type="button">Alle ${eintraege.length} anzeigen</button>`;
        li.firstChild.addEventListener('click', () => {
            aufgeklappt.add(ziel);
            listeFuellen(ziel, eintraege, { zeile, beiKlick, gewaehlt, gruppe, summe, leer });
        });
        ziel.append(li);
    }
}

function auswahlMarkieren(liste, zeile = null) {
    $$('.gewaehlt', liste).forEach(z => z.classList.remove('gewaehlt'));
    zeile?.classList.add('gewaehlt');
}

const fahrtZeile = f => {
    const auto = f.verkehrsmittel === 'AUTO';
    return {
        symbol: symbol(auto ? 'auto' : 'zug', auto ? 'Auto' : 'Zug'),
        wann: fmt.tag(f.datum),
        was: f.notiz || (auto ? 'Autofahrt' : 'Zugfahrt'),
        neben: [f.privat && 'privat', f.kmStand > 0 && `Tacho ${fmt.zahl(f.kmStand, 0)}`].filter(Boolean).join(', '),
        wert: f.km > 0 ? fmt.km(f.km) : '',
    };
};

const belegZeile = b => ({
    symbol: symbol('tank', 'Getankt'),
    wann: fmt.tag(b.datum),
    was: `${fmt.zahl(b.liter, 2)} l ${b.vollgetankt ? 'vollgetankt' : 'getankt'}`,
    neben: `${fmt.zahl(b.betragEur / b.liter, 3)} €/l, Tacho ${fmt.zahl(b.kmStand, 0)}`,
    wert: fmt.euro(b.betragEur),
});

function tabelleFuellen(tabelle, eintraege, zellen) {
    const spalten = $$('thead th', tabelle).length;
    $('tbody', tabelle).innerHTML = eintraege.length === 0
        ? `<tr><td class="leer" colspan="${spalten}">Noch keine Einträge</td></tr>`
        : eintraege.map(e => `<tr>${zellen(e).map(z => `<td>${fmt.html(z)}</td>`).join('')}</tr>`).join('');
}

// =====================================================================
// Navigation
// =====================================================================

/** Jede Ansicht: aktualisieren(neu) – neu ist true beim Öffnen der Seite, false bei geänderten Daten. */
const ansichten = {};
let aktuelleAnsicht = null;

async function zeige(name) {
    aktuelleAnsicht = name;
    for (const k of $$('.nav-knopf')) {
        const aktiv = k.dataset.ansicht === name;
        k.classList.toggle('aktiv', aktiv);
        if (aktiv) k.setAttribute('aria-current', 'page'); else k.removeAttribute('aria-current');
        if (aktiv) document.title = `${k.textContent.trim()} | TachoSpar`;
    }
    $$('main > .seite').forEach(s => (s.hidden = s.id !== name));
    if (location.hash !== '#' + name) history.pushState(null, '', '#' + name);
    window.scrollTo(0, 0);
    await sicher(() => ansichten[name].aktualisieren(true));
}

// Zurück/Vor im Browser und geänderte Adresse (#fahrt …) wechseln die Ansicht
window.addEventListener('hashchange', () => {
    const name = location.hash.slice(1);
    if (repo && ansichten[name] && name !== aktuelleAnsicht) zeige(name);
});

/** Daten haben sich geändert (auch auf einem anderen Gerät): offene Seite neu zeichnen, mehrere Änderungen auf einmal. */
let neuZeichnen = 0;
function datenGeaendert() {
    clearTimeout(neuZeichnen);
    neuZeichnen = setTimeout(() => {
        if (repo && aktuelleAnsicht) sicher(() => ansichten[aktuelleAnsicht].aktualisieren(false));
    }, 60);
}

// =====================================================================
// Übersicht
// =====================================================================

const LETZTE_EINTRAEGE = 8;

/**
 * Wert als Spanne „von – bis“: `wert` wird für beide Rechnungen ausgewertet (Verbrauch aus Tankbelegen und
 * laut Bordcomputer). Ohne zweite Rechnung oder bei gleichem Ergebnis nur ein Wert. „€“ steht nur einmal am Ende.
 */
function spanne(wert, format, a, b) {
    if (!b) return format(wert(a));
    const x = wert(a), y = wert(b);
    const [klein, gross] = x <= y ? [x, y] : [y, x];
    return format(klein) === format(gross) ? format(klein) : `${format(klein).replace(/\s*€$/, '')}\u00a0–\u00a0${format(gross)}`;
}

/** Die zwei Monatsauswertungen für die Spanne, oder nur die normale, wenn es keine Spanne gibt. */
function auswertungen(rechner, sp, monat) {
    return sp ? [sp.belege.auswerten(monat), sp.bordcomputer.auswerten(monat)] : [rechner.auswerten(monat), null];
}

function vorherigerMonat(monat) {
    const [j, m] = monat.split('-').map(Number);
    return m === 1 ? `${j - 1}-12` : `${j}-${String(m - 1).padStart(2, '0')}`;
}

{
    const fahrbahn = strasse($('#ue-strasse'));
    let monat = aktuellerMonat();
    let ersterMonat = monat;
    /** Zuletzt gezeigte Werte: Von dort aus bewegen sich Tachonadel und Zählwerk weiter. */
    let nadelStand = 0, zaehlerStand = 0;

    const blaettern = ziel => {
        monat = ziel;
        sicher(() => ansichten.uebersicht.aktualisieren(false));
    };
    $('#ue-zurueck').addEventListener('click', () => blaettern(vorherigerMonat(monat)));
    $('#ue-vor').addEventListener('click', () => blaettern(naechsterMonat(monat)));

    ansichten.uebersicht = {
        async aktualisieren(neu) {
            if (neu) {
                monat = aktuellerMonat();
                nadelStand = 0;
                zaehlerStand = 0;
                fahrbahn.fahren();
            }
            const [belege, fahrten, preise, einst] = await Promise.all([
                repo.alleTankbelege(), repo.alleFahrten(), repo.alleTicketpreise(), repo.ladeEinstellungen()]);
            const rechner = new Kostenrechner(belege, fahrten, preise, einst);
            const [a, b] = auswertungen(rechner, kostenspanne(belege, fahrten, preise, einst), monat);
            const m = rechner.auswerten(monat);
            const vergangen = monat < aktuellerMonat();

            // Monat wählen: vom ersten Eintrag bis heute
            ersterMonat = [...belege, ...fahrten].reduce((frueh, e) => (monatVon(e.datum) < frueh ? monatVon(e.datum) : frueh), aktuellerMonat());
            $('#uebersicht-titel').textContent = fmt.monat(monat);
            $('#ue-zurueck').disabled = monat <= ersterMonat;
            $('#ue-vor').disabled = !vergangen;

            let hinweis = '';
            if (!m.autokostenBekannt && m.gesamtFahrten() > 0) {
                hinweis = autokostenUnbekanntHinweis(rechner);
            } else if (einst.standardstreckeKm === 0 && m.zugFahrten > 0) {
                hinweis = STRECKE_FEHLT;
            }
            $('#uebersicht-hinweis').textContent = hinweis;

            tafelAnzeigen(m, a, b);
            const hinweise = [];
            if (m.privatAutoFahrten > 0 && m.autokostenBekannt) {
                hinweise.push(`${m.privatAutoFahrten === 1 ? 'Dazu kommt' : 'Dazu kommen'} ${anzahl(m.privatAutoFahrten, 'private Autofahrt', 'private Autofahrten')} `
                    + `für ${spanne(x => x.privatAutokosten, fmt.euro, a, b)}.`);
            }
            if (b && m.autoFahrten > 0) hinweise.push('Es sind zwei Beträge, weil Tankbelege und Bordcomputer nicht denselben Verbrauch ergeben.');
            $('#ue-kosten-hinweis').textContent = hinweise.join(' ');

            nadelStand = vergleichAnzeigen(a, b, vergangen, nadelStand);
            anteilAnzeigen(m);

            // Kilometerstand: nur der zuletzt eingetippte Stand – eine Hochrechnung aus Strecken wäre ungenau
            const bisEnde = e => e.datum <= monatsende(monat);
            const stand = aktuellerKmStand(fahrten.filter(bisEnde), belege.filter(bisEnde));
            if (!stand) {
                $('#ue-kmstand').textContent = '–';
                $('#ue-kmstand-detail').textContent = 'Trag ihn bei einer Autofahrt oder beim Tanken ein.';
            } else {
                kilometerzaehler($('#ue-kmstand'), stand.kmStand, zaehlerStand);
                zaehlerStand = stand.kmStand;
                const danach = fahrten.filter(f => bisEnde(f) && f.verkehrsmittel === 'AUTO' && !(f.kmStand > 0) && f.datum > stand.datum).length;
                $('#ue-kmstand-detail').textContent = `Stand vom ${fmt.datum(stand.datum)} (${stand.quelle})` + (danach > 0
                    ? `. Seitdem ${anzahl(danach, 'Autofahrt', 'Autofahrten')} ohne km-Stand. Trag bei der nächsten Fahrt den Tacho ein.` : '');
            }

            // Letzte Einträge; Antippen öffnet sie zum Bearbeiten
            const eintraege = [
                ...belege.map(x => ({ ...x, seite: 'tankbeleg', sort: x.kmStand })),
                ...fahrten.map(x => ({ ...x, seite: 'fahrt', sort: x.erstellt ?? 0 })),
            ].filter(e => !vergangen || monatVon(e.datum) === monat)
                .sort((x, y) => y.datum.localeCompare(x.datum) || y.sort - x.sort).slice(0, LETZTE_EINTRAEGE);
            $('#ue-letzte-titel').textContent = vergangen ? `Letzte Einträge im ${fmt.monat(monat).split(' ')[0]}` : 'Letzte Einträge';
            listeFuellen($('#ue-letzte'), eintraege, {
                zeile: e => (e.seite === 'fahrt' ? fahrtZeile(e) : belegZeile(e)),
                beiKlick: async e => {
                    await zeige(e.seite);
                    ansichten[e.seite].oeffnen(e.id);
                },
                leer: vergangen ? 'Keine Einträge in diesem Monat.' : 'Noch nichts eingetragen.',
            });
        },
    };
}

/** Entfernungstafel wie an der Autobahn, nur mit Euro statt Kilometern. */
function tafelAnzeigen(m, a, b) {
    const zeile = (name, fahrten, betrag, art = '') =>
        `<div class="${art}"><dt>${name}${fahrten ? `<small>${fahrten}</small>` : ''}</dt><dd>${betrag}</dd></div>`;
    const mitKm = (text, km) => (km > 0 ? `${text}, ${fmt.km(km)}` : text);
    const mitAuto = wert => (m.autoFahrten > 0 && !m.autokostenBekannt ? '–' : spanne(wert, fmt.euro, a, b));
    $('#ue-tafel').innerHTML = '<dl>'
        + zeile('Auto', mitKm(anzahl(m.autoFahrten, 'Fahrt', 'Fahrten'), m.autoKm), mitAuto(x => x.autokosten))
        + zeile('Ticket', mitKm(anzahl(m.zugFahrten, 'Zugfahrt', 'Zugfahrten'), m.zugKmGesamt()), fmt.euro(m.ticketpreis))
        + zeile('Pendeln', '', mitAuto(x => x.gesamtkosten()), 'summe') + '</dl>';
}

function anteilAnzeigen(m) {
    const privat = m.privatFahrten() > 0 ? ` ${anzahl(m.privatFahrten(), 'private Fahrt', 'private Fahrten')} nicht mitgezählt.` : '';
    const alle = m.gesamtFahrten();
    $('#ue-anteil').textContent = alle === 0 ? '–' : fmt.prozent(1 - m.anteilAutoFahrten());
    $('#ue-anteil-detail').textContent = (alle === 0 ? 'Keine Pendelfahrten in diesem Monat.' : `${m.zugFahrten} von ${anzahl(alle, 'Pendelfahrt', 'Pendelfahrten')}.`) + privat;
}

/**
 * Ticket läuft sowieso: Zug ist immer am günstigsten, also zeigen wir, was das Auto extra gekostet hat.
 * Kündbares Ticket: Tacho mit den Zugfahrten und ab wann es sich lohnt, gemessen an den Fahrten, die sonst
 * Autofahrten gewesen wären.
 * @returns neuer Stand der Tachonadel
 */
function vergleichAnzeigen(m, m2, vergangen, nadelStand) {
    const setze = (titel, wert, detail, gut = false) => {
        $('#ue-vergleich-titel').textContent = titel;
        $('#ue-vergleich').textContent = wert;
        $('#ue-vergleich').classList.toggle('gut', gut);
        $('#ue-vergleich-detail').textContent = detail;
        $('#ue-tacho').replaceChildren();
    };
    const euro = wert => spanne(wert, fmt.euro, m, m2);
    if (m.ticketLaeuftSowieso) {
        const titel = 'Mehrkosten durch das Auto';
        if (m.autoFahrten === 0) setze(titel, fmt.euro(0), 'Alle Pendelfahrten mit dem Ticket.', true);
        else if (!m.autokostenBekannt) setze(titel, '–', 'Die Autokosten sind noch unbekannt.');
        else setze(titel, euro(x => x.autokosten), `Sprit für ${anzahl(m.autoFahrten, 'Autofahrt', 'Autofahrten')}. Mit dem Zug wäre das im Ticket enthalten.`);
        return 0;
    }
    const titel = vergangen ? 'Hat sich das Ticket gelohnt?' : 'Lohnt sich das Ticket?';
    // Mit Spanne: höherer Verbrauch → teurere Autofahrt → Ticket lohnt sich schon früher
    const grenzen = [m, m2].filter(Boolean).map(x => x.zugfahrtenBisTicketSichLohnt());
    if (m.ticketpreis === 0) {
        setze(titel, 'Kein Ticket', 'Für diesen Monat ist kein Ticketpreis eingetragen.');
        return 0;
    }
    if (grenzen.includes(null)) {
        setze(titel, '–', 'Dafür braucht die App deine Pendelstrecke und die Autokosten pro km.');
        return 0;
    }
    const ab = Math.min(...grenzen), sicherAb = Math.max(...grenzen), zug = m.zugFahrten;
    const vonBis = (x, y) => (x === y ? String(x) : `${x}–${y}`);
    const autofahrt = `Eine Autofahrt kostet ${euro(x => x.autokostenProPendelfahrt)}.`;
    if (zug >= sicherAb) {
        setze(titel, vergangen ? 'Ja, hat sich gelohnt' : 'Ja, lohnt sich',
            `${anzahl(zug, 'Zugfahrt spart', 'Zugfahrten sparen')} ${euro(x => x.durchZugGespart())} Sprit, das Ticket kostet ${fmt.euro(m.ticketpreis)}.`, true);
    } else if (zug >= ab) {
        setze(titel, 'Wahrscheinlich ja', `Beim höheren Verbrauch lohnt es sich schon, beim niedrigeren erst ab ${sicherAb} Zugfahrten. ${autofahrt}`);
    } else if (vergangen) {
        setze(titel, 'Diesmal nicht', `Es fehlten ${vonBis(ab - zug, sicherAb - zug)} ${sicherAb - zug === 1 ? 'Zugfahrt' : 'Zugfahrten'}. ${autofahrt}`);
    } else {
        setze(titel, `Noch ${vonBis(ab - zug, sicherAb - zug)} ${sicherAb - zug === 1 ? 'Zugfahrt' : 'Zugfahrten'}`,
            `Ab ${vonBis(ab, sicherAb)} Zugfahrten im Monat ist das Ticket günstiger als das Auto. ${autofahrt}`);
    }
    tacho($('#ue-tacho'), { wert: zug, ab, sicherAb, von: nadelStand });
    return zug;
}

const STRECKE_FEHLT = 'In den Einstellungen fehlt deine übliche Pendelstrecke. Ohne sie zählen Zugfahrten bei „nur Auto“ mit 0 km.';

/** Was fehlt, damit Autokosten pro km berechnet werden können. */
function autokostenUnbekanntHinweis(rechner) {
    if (rechner.grundlage === Grundlage.BORDCOMPUTER) {
        return 'Für die Autokosten fehlt noch ein Spritpreis. Trag einen Tankbeleg ein oder gib den Preis in den Einstellungen an.';
    }
    return 'Die Autokosten sind noch unbekannt. Die App braucht dafür den Verbrauch laut Bordcomputer (in den Einstellungen) oder zwei Tankbelege.';
}

// =====================================================================
// Fahrt
// =====================================================================

/** Wird vom Routen- und Bahnrechner aufgerufen, um km und Notiz zu übernehmen. */
let fahrtUebernehmen;

{
    const form = $('#fahrt-form');
    const liste = $('#fahrt-liste');
    const bearbeitung = new Bearbeitung(form, 'Fahrt speichern', $('#fahrt h1'));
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
            info.textContent = 'Einen früheren km-Stand gibt es noch nicht. Trag die Strecke diesmal selbst ein, ab der nächsten Fahrt rechnet die App.';
            return;
        }
        const { start, seitStart, km } = r;
        const seit = `${start.quelle === 'Fahrt' ? 'der Fahrt' : 'dem Tankbeleg'} vom ${fmt.datum(start.datum)} (${fmt.zahl(start.kmStand, 0)})`;
        if (seitStart <= 0) {
            info.textContent = `Das ist weniger als bei ${seit}. Vertippt?`;
            info.classList.add('warnung');
            return;
        }
        if (km <= 0) {
            info.textContent = `Seit ${seit} sind es laut Tacho ${fmt.km(seitStart)}, deine ${anzahl(start.ohneKmStand, 'Fahrt', 'Fahrten')} `
                + `dazwischen haben aber schon ${fmt.km(start.kmOhneStand)}. Bitte prüf den km-Stand.`;
            info.classList.add('warnung');
            return;
        }
        if (fuellen) form.elements.km.value = fmt.eingabe(km, Number.isInteger(km) ? 0 : 1);
        info.textContent = start.ohneKmStand === 0
            ? `= ${fmt.km(km)} seit ${seit}`
            : `= ${fmt.km(km)}: laut Tacho ${fmt.km(seitStart)} seit ${seit}, `
              + `davon ${fmt.km(start.kmOhneStand)} schon in ${anzahl(start.ohneKmStand, 'Fahrt', 'Fahrten')} ohne km-Stand eingetragen`;
    };

    form.elements.kmStand.addEventListener('input', () => kmStandAuswerten());
    form.elements.datum.addEventListener('input', () => kmStandAuswerten());

    /** Auto: km Pflicht (Pendelstrecke vorausgefüllt). Zug: Bahn-km optional, nur für die Auswertung. */
    const verkehrsmittelAnzeigen = () => {
        const istAuto = verkehrsmittel() === 'AUTO';
        $('#fahrt-kmstand-zeile').hidden = !istAuto;
        $('#fahrt-km-label').textContent = istAuto ? 'Strecke (km)' : 'Bahn-km (optional)';
        form.elements.km.placeholder = istAuto ? 'Strecke in km' : 'leer lassen = unbekannt';
        $('#route-oeffnen').hidden = !istAuto;
        $('#bahn-oeffnen').hidden = istAuto;
    };

    /** Auto: übliche Pendelstrecke. Zug: Bahn-km der letzten Pendel-Zugfahrt mit km (meist dieselbe Strecke), sonst leer. */
    const kmVorbelegen = () => {
        if (verkehrsmittel() === 'ZUG') {
            const letzte = fahrten.find(f => f.verkehrsmittel === 'ZUG' && !f.privat && f.km > 0)?.km ?? 0;
            form.elements.km.value = letzte > 0 ? fmt.eingabe(letzte, Number.isInteger(letzte) ? 0 : 1) : '';
            return;
        }
        const standard = einst?.standardstreckeKm ?? 0;
        form.elements.km.value = standard > 0 ? fmt.eingabe(standard, Number.isInteger(standard) ? 0 : 1) : '';
    };

    const notizMarkieren = () => $$('#notiz-wahl button')
        .forEach(k => k.classList.toggle('aktiv', k.textContent === form.elements.notiz.value.trim()));

    const leeren = () => {
        bearbeitung.leeren();
        datumSetzen(form.elements.datum, heute());
        kmVorbelegen();
        form.elements.kmStand.value = '';
        kmStandAuswerten();
        form.elements.notiz.value = '';
        notizMarkieren();
        form.elements.privat.checked = false; // die meisten Fahrten sind Pendelfahrten
        auswahlMarkieren(liste);
    };

    const bearbeiten = f => {
        bearbeitung.bearbeiten(f.id, `Fahrt vom ${fmt.datum(f.datum)}`);
        bearbeitung.erstellt = f.erstellt;
        datumSetzen(form.elements.datum, f.datum);
        form.elements.verkehrsmittel.value = f.verkehrsmittel;
        verkehrsmittelAnzeigen();
        form.elements.km.value = f.km > 0 ? fmt.eingabe(f.km, Number.isInteger(f.km) ? 0 : 1) : '';
        form.elements.kmStand.value = f.kmStand > 0 ? String(f.kmStand) : '';
        kmStandAuswerten(false);
        form.elements.notiz.value = f.notiz;
        notizMarkieren();
        form.elements.privat.checked = f.privat;
        listeZeigen();
    };

    const listeZeigen = () => listeFuellen(liste, fahrten, {
        zeile: fahrtZeile,
        beiKlick: bearbeiten,
        gewaehlt: bearbeitung.id,
        gruppe: f => fmt.monat(monatVon(f.datum)),
        summe: gruppe => {
            const auto = gruppe.filter(f => f.verkehrsmittel === 'AUTO');
            return `${auto.length}× Auto, ${gruppe.length - auto.length}× Zug, ${fmt.km(Math.round(gruppe.reduce((s, f) => s + f.km, 0)))}`;
        },
        leer: 'Noch keine Fahrten eingetragen.',
    });

    $$('input[name=verkehrsmittel]', form).forEach(r => r.addEventListener('change', () => {
        verkehrsmittelAnzeigen();
        kmVorbelegen();
        kmStandAuswerten();
    }));

    // Häufige Notizen antippen statt tippen; nochmal antippen nimmt sie wieder heraus
    $('#notiz-wahl').addEventListener('click', e => {
        const knopf = e.target.closest('button');
        if (!knopf) return;
        form.elements.notiz.value = knopf.classList.contains('aktiv') ? '' : knopf.textContent;
        form.elements.notiz.dispatchEvent(new Event('input', { bubbles: true }));
    });
    form.elements.notiz.addEventListener('input', notizMarkieren);

    beimAbsenden(form, async () => {
        const vm = verkehrsmittel();
        const kmStand = form.elements.kmStand.value;
        const neu = fahrt({
            id: bearbeitung.id,
            datum: fmt.datumLesen(form.elements.datum.value),
            verkehrsmittel: vm,
            km: vm === 'ZUG' ? fmt.optionaleZahlLesen(form.elements.km.value, 'Bahn-km') : fmt.zahlLesen(form.elements.km.value, 'Strecke'),
            kmStand: vm === 'AUTO' && kmStand.trim() ? fmt.ganzzahlLesen(kmStand, 'km-Stand') : null,
            notiz: form.elements.notiz.value,
            privat: form.elements.privat.checked,
            erstellt: bearbeitung.id !== null ? bearbeitung.erstellt : undefined,
        });
        await repo.speichereFahrt(neu);
        kurzmeldung(bearbeitung.id === null ? 'Fahrt gespeichert' : 'Änderung gespeichert');
        bearbeitung.leeren();
        await ansichten.fahrt.aktualisieren(false);
        leeren(); // Verkehrsmittel bleibt für die nächste Eingabe stehen
    });

    form.elements.neu.addEventListener('click', leeren);
    form.elements.loeschen.addEventListener('click', () => sicher(async () => {
        if (bearbeitung.id === null || !await loeschenBestaetigen(`${bearbeitung.was} wirklich löschen?`)) return;
        await repo.loescheFahrt(bearbeitung.id);
        kurzmeldung('Fahrt gelöscht');
        bearbeitung.leeren();
        await ansichten.fahrt.aktualisieren(false);
        leeren();
    }));

    $('#route-oeffnen').addEventListener('click', () => routenrechner.oeffnen());
    $('#bahn-oeffnen').addEventListener('click', () => bahnrechner.oeffnen());

    fahrtUebernehmen = (km, beschreibung) => {
        form.elements.km.value = fmt.eingabe(km, 1);
        // Route als Notiz übernehmen, aber nichts überschreiben, was schon drinsteht
        if (!form.elements.notiz.value.trim()) form.elements.notiz.value = beschreibung;
        bearbeitung.geaendert = true;
    };

    ansichten.fahrt = {
        async aktualisieren() {
            [fahrten, belege, einst] = await Promise.all([repo.alleFahrten(), repo.alleTankbelege(), repo.ladeEinstellungen()]);
            verkehrsmittelAnzeigen();
            // Leeres Formular frisch vorbelegen (auch das Datum, falls die App über Nacht offen war); Getipptes bleibt
            if (bearbeitung.id === null && !bearbeitung.geaendert) {
                datumSetzen(form.elements.datum, heute());
                kmVorbelegen();
            }
            kmStandAuswerten(false);
            listeZeigen();

            // Bisherige Notizen als Vorschläge, die häufigsten zuerst; die kurzen davon zum Antippen
            const haeufigkeit = new Map();
            for (const f of fahrten) if (f.notiz) haeufigkeit.set(f.notiz, (haeufigkeit.get(f.notiz) ?? 0) + 1);
            const notizen = [...haeufigkeit].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]));
            $('#notiz-vorschlaege').innerHTML = notizen.map(([n]) => `<option value="${fmt.html(n)}">`).join('');
            $('#notiz-wahl').innerHTML = notizen.filter(([n, wieOft]) => wieOft >= 2 && n.length <= 24).slice(0, 4)
                .map(([n]) => `<button type="button">${fmt.html(n)}</button>`).join('');
            notizMarkieren();
        },
        oeffnen(id) {
            const f = fahrten.find(x => x.id === id);
            if (f) bearbeiten(f);
        },
    };
}

// =====================================================================
// Tankbeleg
// =====================================================================

{
    const form = $('#beleg-form');
    const liste = $('#beleg-liste');
    const bearbeitung = new Bearbeitung(form, 'Beleg speichern', $('#tankbeleg h1'));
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
        auswahlMarkieren(liste);
    };

    const bearbeiten = b => {
        bearbeitung.bearbeiten(b.id, `Tankbeleg vom ${fmt.datum(b.datum)}`);
        datumSetzen(form.elements.datum, b.datum);
        form.elements.betrag.value = fmt.eingabe(b.betragEur, 2);
        form.elements.liter.value = fmt.eingabe(b.liter, 2);
        form.elements.kmStand.value = String(b.kmStand);
        form.elements.vollgetankt.checked = b.vollgetankt;
        literpreisAnzeigen();
        listeZeigen();
    };

    const listeZeigen = () => listeFuellen(liste, belege, {
        zeile: belegZeile,
        beiKlick: bearbeiten,
        gewaehlt: bearbeitung.id,
        leer: 'Noch keine Tankbelege eingetragen.',
    });

    beimAbsenden(form, async () => {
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
        if (warnung && !await frage({ titel: 'Stimmt der km-Stand?', text: warnung, ja: 'So speichern', nein: 'Korrigieren' })) {
            form.elements.kmStand.focus();
            return;
        }
        await repo.speichereTankbeleg(b);
        kurzmeldung(bearbeitung.id === null ? 'Tankbeleg gespeichert' : 'Änderung gespeichert');
        leeren();
        await ansichten.tankbeleg.aktualisieren();
    });

    form.elements.neu.addEventListener('click', leeren);
    form.elements.loeschen.addEventListener('click', () => sicher(async () => {
        if (bearbeitung.id === null || !await loeschenBestaetigen(`${bearbeitung.was} wirklich löschen?`)) return;
        await repo.loescheTankbeleg(bearbeitung.id);
        kurzmeldung('Tankbeleg gelöscht');
        leeren();
        await ansichten.tankbeleg.aktualisieren();
    }));

    ansichten.tankbeleg = {
        async aktualisieren() {
            belege = await repo.alleTankbelege();
            if (bearbeitung.id === null && !bearbeitung.geaendert) datumSetzen(form.elements.datum, heute());
            listeZeigen();
        },
        oeffnen(id) {
            const b = belege.find(x => x.id === id);
            if (b) bearbeiten(b);
        },
    };
}

// =====================================================================
// Auswertung
// =====================================================================

const MONATE_IM_DIAGRAMM = 12;

{
    const diagramm = kostendiagramm($('#aw-diagramm'));
    let mitPrivat = localStorage.getItem('pendler:auswertungMitPrivat') === 'ja';

    const umschalterAnzeigen = () => $$('#auswertung .umschalter button').forEach(k => {
        const aktiv = (k.dataset.privat === 'ja') === mitPrivat;
        k.classList.toggle('aktiv', aktiv);
        k.setAttribute('aria-pressed', aktiv);
    });

    $$('#auswertung .umschalter button').forEach(k => k.addEventListener('click', () => {
        mitPrivat = k.dataset.privat === 'ja';
        localStorage.setItem('pendler:auswertungMitPrivat', mitPrivat ? 'ja' : 'nein');
        sicher(() => ansichten.auswertung.aktualisieren());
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
        return teile.join(', ');
    };

    /** Karten „Autokosten pro km“ und „Verbrauch“; mit Spanne von Tankbelegen bis Bordcomputer. */
    function verbrauchAnzeigen(r, sp, proKm) {
        const vonBis = (x, y, format) => `${format(Math.min(x, y))} – ${format(Math.max(x, y))}`;
        if (sp && proKm !== null) {
            $('#aw-pro-km').textContent = vonBis(sp.belege.autokostenProKm(), sp.bordcomputer.autokostenProKm(), w => fmt.zahl(w, 3)) + ' €/km';
            $('#aw-pro-km-detail').textContent = 'Je nachdem, welcher Verbrauch stimmt.';
            $('#aw-verbrauch').textContent = vonBis(sp.belege.verbrauch, sp.bordcomputer.verbrauch, w => fmt.zahl(w, 1)) + ' l/100 km';
            $('#aw-verbrauch-detail').textContent = `${fmt.zahl(sp.belege.verbrauch, 1)} l aus deinen Tankbelegen`
                + (r.verbrauchAusBelegenExakt ? '' : ' (geschätzt)') + `, ${fmt.zahl(sp.bordcomputer.verbrauch, 1)} l laut Bordcomputer.`;
            return;
        }
        const lPro100 = r.verbrauchLiterPro100Km();
        $('#aw-pro-km').textContent = proKm !== null ? fmt.euroProKm(proKm) : '–';
        $('#aw-pro-km-detail').textContent = proKm !== null ? 'Verbrauch mal aktueller Spritpreis.' : '';
        $('#aw-verbrauch').textContent = lPro100 !== null ? fmt.zahl(lPro100, 1) + ' l/100 km' : '–';
        $('#aw-verbrauch-detail').textContent = {
            [Grundlage.VOLLTANKUNGEN]: 'Genau, von Volltankung zu Volltankung.',
            [Grundlage.BORDCOMPUTER]: 'Laut Bordcomputer. Ab zwei Volltankungen rechnet die App genau.',
            [Grundlage.SCHAETZUNG]: 'Geschätzt. Ab zwei Volltankungen rechnet die App genau.',
            [Grundlage.UNBEKANNT]: '',
        }[r.grundlage];
    }

    /** Karte „Ticket pro Zugfahrt“ für den laufenden Monat. */
    function ticketAnzeigen(a, a2, proKm) {
        const autofahrt = Number.isNaN(a.autokostenProPendelfahrt) ? ''
            : ` Eine Autofahrt kostet ${spanne(x => x.autokostenProPendelfahrt, fmt.euro, a, a2)}.`;
        const zugfahrten = a.zugFahrtenGesamt(mitPrivat);
        if (zugfahrten === 0) {
            $('#aw-ticket').textContent = '–';
            $('#aw-ticket-detail').textContent = `Noch keine ${mitPrivat ? 'Zugfahrt' : 'Pendel-Zugfahrt'} in diesem Monat.${autofahrt}`;
            return;
        }
        $('#aw-ticket').textContent = fmt.euro(a.ticketProZugfahrt(mitPrivat));
        const privat = mitPrivat && a.privatZugFahrten > 0 ? ` (davon ${a.privatZugFahrten} privat)` : '';
        // Ticket pro Bahn-km nur, wenn bei allen Zugfahrten km eingetragen sind – sonst wäre der Wert zu hoch
        const proBahnKm = a.zugKmVollstaendig(mitPrivat) && !Number.isNaN(a.ticketProZugKm(mitPrivat))
            ? ` Das sind ${fmt.euroProKm(a.ticketProZugKm(mitPrivat))}${proKm !== null ? `, beim Auto ${$('#aw-pro-km').textContent}` : ''}.` : '';
        $('#aw-ticket-detail').textContent = `${fmt.euro(a.ticketpreis)} für ${anzahl(zugfahrten, 'Fahrt', 'Fahrten')}${privat}.${proBahnKm}${autofahrt}`;
    }

    ansichten.auswertung = {
        async aktualisieren() {
            umschalterAnzeigen();
            const [belege, fahrten, preise, einst] = await Promise.all([
                repo.alleTankbelege(), repo.alleFahrten(), repo.alleTicketpreise(), repo.ladeEinstellungen()]);
            const r = new Kostenrechner(belege, fahrten, preise, einst);
            const sp = kostenspanne(belege, fahrten, preise, einst);
            const proKm = r.autokostenProKm();
            const standard = einst.standardstreckeKm;

            // Oben nur, was noch fehlt; wie gerechnet wird, steht aufklappbar darunter
            $('#aw-hinweis').textContent = fahrten.length === 0 ? '' : proKm === null ? autokostenUnbekanntHinweis(r) : standard === 0 ? STRECKE_FEHLT : '';
            $('#aw-erklaerung').textContent = (mitPrivat
                ? 'Private Autofahrten zählen überall mit ihrem Sprit mit, auch bei „nur Zug“, denn mit dem Zug wären sie nicht gegangen. '
                + 'Private Zugfahrten senken den Ticketpreis pro Fahrt. '
                : 'Hier zählen nur Pendelfahrten. Privatfahrten stehen in der letzten Spalte der Tabelle. ')
                + `„Nur Auto“ rechnet jede Pendel-Zugfahrt mit deiner Pendelstrecke von ${fmt.km(standard)}`
                + (einst.ticketLaeuftSowieso ? ' und enthält das Ticket, weil du es sowieso hast.' : '. Das Ticket ist darin nicht enthalten, weil du es kündigen könntest.')
                + ' Jeder Monat rechnet mit dem Spritpreis von damals.'
                + (sp ? ' Bei den Autokosten stehen zwei Werte, einer mit dem Verbrauch aus deinen Tankbelegen und einer mit dem vom Bordcomputer.' : '');

            verbrauchAnzeigen(r, sp, proKm);
            ticketAnzeigen(...auswertungen(r, sp, aktuellerMonat()), proKm);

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
            diagramm.zeigen(paare.slice(-MONATE_IM_DIAGRAMM).map(([m, m2]) => {
                const w1 = werte(m), w2 = m2 ? werte(m2) : w1;
                return { monat: m.monat, werte: w1.map((w, k) => [Math.min(w, w2[k]), Math.max(w, w2[k])]) };
            }), !!sp);
        },
    };
}

// =====================================================================
// Einstellungen
// =====================================================================

{
    const preisForm = $('#preis-form');
    const preisListe = $('#preis-liste');
    const bearbeitung = new Bearbeitung(preisForm, 'Preis speichern');
    const allgemein = $('#allgemein-form');
    const sowieso = $('#ticket-sowieso');
    /** true, solange im Formular „Strecke und Auto“ etwas getippt, aber noch nicht gespeichert ist. */
    let allgemeinGeaendert = false;
    allgemein.addEventListener('input', () => (allgemeinGeaendert = true));

    const erstesDesMonats = () => heute().slice(0, 8) + '01';

    const preisLeeren = () => {
        bearbeitung.leeren();
        datumSetzen(preisForm.elements.gueltigAb, erstesDesMonats());
        preisForm.elements.preis.value = '';
        auswahlMarkieren(preisListe);
    };

    beimAbsenden(preisForm, async () => {
        const p = ticketpreis({
            id: bearbeitung.id,
            gueltigAb: fmt.datumLesen(preisForm.elements.gueltigAb.value, 'Gültig ab'),
            preisEur: fmt.zahlLesen(preisForm.elements.preis.value, 'Preis'),
        });
        await repo.speichereTicketpreis(p);
        kurzmeldung('Ticketpreis gespeichert');
        preisLeeren();
        await ansichten.einstellungen.aktualisieren();
    });
    preisForm.elements.neu.addEventListener('click', preisLeeren);
    preisForm.elements.loeschen.addEventListener('click', () => sicher(async () => {
        if (bearbeitung.id === null || !await loeschenBestaetigen('Diesen Ticketpreis wirklich löschen?')) return;
        await repo.loescheTicketpreis(bearbeitung.id);
        kurzmeldung('Ticketpreis gelöscht');
        preisLeeren();
        await ansichten.einstellungen.aktualisieren();
    }));

    sowieso.addEventListener('change', () => sicher(async () => {
        const e = await repo.ladeEinstellungen();
        await repo.speichereEinstellungen({ ...e, ticketLaeuftSowieso: sowieso.checked });
        kurzmeldung('Gespeichert');
    }));

    beimAbsenden(allgemein, async () => {
        await repo.speichereEinstellungen(neueEinstellungen({
            standardstreckeKm: fmt.zahlLesen(allgemein.elements.standardstrecke.value, 'Pendelstrecke'),
            fixkostenAutoEurMonat: fmt.optionaleZahlLesen(allgemein.elements.fixkosten.value, 'Fixkosten'),
            verbrauchBordcomputerL100: fmt.optionaleZahlLesen(allgemein.elements.bordcomputer.value, 'Verbrauch laut Bordcomputer'),
            spritpreisEurProLiter: fmt.optionaleZahlLesen(allgemein.elements.spritpreis.value, 'Spritpreis'),
            ticketLaeuftSowieso: sowieso.checked,
        }));
        allgemeinGeaendert = false;
        kurzmeldung('Einstellungen gespeichert');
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
        const text = await datei?.text();
        e.target.value = '';
        if (!datei) return;
        let daten;
        try {
            daten = JSON.parse(text);
        } catch {
            throw new Error(`„${datei.name}“ ist keine Sicherung von TachoSpar oder die Datei ist beschädigt.`);
        }
        if (!await frage({ titel: 'Sicherung einspielen?', ja: 'Einspielen', nein: 'Abbrechen',
            text: 'Vorhandene Einträge bleiben erhalten. Einträge, die auch in der Sicherung stehen, und die Einstellungen werden ersetzt.' })) return;
        const uebernommen = await repo.importieren(daten);
        allgemeinGeaendert = false;
        kurzmeldung(`${anzahl(uebernommen, 'Eintrag', 'Einträge')} eingespielt`);
        await ansichten.einstellungen.aktualisieren();
    }));

    ansichten.einstellungen = {
        async aktualisieren() {
            const [preise, orte, e] = await Promise.all([repo.alleTicketpreise(), repo.alleOrte(), repo.ladeEinstellungen()]);
            if (bearbeitung.id === null && !bearbeitung.geaendert) datumSetzen(preisForm.elements.gueltigAb, erstesDesMonats());
            listeFuellen(preisListe, preise, {
                zeile: p => ({ symbol: symbol('ticket', 'Ticketpreis'), was: `ab ${fmt.datum(p.gueltigAb)}`, wert: p.preisEur > 0 ? fmt.euro(p.preisEur) : 'kein Ticket' }),
                gewaehlt: bearbeitung.id,
                beiKlick: p => {
                    bearbeitung.bearbeiten(p.id, 'Ticketpreis');
                    datumSetzen(preisForm.elements.gueltigAb, p.gueltigAb);
                    preisForm.elements.preis.value = fmt.eingabe(p.preisEur, 2);
                    ansichten.einstellungen.aktualisieren();
                },
                leer: 'Noch kein Ticketpreis eingetragen.',
            });
            listeFuellen($('#orte-liste'), orte, {
                zeile: o => {
                    const knopf = document.createElement('button');
                    knopf.type = 'button';
                    knopf.className = 'gefahr klein';
                    knopf.textContent = 'Löschen';
                    knopf.addEventListener('click', () => sicher(async () => {
                        if (!await loeschenBestaetigen(`Den Ort „${o.name}“ wirklich löschen?`)) return;
                        await repo.loescheOrt(o.id);
                        kurzmeldung('Ort gelöscht');
                        await ansichten.einstellungen.aktualisieren();
                    }));
                    return { symbol: symbol('ort', 'Ort'), was: o.name, neben: o.adresse, knopf };
                },
                leer: 'Noch keine Orte gespeichert.',
            });

            sowieso.checked = e.ticketLaeuftSowieso;
            if (!allgemeinGeaendert) {
                const { standardstrecke, fixkosten, bordcomputer, spritpreis } = allgemein.elements;
                standardstrecke.value = e.standardstreckeKm > 0 ? fmt.eingabe(e.standardstreckeKm, Number.isInteger(e.standardstreckeKm) ? 0 : 1) : '';
                fixkosten.value = e.fixkostenAutoEurMonat > 0 ? fmt.eingabe(e.fixkostenAutoEurMonat, 2) : '';
                bordcomputer.value = e.verbrauchBordcomputerL100 > 0 ? fmt.eingabe(e.verbrauchBordcomputerL100, 1) : '';
                spritpreis.value = e.spritpreisEurProLiter > 0 ? fmt.eingabe(e.spritpreisEurProLiter, 3) : '';
            }
            $('#speicherort').textContent = repo.art === 'firebase'
                ? 'Deine Einträge liegen in der Cloud und sind nur mit deinem Konto sichtbar. Zusätzlich kannst du sie hier als Datei sichern.'
                : 'Deine Einträge liegen nur in diesem Browser. Lade ab und zu eine Sicherung herunter, damit nichts verloren geht.';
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
            <input list="orte-vorschlaege" autocomplete="off" aria-label="Station" placeholder="Adresse, Ort oder gespeicherter Ort">
            <button type="button" title="Diesen Ort speichern (z. B. als „Zuhause“)" aria-label="Diesen Ort speichern" disabled>★</button>
            <button type="button" title="Station entfernen" aria-label="Station entfernen">✕</button>
            <div class="treffer-zeile" hidden><select title="Gefundener Ort, du kannst einen anderen Treffer wählen"></select>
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
            status.textContent = `„${name}“ ist gespeichert. Ab jetzt reicht es, den Namen einzugeben.`;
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
                    w = { beschreibung: favorit.name + (favorit.adresse ? ', ' + favorit.adresse : ''),
                        koordinate: { lat: favorit.lat, lon: favorit.lon } };
                    l = [w];
                } else {
                    l = await dienste.sucheOrt(texte[i], vorige);
                    if (l.length === 0) throw new Error(`Für „${texte[i]}“ gibt es keinen Treffer. Versuch es genauer, z. B. mit Straße oder Ort.`);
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
                setzeBeschaeftigt(false, 'Du hast die Eingaben geändert. Bitte noch einmal berechnen.');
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
        if (l.length === 0) throw new Error(`Für „${text}“ gibt es keine Haltestelle. Versuch es z. B. mit „Landshut Hbf“.`);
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
                setzeBeschaeftigt(false, 'Du hast die Eingaben geändert. Bitte noch einmal berechnen.');
                return;
            }
            von.zeigen(lv, hv);
            nach.zeigen(ln, hn);
            strecke = s;
            $('#bahn-abschnitte').textContent = 'Verbindung: ' + s.abschnitte
                .map(a => `${a.linie} ${a.von} → ${a.nach} (${fmt.km(runden(a.km))})`).join(', dann ');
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
$('#laden-nochmal').addEventListener('click', () => location.reload());

/** Zeigt genau einen der drei Bereiche: Laden, Anmeldung oder App. */
function bereichZeigen(id) {
    for (const b of ['laden', 'anmeldung', 'app']) $('#' + b).hidden = b !== id;
}

function ladenAnzeigen(text, fehler = false) {
    bereichZeigen('laden');
    $('#laden').classList.toggle('steht', fehler);
    $('#laden-text').textContent = text;
    $('#laden-nochmal').hidden = !fehler;
}

function netzAnzeigen() {
    $('#offline').hidden = navigator.onLine || repo?.art !== 'firebase';
}
window.addEventListener('online', netzAnzeigen);
window.addEventListener('offline', netzAnzeigen);

async function appStarten(speicher, kontoText) {
    repo = speicher;
    $('#konto-text').textContent = kontoText;
    $('#konto-mail').textContent = kontoText;
    $('#konto-bereich').hidden = speicher.art !== 'firebase';
    netzAnzeigen();
    bereichZeigen('app');
    // Allererster Start, noch gar nichts eingetragen: zuerst zu den Einstellungen
    const [preise, fahrten, belege] = await Promise.all([repo.alleTicketpreise(), repo.alleFahrten(), repo.alleTankbelege()]);
    const gewuenscht = location.hash.slice(1);
    const leer = preise.length + fahrten.length + belege.length === 0;
    await zeige(leer ? 'einstellungen' : ansichten[gewuenscht] ? gewuenscht : 'uebersicht');
}

/** Firebase-Fehlercodes in verständliche Sätze übersetzen. */
function anmeldeFehler(e) {
    return {
        'auth/invalid-email': 'Die E-Mail-Adresse ist ungültig.',
        'auth/invalid-credential': 'E-Mail oder Passwort stimmt nicht.',
        'auth/wrong-password': 'E-Mail oder Passwort stimmt nicht.',
        'auth/user-not-found': 'E-Mail oder Passwort stimmt nicht.',
        'auth/email-already-in-use': 'Für diese E-Mail gibt es schon ein Konto. Melde dich damit an.',
        'auth/weak-password': 'Das Passwort braucht mindestens 6 Zeichen.',
        'auth/too-many-requests': 'Zu viele Versuche. Warte kurz.',
        'auth/network-request-failed': 'Hast du Internet?',
        'auth/admin-restricted-operation': 'Neue Konten sind hier gerade nicht möglich.',
        'auth/operation-not-allowed': 'Neue Konten sind hier gerade nicht möglich.',
        'auth/configuration-not-found': 'Die Anmeldung ist im Firebase-Projekt noch nicht eingerichtet.',
    }[e.code] ?? e.message;
}

const pause = ms => new Promise(r => setTimeout(r, ms));

async function firebaseStarten() {
    const basis = `https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}/`;
    const [{ initializeApp }, auth, fs] = await Promise.all([
        import(basis + 'firebase-app.js'), import(basis + 'firebase-auth.js'), import(basis + 'firebase-firestore.js')]);
    const app = initializeApp(firebaseConfig);
    const authInstanz = auth.getAuth(app);
    auth.useDeviceLanguage(authInstanz);
    // Kopie der Daten auf dem Gerät: startet schneller, und Einträge ohne Netz gehen nicht verloren
    const db = fs.initializeFirestore(app, {
        localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() }),
    });

    const form = $('#anmelde-form');
    const fehler = $('#anmelde-fehler');
    const fahrbahn = strasse($('#anmelde-strasse'));

    /** Knöpfe sperren, solange die Anfrage läuft, damit kein zweiter Klick dazwischenkommt. */
    async function anfrage(aktion, erfolg = '') {
        fehler.textContent = '';
        $$('button', form).forEach(k => (k.disabled = true));
        try {
            await aktion(form.elements.email.value.trim(), form.elements.passwort.value);
            fehler.textContent = erfolg;
        } catch (err) {
            fehler.textContent = anmeldeFehler(err);
        }
        $$('button', form).forEach(k => (k.disabled = false));
    }
    form.addEventListener('submit', e => {
        e.preventDefault();
        const neuesKonto = e.submitter?.dataset.aktion === 'registrieren';
        anfrage((email, passwort) => (neuesKonto ? auth.createUserWithEmailAndPassword : auth.signInWithEmailAndPassword)(authInstanz, email, passwort));
    });
    $('#passwort-vergessen').addEventListener('click', () => {
        if (!form.elements.email.value.trim()) {
            fehler.textContent = 'Bitte zuerst die E-Mail-Adresse eintragen.';
            return;
        }
        anfrage(email => auth.sendPasswordResetEmail(authInstanz, email), 'E-Mail zum Zurücksetzen ist unterwegs.');
    });

    async function abmelden() {
        // Einträge, die noch nicht hochgeladen sind, gingen mit der Kopie auf dem Gerät verloren
        const hochgeladen = await Promise.race([
            fs.waitForPendingWrites(db).then(() => true, () => true), pause(navigator.onLine ? 4000 : 400).then(() => false)]);
        if (!hochgeladen && !await frage({ titel: 'Trotzdem abmelden?', ja: 'Trotzdem abmelden', nein: 'Angemeldet bleiben',
            text: 'Einige Einträge sind noch nicht hochgeladen, weil die Internetverbindung fehlt. Beim Abmelden gehen sie verloren.' })) return;
        repo?.trennen();
        await auth.signOut(authInstanz);
        // Kopie löschen, damit auf einem geteilten Rechner nichts zurückbleibt; klappt nicht, solange ein zweiter Tab offen ist
        await fs.terminate(db);
        await fs.clearIndexedDbPersistence(db).catch(() => {});
        location.reload();
    }
    $$('[data-abmelden]').forEach(k => {
        k.hidden = false;
        k.addEventListener('click', () => sicher(abmelden));
    });

    let speicher = null;
    auth.onAuthStateChanged(authInstanz, async benutzer => {
        speicher?.trennen();
        repo = null;
        if (!benutzer) {
            form.elements.passwort.value = '';
            bereichZeigen('anmeldung');
            fahrbahn.fahren(5200, 20);
            return;
        }
        ladenAnzeigen('Deine Fahrten werden geladen …');
        const neu = speicher = new FirestoreSpeicher(fs, db, benutzer.uid);
        const abgemeldet = () => neu !== speicher || authInstanz.currentUser?.uid !== benutzer.uid;
        try {
            await neu.verbinden(datenGeaendert, e => abgemeldet() || sicher(() => { throw e; }));
        } catch (e) {
            if (abgemeldet()) return;
            console.error(e);
            neu.trennen();
            ladenAnzeigen(cloudFehler(e) ?? e.message, true);
            return;
        }
        if (!abgemeldet()) await appStarten(neu, benutzer.email ?? '');
    });
}

// Testmodus: index.html?lokal läuft mit Browser-Speicher statt Firebase – zum Ausprobieren,
// ohne die echten Daten in der Cloud anzufassen
const testmodus = new URLSearchParams(location.search).has('lokal');

if (firebaseConfig.apiKey && !testmodus) {
    firebaseStarten().catch(e => {
        console.error(e);
        ladenAnzeigen('TachoSpar konnte nicht starten. Hast du Internet?', true);
    });
} else {
    appStarten(new LokalerSpeicher(), testmodus
        ? 'Testmodus, die Daten bleiben in diesem Browser'
        : 'Ohne Konto, die Daten bleiben in diesem Browser');
}
