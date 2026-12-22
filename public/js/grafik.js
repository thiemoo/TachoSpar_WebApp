// Gezeichnete Bausteine der Oberfläche, alles SVG/HTML ohne Bibliothek:
//  - Straße:            fährt beim Öffnen los (unter dem Kostenschild und bei der Anmeldung)
//  - Tacho:             Zugfahrten im Monat und ab wann sich das Ticket lohnt
//  - Kilometerzähler:   rollende Ziffern wie im Auto
//  - Kostendiagramm:    Säulen pro Monat, antippen zeigt die Beträge

import * as fmt from './format.js';

const r1 = x => Math.round(x * 10) / 10;

// ---------- Straße ----------
//
// Perspektivisch gerechnet: z ist die Entfernung (1 = direkt vor uns), alles schrumpft mit 1/z und läuft auf den
// Horizont zu. So wandern Mittelstreifen und Leitpfosten beim Fahren richtig auf uns zu.

const BREITE = 640, HOEHE = 170, HORIZONT = 40, VORNE = 134, FERN = 60;
/** So weit reicht die Landschaft links und rechts über das Bild hinaus, damit sie auch breite Fenster füllt. */
const RAND = 2000;

function strassenmitte(z) {
    const u = Math.log(z);
    return 404 - 96 * Math.exp(-u) + 58 * Math.sin(2 * u + 0.2) * Math.exp(-0.55 * u);
}

/** Bildpunkt in Entfernung z; seite −1 … 1 ist der linke bis rechte Fahrbahnrand. */
const punkt = (z, seite) => [strassenmitte(z) + seite * 145 / z, HORIZONT + VORNE / z];

/** Fläche zwischen zwei Entfernungen und zwei Seiten als SVG-Pfad. */
function streifen(von, bis, links, rechts, teile) {
    const hin = [], zurueck = [];
    for (let i = 0; i <= teile; i++) {
        const z = von * (bis / von) ** (i / teile);
        hin.push(punkt(z, links).map(r1).join(' '));
        zurueck.unshift(punkt(z, rechts).map(r1).join(' '));
    }
    return `M${[...hin, ...zurueck].join('L')}Z`;
}

/** Mittelstreifen nach `weg` gefahrenen Einheiten. */
function mittelstreifen(weg) {
    let d = '';
    for (let n = 0; n < 18; n++) {
        const z = 0.7 + n * 0.95 - (weg % 0.95);
        if (z > 0.6) d += streifen(Math.max(z, 0.85), Math.max(z + 0.45, 0.86), -0.03, 0.03, 2);
    }
    return d;
}

/** Leitpfosten am Straßenrand nach `weg` gefahrenen Einheiten. */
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

function huegel(hoehe, laenge, versatz) {
    let d = `M${-RAND} ${HORIZONT + 1}`;
    for (let x = -RAND; x <= BREITE + RAND; x += 20) {
        d += `L${x} ${r1(HORIZONT - hoehe * (1.5 + Math.sin(x / laenge + versatz) + 0.5 * Math.sin(2.3 * x / laenge)))}`;
    }
    return d + `V${HORIZONT + 1}Z`;
}

/**
 * Zeichnet die Straße in `ziel`; deren Höhe bestimmt die Größe, zur Seite füllt die Landschaft den Platz.
 * @returns {{fahren: (dauer?: number, weg?: number) => void}} fahren(): losfahren und sanft ausrollen
 */
