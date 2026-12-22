// Formatierung und Eingabe-Parsing (wie Ui.java der Desktop-App).

const DE = 'de-DE';
const EURO = new Intl.NumberFormat(DE, { style: 'currency', currency: 'EUR' });
const MONATSNAMEN = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September',
    'Oktober', 'November', 'Dezember'];

export function euro(betrag) {
    return EURO.format(betrag);
}

/** €/km mit drei Nachkommastellen, „–“ wenn unbekannt. */
export function euroProKm(wert) {
    if (wert === null || Number.isNaN(wert)) return '–';
    return zahl(wert, 3) + ' €/km';
}

export function zahl(wert, nachkomma) {
    return wert.toLocaleString(DE, { minimumFractionDigits: nachkomma, maximumFractionDigits: nachkomma });
}

export function km(wert) {
    return zahl(wert, wert === Math.round(wert) ? 0 : 1) + ' km';
}

export function prozent(anteil) {
    return zahl(anteil * 100, 0) + ' %';
}

/** „2026-11-04“ → „04.11.2026“ */
export function datum(d) {
    return `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;
}

/**
 * Liest ein Datum im europäischen Format „TT.MM.JJJJ“ (auch „4.11.26“ oder „04.11.2026“) und liefert „JJJJ-MM-TT“.
 * Wirft Error, wenn das Feld leer ist oder es den Tag nicht gibt (z. B. 31.02.).
 */
export function datumLesen(text, name = 'Datum') {
    const t = (text ?? '').trim();
    if (t === '') throw new Error(name + ' fehlt');
    const m = /^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})$/.exec(t);
    if (!m) throw new Error(`${name} bitte als TT.MM.JJJJ eingeben, z. B. 04.11.2026`);
    const tag = Number(m[1]), monat = Number(m[2]);
    const jahr = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    const d = new Date(Date.UTC(jahr, monat - 1, tag));
    if (d.getUTCFullYear() !== jahr || d.getUTCMonth() !== monat - 1 || d.getUTCDate() !== tag) {
        throw new Error(`${name}: den ${t} gibt es nicht`);
    }
    return `${jahr}-${String(monat).padStart(2, '0')}-${String(tag).padStart(2, '0')}`;
}

/** „2026-11“ → „November 2026“ */
export function monat(m) {
    return `${MONATSNAMEN[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
}

/** „2026-11“ → „Nov“ */
export function monatName(m) {
    return MONATSNAMEN[Number(m.slice(5, 7)) - 1].slice(0, 3);
}

/** „2026-12-08“ → „Di, 08.12.“ – für Listen, in denen Monat und Jahr schon darüber stehen */
export function tag(d) {
    const wochentag = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'][new Date(d + 'T12:00:00Z').getUTCDay()];
    return `${wochentag}, ${d.slice(8, 10)}.${d.slice(5, 7)}.`;
}

/** „2026-11“ → „11/26“ */
export function monatKurz(m) {
    return `${m.slice(5, 7)}/${m.slice(2, 4)}`;
}

/** Liest eine Zahl, Komma oder Punkt als Dezimaltrenner; wirft Error mit Feldname. */
export function zahlLesen(text, name) {
    let t = (text ?? '').trim().replaceAll(' ', '').replaceAll('€', '');
    if (t === '') throw new Error(name + ' fehlt');
    // "1.234,56" -> "1234.56", "12,5" -> "12.5", "12.5" -> "12.5"
    if (t.includes(',')) t = t.replaceAll('.', '').replace(',', '.');
    const n = Number(t);
    if (!Number.isFinite(n)) throw new Error(`${name}: „${text}“ ist keine Zahl`);
    return n;
}

/** Wie zahlLesen, aber ein leeres Feld zählt als 0 („nicht angegeben“). */
export function optionaleZahlLesen(text, name) {
    return (text ?? '').trim() === '' ? 0 : zahlLesen(text, name);
}

/** Ganze Zahl, auch mit Tausenderpunkt: „151.546“ ist ein km-Stand und nicht 151,546. */
export function ganzzahlLesen(text, name) {
    const t = (text ?? '').trim();
    const n = zahlLesen(/^\d{1,3}(\.\d{3})+$/.test(t) ? t.replaceAll('.', '') : t, name);
    if (!Number.isInteger(n)) throw new Error(name + ' muss eine ganze Zahl sein');
    return n;
}

/** Zahl für ein Eingabefeld, ohne Tausenderpunkte (z. B. „72,40“). */
export function eingabe(wert, nachkomma) {
    return wert.toLocaleString(DE, { minimumFractionDigits: nachkomma, maximumFractionDigits: nachkomma, useGrouping: false });
}

/** Für HTML-Ausgabe: Sonderzeichen maskieren. */
export function html(text) {
    return String(text).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}
