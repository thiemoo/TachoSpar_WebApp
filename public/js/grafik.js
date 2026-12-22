// Gezeichnete Bausteine der Oberfläche, alles SVG/HTML ohne Bibliothek:
//  - Landschaft:        Küstenstraße in der Abenddämmerung (Hauptkarte und Anmeldung)
//  - Tacho:             Zugfahrten im Monat und ab wann sich das Ticket lohnt
//  - Kilometerzähler:   rollende Ziffern wie im Auto
//  - Kostendiagramm:    Säulen pro Monat, antippen zeigt die Beträge
// Alle Bewegungen laufen einmal beim Öffnen und bleiben aus, wenn das Gerät „weniger Bewegung“ verlangt.

import * as fmt from './format.js';

const ruhig = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const r1 = x => Math.round(x * 10) / 10;
let zaehlerId = 0;

// ---------- Landschaft ----------
//
// Die Straße ist perspektivisch gerechnet: z ist die Entfernung (1 = direkt vor uns), alles schrumpft mit 1/z
// und läuft auf den Horizont zu. So wandern Mittelstreifen und Leitpfosten beim Fahren richtig auf uns zu.

const BREITE = 640, HOEHE = 240, HORIZONT = 118, VORNE = 134, FERN = 60;

function strassenmitte(z) {
    const u = Math.log(z);
    return 478 - 96 * Math.exp(-u) + 58 * Math.sin(2 * u + 0.2) * Math.exp(-0.55 * u);
}

/** Bildpunkt in Entfernung z; seite −1 … 1 ist der linke bis rechte Fahrbahnrand. */
const punkt = (z, seite) => [strassenmitte(z) + seite * 112 / z, HORIZONT + VORNE / z];

/** Fläche zwischen zwei Entfernungen und zwei Seiten als SVG-Pfad. */
function streifen(von, bis, links, rechts, teile = 6) {
    const z = i => von * (bis / von) ** (i / teile);
    const hin = [], zurueck = [];
    for (let i = 0; i <= teile; i++) {
        hin.push(punkt(z(i), links).map(r1).join(' '));
        zurueck.unshift(punkt(z(i), rechts).map(r1).join(' '));
    }
    return `M${[...hin, ...zurueck].join('L')}Z`;
}

/** Mittelstreifen bzw. Leitpfosten nach `weg` gefahrenen Einheiten. */
function mittelstreifen(weg) {
    let d = '';
    for (let n = 0; n < 18; n++) {
        const z = 0.7 + n * 0.95 - (weg % 0.95);
        if (z > 0.6) d += streifen(Math.max(z, 0.85), Math.max(z + 0.45, 0.86), -0.03, 0.03, 2);
    }
    return d;
}

function leitpfosten(weg) {
    let d = '';
    for (let n = 0; n < 9; n++) {
        const z = 1 + n * 1.9 - (weg % 1.9);
        if (z < 0.9) continue;
        for (const seite of [-1.2, 1.2]) {
            const [x, y] = punkt(z, seite);
            const b = 4.2 / z, h = 27 / z;
            d += `M${r1(x - b / 2)} ${r1(y)}v${r1(-h)}h${r1(b)}v${r1(h)}Z`;
        }
    }
    return d;
}

/**
 * Zeichnet die Küstenstraße in `ziel`.
 * @returns {{fahren: () => void}} fahren(): kurz losfahren und sanft ausrollen
 */
