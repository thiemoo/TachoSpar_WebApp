// Kleines Testgerüst für den Browser: test() sammelt, ausfuehren() startet und zeigt das Ergebnis auf der Seite.

const tests = [];
export const test = (name, fn) => tests.push([name, fn]);
export const EPS = 1e-9;

export function gleich(erwartet, ist, eps = 0) {
    const ok = typeof erwartet === 'number' ? Math.abs(erwartet - ist) <= eps : JSON.stringify(erwartet) === JSON.stringify(ist);
    if (!ok) throw new Error(`erwartet ${JSON.stringify(erwartet)}, war ${JSON.stringify(ist)}`);
}

export function wahr(b, text = 'erwartet true') {
    if (!b) throw new Error(text);
}

export function wirft(fn) {
    try { fn(); } catch { return; }
    throw new Error('erwartet Fehler');
}

/** Wie wirft(), für async-Funktionen; liefert den Fehler zurück. */
export async function lehntAb(fn) {
    try { await fn(); } catch (e) { return e; }
    throw new Error('erwartet Fehler');
}

export async function ausfuehren() {
    let fehler = 0;
    const liste = document.getElementById('liste');
    for (const [name, fn] of tests) {
        const li = document.createElement('li');
        try {
            await fn();
            li.className = 'ok';
            li.textContent = '✓ ' + name;
        } catch (e) {
            fehler++;
            li.className = 'fehler';
            li.textContent = `✗ ${name}: ${e.message}`;
        }
        liste.append(li);
    }
    const ergebnis = document.getElementById('ergebnis');
    ergebnis.textContent = fehler === 0 ? `Alle ${tests.length} Tests bestanden` : `${fehler} von ${tests.length} Tests fehlgeschlagen`;
    ergebnis.className = fehler === 0 ? 'ok' : 'fehler';
}