export function strasse(ziel) {
    ziel.innerHTML = `<svg viewBox="0 0 ${BREITE} ${HOEHE}" aria-hidden="true">
        <path class="huegel-hinten" d="${huegel(9, 130, 1)}"/>
        <path class="huegel-vorne" d="${huegel(5, 85, 4)}"/>
        <rect class="wiese" x="${-RAND}" y="${HORIZONT}" width="${BREITE + 2 * RAND}" height="${HOEHE}"/>
        <path class="fahrbahn" d="${streifen(0.85, FERN, -1, 1, 40)}"/>
        <path class="markierung" d="${streifen(0.85, FERN, -0.95, -0.91, 40)}${streifen(0.85, FERN, 0.91, 0.95, 40)}"/>
        <path class="markierung" d="${mittelstreifen(0)}"/>
        <path class="markierung" d="${leitpfosten(0)}"/>
    </svg>`;
    const [, mitte, pfosten] = ziel.querySelectorAll('.markierung');
    let bild = 0;
    return {
        fahren(dauer = 3200, weg = 13) {
            cancelAnimationFrame(bild);
            if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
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

    let striche = '';
    for (let w = 0; w <= max; w += schritt) {
        const [x1, y1] = amKreis(winkel(w), TACHO.r), [x2, y2] = amKreis(winkel(w), TACHO.r - 14), [tx, ty] = amKreis(winkel(w), TACHO.r + 14);
        striche += `<path d="M${x1} ${y1}L${x2} ${y2}"/><text x="${tx}" y="${ty + 5}">${w}</text>`;
    }
    const grenze = ab === sicherAb ? `${ab}` : `${ab} bis ${sicherAb}`;
    ziel.innerHTML = `<svg class="tacho" viewBox="6 2 228 172" role="img"
            aria-label="${wert} ${wert === 1 ? 'Zugfahrt' : 'Zugfahrten'}, das Ticket lohnt sich ab ${grenze}">
        ${sicherAb > ab ? `<path class="vielleicht" d="${bogen(winkel(ab), winkel(sicherAb), TACHO.r - 4)}"/>` : ''}
        <path class="lohnt" d="${bogen(winkel(sicherAb), winkel(max), TACHO.r - 4)}"/>
        <g class="skala"><path d="${bogen(winkel(0), winkel(max), TACHO.r)}"/>${striche}</g>
        <g class="nadel" style="--winkel:${nadel(wert)}deg;--von:${nadel(von)}deg">
            <path d="M${TACHO.x - 4.5} ${TACHO.y}L${TACHO.x - 1} ${TACHO.y - 68}h2L${TACHO.x + 4.5} ${TACHO.y}Z"/>
            <circle cx="${TACHO.x}" cy="${TACHO.y}" r="9"/>
        </g>
        <text class="zahl" x="${TACHO.x}" y="${TACHO.y + 40}">${wert}</text>
        <text x="${TACHO.x}" y="${TACHO.y + 56}">${wert === 1 ? 'Zugfahrt' : 'Zugfahrten'}</text>
    </svg>`;
}

// ---------- Kilometerzähler ----------

const WALZE = Array.from({ length: 10 }, (_, i) => `<i>${i}</i>`).join('');

/** Kilometerstand als rollende Ziffern; `von` ist der vorher gezeigte Stand (Start der Bewegung). */
export function kilometerzaehler(ziel, wert, von = 0) {
    const ziffern = String(Math.round(wert)).padStart(6, '0');
    const vorher = String(Math.round(von)).padStart(ziffern.length, '0').slice(-ziffern.length);
    ziel.innerHTML = `<span class="zaehler" role="img" aria-label="${fmt.zahl(wert, 0)} Kilometer">`
        + [...ziffern].map((z, i) => `<span class="walze" style="--z:${z};--von:${vorher[i]};--n:${i}"><span>${WALZE}</span></span>`).join('')
        + '</span> km';
}

// ---------- Kostendiagramm ----------

export const REIHEN = [['Tatsächlich', 'var(--reihe-1)'], ['Nur Auto', 'var(--reihe-2)'], ['Nur Zug', 'var(--reihe-3)']];

const saeule = (x, oben, b, unten) => `M${r1(x)} ${r1(unten)}V${r1(oben)}h${r1(b)}V${r1(unten)}Z`;

function schoeneSchrittweite(roh) {
    const zehner = 10 ** Math.floor(Math.log10(roh));
    return [1, 2, 2.5, 5, 10].map(f => f * zehner).find(s => s >= roh);
}

/**
 * Gruppierte Säulen pro Monat: „Tatsächlich“, „Nur Auto“, „Nur Zug“. Jeder Wert ist [von, bis]; reicht die Säule
 * weiter als „von“, zeigt ein blasser Aufsatz die Spanne. Überfahren, Antippen oder Tab wählt einen Monat aus,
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
            + (mitSpanne ? '<p class="hinweis klein">Der blasse Teil der Säulen ist der Unterschied zwischen Tankbelegen und Bordcomputer.</p>' : '');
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
                + `<rect class="feld" x="${r1(x0 + 2)}" y="${oben - 6}" width="${r1(gruppe - 4)}" height="${H - oben + 2}" rx="4"/>`;
            d.werte.forEach(([von, bis], k) => {
                const x = mitte + (k - 1.5) * (b + 2) + 1;
                const spanne = y(von) - y(bis) >= 3;
                if (y(0) - y(von) > 0.3) svg += `<path d="${saeule(x, y(von), b, y(0))}" fill="${REIHEN[k][1]}"/>`;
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
                plot.innerHTML = '<p class="hinweis">Hier stehen deine Monate, sobald du die erste Fahrt eingetragen hast.</p>';
                ablesen.innerHTML = '';
            } else {
                zeichnen();
            }
        },
    };
}