export function landschaft(ziel, ausschnitt = 'xMaxYMax meet') {
    const id = 'l' + (++zaehlerId);
    const glitzer = [[346, 126, 58], [338, 134, 52], [340, 143, 70], [318, 154, 46], [312, 167, 50], [284, 182, 40]]
        .map(([x, y, b], i) => `<rect x="${x - b / 2}" y="${y}" width="${b}" height="${1.4 + i * 0.35}" rx="1" opacity="${0.75 - i * 0.1}"/>`).join('');
    ziel.innerHTML = `<svg viewBox="0 0 ${BREITE} ${HOEHE}" preserveAspectRatio="${ausschnitt}" aria-hidden="true">
        <defs>
            <radialGradient id="${id}g"><stop offset="0" stop-color="#ffdca8" stop-opacity=".85"/>
                <stop offset=".35" stop-color="#ffb98a" stop-opacity=".34"/><stop offset="1" stop-color="#ffb98a" stop-opacity="0"/></radialGradient>
            <linearGradient id="${id}m" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2f8fa6"/><stop offset="1" stop-color="#075566"/></linearGradient>
            <linearGradient id="${id}l" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0b5561"/><stop offset="1" stop-color="#032b33"/></linearGradient>
            <linearGradient id="${id}s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a5a6c"/><stop offset=".25" stop-color="#143a47"/><stop offset="1" stop-color="#0a2028"/></linearGradient>
            <clipPath id="${id}h"><rect x="-200" y="-200" width="${BREITE + 200}" height="${HORIZONT + 200}"/></clipPath>
        </defs>
        <circle cx="346" cy="${HORIZONT - 4}" r="170" fill="url(#${id}g)" clip-path="url(#${id}h)"/>
        <circle cx="346" cy="${HORIZONT - 2}" r="24" fill="#ffe3b8" clip-path="url(#${id}h)"/>
        <rect y="${HORIZONT}" width="${BREITE}" height="${HOEHE - HORIZONT}" fill="url(#${id}m)"/>
        <g fill="#ffe0b5">${glitzer}</g>
        <path fill="#1f6f8c" d="M372 ${HORIZONT}C404 104 420 99 446 100S492 76 520 78 566 56 590 60L${BREITE} 44V${HORIZONT + 4}H372Z"/>
        <path fill="#0f5a70" d="M414 ${HORIZONT}C446 108 470 110 496 98S548 94 574 82L${BREITE} 74V${HORIZONT + 6}H414Z"/>
        <path fill="url(#${id}l)" d="M430 ${HORIZONT}C392 122 372 128 372 138S330 156 300 172 214 204 150 ${HOEHE}H${BREITE}V${HORIZONT}Z"/>
        <path fill="url(#${id}s)" d="${streifen(0.85, FERN, -1, 1, 40)}"/>
        <path fill="#cfeef0" opacity=".55" d="${streifen(0.85, FERN, -0.95, -0.91, 40)}${streifen(0.85, FERN, 0.91, 0.95, 40)}"/>
        <path class="mittelstreifen" fill="#f3ffff" opacity=".92" d="${mittelstreifen(0)}"/>
        <path class="leitpfosten" fill="#f3ffff" opacity=".85" d="${leitpfosten(0)}"/>
    </svg>`;
    const mitte = ziel.querySelector('.mittelstreifen'), pfosten = ziel.querySelector('.leitpfosten');
    let bild = 0;
    return {
        fahren(dauer = 3200, weg = 13) {
            cancelAnimationFrame(bild);
            if (ruhig()) return;
            const start = performance.now();
            const schritt = jetzt => {
                const t = Math.min(1, (jetzt - start) / dauer);
                const gefahren = weg * (1 - (1 - t) ** 3); // zügig los, sanft ausrollen
                mitte.setAttribute('d', mittelstreifen(gefahren));
                pfosten.setAttribute('d', leitpfosten(gefahren));
                if (t < 1) bild = requestAnimationFrame(schritt);
            };
            bild = requestAnimationFrame(schritt);
        },
    };
}

// ---------- Tacho ----------

const TACHO = { x: 120, y: 112, r: 88, start: 150, bogen: 240 };

const amKreis = (winkel, r) => [TACHO.x + r * Math.cos(winkel * Math.PI / 180), TACHO.y + r * Math.sin(winkel * Math.PI / 180)].map(r1);

function bogen(von, bis, r) {
    const [x1, y1] = amKreis(von, r), [x2, y2] = amKreis(bis, r);
    return `M${x1} ${y1}A${r} ${r} 0 ${bis - von > 180 ? 1 : 0} 1 ${x2} ${y2}`;
}

/**
 * Tacho für die Zugfahrten eines Monats.
 * @param wert     gefahrene Zugfahrten
 * @param ab       ab so vielen lohnt sich das Ticket (beim höheren Verbrauch)
 * @param sicherAb ab so vielen lohnt es sich auch beim niedrigeren Verbrauch (ohne Spanne gleich `ab`)
 * @param von      Wert, bei dem die Nadel startet
 */
