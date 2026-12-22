// Gezeichnete Bausteine der Oberfläche, alles SVG/HTML ohne Bibliothek:
//  - Tacho:             Zugfahrten im Monat und ab wann sich das Ticket lohnt
//  - Kilometerzähler:   rollende Ziffern wie im Auto
//  - Kostendiagramm:    Säulen pro Monat, antippen zeigt die Beträge

import * as fmt from './format.js';

const r1 = x => Math.round(x * 10) / 10;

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