export function tacho(ziel, { wert, ab, sicherAb, von = 0 }) {
    const grob = Math.max(sicherAb * 1.35, wert * 1.15, 4);
    const schritt = [1, 2, 5, 10, 20, 50].find(s => grob / s <= 9) ?? 100;
    const max = Math.ceil(grob / schritt) * schritt;
    const winkel = w => TACHO.start + TACHO.bogen * Math.min(w, max) / max;
    const nadel = w => r1(winkel(w) - 270);
    const lohnt = wert >= sicherAb, vielleicht = !lohnt && wert >= ab;

    let striche = '';
    for (let w = 0; w <= max; w += schritt) {
        const [x1, y1] = amKreis(winkel(w), TACHO.r - 13), [x2, y2] = amKreis(winkel(w), TACHO.r - 19), [tx, ty] = amKreis(winkel(w), TACHO.r - 31);
        striche += `<path d="M${x1} ${y1}L${x2} ${y2}"/><text x="${tx}" y="${ty + 4}">${w}</text>`;
    }
    const luecke = 1.4; // Grad zwischen zwei Zonen
    const zonen = `<path class="zone" d="${bogen(winkel(0), winkel(ab) - luecke, TACHO.r)}"/>`
        + (sicherAb > ab ? `<path class="zone vielleicht" d="${bogen(winkel(ab), winkel(sicherAb) - luecke, TACHO.r)}"/>` : '')
        + `<path class="zone lohnt" d="${bogen(winkel(sicherAb), winkel(max), TACHO.r)}"/>`;
    const grenze = ab === sicherAb ? `${ab}` : `${ab} bis ${sicherAb}`;
    ziel.innerHTML = `<svg class="tacho ${lohnt ? 'lohnt' : vielleicht ? 'vielleicht' : ''}" viewBox="14 8 212 166" role="img"
            aria-label="${wert} ${wert === 1 ? 'Zugfahrt' : 'Zugfahrten'}, das Ticket lohnt sich ab ${grenze}">
        ${zonen}
        ${wert > 0 ? `<path class="stand" pathLength="100" d="${bogen(winkel(0), winkel(wert), TACHO.r)}"/>` : ''}
        <g class="skala">${striche}</g>
        <g class="nadel" style="--winkel:${nadel(wert)}deg;--von:${nadel(von)}deg">
            <path d="M${TACHO.x - 3.2} ${TACHO.y}L${TACHO.x - 0.9} ${TACHO.y - 66}h1.8L${TACHO.x + 3.2} ${TACHO.y}Z"/>
        </g>
        <circle class="nabe" cx="${TACHO.x}" cy="${TACHO.y}" r="8"/>
        <text class="zahl" x="${TACHO.x}" y="${TACHO.y + 40}">${wert}</text>
        <text class="einheit" x="${TACHO.x}" y="${TACHO.y + 56}">${wert === 1 ? 'Zugfahrt' : 'Zugfahrten'}</text>
    </svg>`;
}

// ---------- Kilometerzähler ----------

const WALZE = Array.from({ length: 10 }, (_, i) => `<i>${i}</i>`).join('');

/** Kilometerstand als rollende Ziffern; `von` ist der vorher gezeigte Stand (Start der Bewegung). */
export function kilometerzaehler(ziel, wert, von = 0) {
    const ziffern = String(Math.round(wert)).padStart(6, '0');
    const vorher = String(Math.round(von)).padStart(ziffern.length, '0').slice(-ziffern.length);
    ziel.innerHTML = `<span class="zaehler" role="img" aria-label="${fmt.zahl(wert, 0)} Kilometer">`
        + [...ziffern].map((z, i) => `<span class="walze${(ziffern.length - i) % 3 === 0 && i > 0 ? ' tausend' : ''}" `
            + `style="--z:${z};--von:${vorher[i]};--n:${i}"><span>${WALZE}</span></span>`).join('')
        + '<span class="einheit" aria-hidden="true">km</span></span>';
}

// ---------- Kostendiagramm ----------

export const REIHEN = [['Tatsächlich', 'var(--reihe-1)'], ['Nur Auto', 'var(--reihe-2)'], ['Nur Zug', 'var(--reihe-3)']];

/** Säule mit runden Ecken oben. */
function saeule(x, oben, b, unten, rund = true) {
    const r = rund ? Math.min(4, b / 2, Math.max(0, unten - oben)) : 0;
    return `M${r1(x)} ${r1(unten)}V${r1(oben + r)}q0 ${-r} ${r} ${-r}h${r1(b - 2 * r)}q${r} 0 ${r} ${r}V${r1(unten)}Z`;
}

function schoeneSchrittweite(roh) {
    const zehner = 10 ** Math.floor(Math.log10(roh));
    return [1, 2, 2.5, 5, 10].map(f => f * zehner).find(s => s >= roh);
}

/**
 * Gruppierte Säulen pro Monat: „Tatsächlich“, „Nur Auto“, „Nur Zug“. Jeder Wert ist [von, bis]; reicht die Säule
 * weiter als „von“, zeigt ein heller Aufsatz die Spanne. Überfahren, Antippen oder Tab wählt einen Monat aus,
 * dessen Beträge unter dem Diagramm stehen. Gezeichnet wird in echter Breite, damit die Schrift am Handy lesbar bleibt.
 */
export function kostendiagramm(ziel) {
    let daten = [], mitSpanne = false, gewaehlt = null, breite = 0;
    ziel.innerHTML = '<div class="plot"></div><div class="ablesen" aria-live="polite"></div>';
    const plot = ziel.querySelector('.plot'), ablesen = ziel.querySelector('.ablesen');

    const betrag = ([von, bis]) => (bis - von >= 0.005 ? `${fmt.zahl(von, 2)} – ${fmt.euro(bis)}` : fmt.euro(von));

    function waehlen(monat) {
        gewaehlt = monat;
        plot.querySelectorAll('.monat').forEach(g => g.classList.toggle('gewaehlt', g.dataset.monat === monat));
        const d = daten.find(x => x.monat === monat);
        if (!d) return;
        ablesen.innerHTML = `<strong>${fmt.monat(d.monat)}</strong><dl>` + REIHEN.map(([name, farbe], k) =>
            `<div><dt style="--farbe:${farbe}">${name}</dt><dd>${betrag(d.werte[k])}</dd></div>`).join('') + '</dl>'
            + (mitSpanne ? '<p class="hinweis klein">Heller Teil der Säulen: Spanne zwischen Tankbelegen und Bordcomputer.</p>' : '');
    }

    function zeichnen() {
        breite = plot.clientWidth;
        if (breite === 0) return;
        const H = 260, links = 52, unten = 40, oben = 10;
        const sichtbar = daten.slice(-Math.max(3, Math.min(12, Math.floor((breite - links) / 56))));
        const max = Math.max(1, ...sichtbar.flatMap(d => d.werte.map(([, bis]) => bis)));
        const schritt = schoeneSchrittweite(max / 4);
        const grenze = Math.ceil(max / schritt) * schritt;
        const y = w => oben + (H - oben - unten) * (1 - w / grenze);
        const gruppe = (breite - links) / sichtbar.length;
        const b = Math.min(24, (gruppe - 18) / 3 - 2);

        let svg = `<svg width="${breite}" height="${H}" viewBox="0 0 ${breite} ${H}" role="group" aria-label="Kosten pro Monat">`;
        for (let w = 0; w <= grenze + 1e-9; w += schritt) {
            svg += `<path class="${w === 0 ? 'achse' : 'gitter'}" d="M${links} ${r1(y(w))}H${breite}"/>`
                + `<text x="${links - 8}" y="${r1(y(w) + 4)}" text-anchor="end">${fmt.zahl(w, schritt % 1 ? 1 : 0)} €</text>`;
        }
        sichtbar.forEach((d, i) => {
            const x0 = links + gruppe * i, mitte = x0 + gruppe / 2;
            const text = REIHEN.map(([n], k) => `${n} ${betrag(d.werte[k])}`).join(', ');
            svg += `<g class="monat" data-monat="${d.monat}" tabindex="0" role="button" aria-label="${fmt.monat(d.monat)}: ${text}">`
                + `<rect class="feld" x="${r1(x0 + 2)}" y="${oben - 6}" width="${r1(gruppe - 4)}" height="${H - oben + 2}" rx="12"/>`;
            d.werte.forEach(([von, bis], k) => {
                const x = mitte + (k - 1.5) * (b + 2) + 1;
                const spanne = y(von) - y(bis) >= 3;
                if (y(0) - y(von) > 0.3) svg += `<path d="${saeule(x, y(von), b, y(0), !spanne)}" fill="${REIHEN[k][1]}"/>`;
                if (spanne) svg += `<path d="${saeule(x, y(bis), b, y(von) - 2)}" fill="${REIHEN[k][1]}" opacity=".38"/>`;
            });
            const jahr = i === 0 || d.monat.endsWith('-01') ? `<tspan x="${r1(mitte)}" dy="14">${d.monat.slice(0, 4)}</tspan>` : '';
            svg += `<text x="${r1(mitte)}" y="${H - 20}" text-anchor="middle">${fmt.monatName(d.monat)}${jahr}</text></g>`;
        });
        plot.innerHTML = svg + '</svg>';
        waehlen(sichtbar.some(d => d.monat === gewaehlt) ? gewaehlt : sichtbar.at(-1).monat);
    }

    for (const art of ['click', 'pointerover', 'focusin']) {
        plot.addEventListener(art, e => {
            const g = e.target.closest('.monat');
            if (g && g.dataset.monat !== gewaehlt) waehlen(g.dataset.monat);
        });
    }
    new ResizeObserver(() => plot.clientWidth !== breite && daten.length > 0 && zeichnen()).observe(plot);

    return {
        /** @param neu [{ monat: 'JJJJ-MM', werte: [[von, bis], …] }], älteste zuerst */
        zeigen(neu, spanne) {
            daten = neu;
            mitSpanne = spanne;
            if (daten.length === 0) {
                plot.innerHTML = '<p class="hinweis">Hier erscheinen deine Monate, sobald du die erste Fahrt eingetragen hast.</p>';
                ablesen.innerHTML = '';
            } else {
                zeichnen();
            }
        },
    };
}
