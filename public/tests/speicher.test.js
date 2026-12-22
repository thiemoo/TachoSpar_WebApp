// Tests der Datenschicht: Sicherung einspielen und FirestoreSpeicher gegen ein nachgebautes Firestore im Speicher.

import { FirestoreSpeicher } from '../js/speicher.js';
import { test, gleich, wahr, lehntAb } from './lauf.js';

const pause = ms => new Promise(r => setTimeout(r, ms));

/** Nachbau der verwendeten Firestore-Funktionen; `anfragen` zählt Lese- und Schreibaufrufe. */
function firestoreNachbau({ start = {}, ausCache = false, schreibfehler = null, antwortet = true } = {}) {
    const daten = new Map(Object.entries(start));
    const beobachter = new Set();
    const anfragen = { beobachten: 0, einzeln: 0, pakete: 0 };
    let nr = 0;
    const inSammlung = p => [...daten].filter(([k]) => k.startsWith(p + '/') && k.split('/').length === p.split('/').length + 1);
    const bild = ziel => (ziel.art === 'doc'
        ? { exists: () => daten.has(ziel.pfad), data: () => daten.get(ziel.pfad), metadata: { fromCache: ausCache } }
        : { docs: inSammlung(ziel.pfad).map(([k, v]) => ({ id: k.split('/').at(-1), data: () => v })), metadata: { fromCache: ausCache } });
    // Ein Dokument meldet nur eigene Änderungen, eine Sammlung nur die ihrer direkten Einträge
    const betrifft = (ziel, pfad) => (ziel.art === 'doc' ? pfad === ziel.pfad : pfad.slice(0, pfad.lastIndexOf('/')) === ziel.pfad);
    const melden = pfad => beobachter.forEach(b => betrifft(b.ziel, pfad) && b.neu(bild(b.ziel)));
    const bestaetigt = async () => {
        if (!antwortet) await new Promise(() => {}); // Server nicht erreichbar: das Versprechen bleibt offen
        if (schreibfehler) throw schreibfehler;
    };
    const setzen = (d, v, o) => {
        daten.set(d.pfad, o?.merge ? { ...daten.get(d.pfad), ...v } : v);
        melden(d.pfad);
    };
    const fs = {
        collection: (db, ...p) => ({ art: 'sammlung', pfad: p.join('/') }),
        doc: (basis, ...p) => {
            const pfad = basis.pfad ? `${basis.pfad}/${p[0] ?? 'neu' + (++nr)}` : p.join('/');
            return { art: 'doc', pfad, id: pfad.split('/').at(-1) };
        },
        onSnapshot: (ziel, neu) => {
            anfragen.beobachten++;
            const b = { ziel, neu };
            beobachter.add(b);
            setTimeout(() => neu(bild(ziel)), 0);
            return () => beobachter.delete(b);
        },
        setDoc: (d, v, o) => { anfragen.einzeln++; setzen(d, v, o); return bestaetigt(); },
        deleteDoc: d => { anfragen.einzeln++; daten.delete(d.pfad); melden(d.pfad); return bestaetigt(); },
        writeBatch: () => {
            const liste = [];
            return { set: (d, v) => liste.push([d, v]), commit: () => { anfragen.pakete++; liste.forEach(([d, v]) => setzen(d, v)); return bestaetigt(); } };
        },
    };
    return { fs, daten, beobachter, anfragen, setzen };
}

const FAHRT = { datum: '2026-12-01', verkehrsmittel: 'AUTO', km: 50, notiz: '', privat: false, erstellt: 1, kmStand: null };
const nichts = () => {};

test('Cloud: Seitenwechsel lesen nichts neu, eigene Änderungen erscheinen sofort', async () => {
    const f = firestoreNachbau({ start: { 'users/U/fahrten/a': FAHRT } });
    const s = new FirestoreSpeicher(f.fs, {}, 'U');
    let gemeldet = 0;
    await s.verbinden(() => gemeldet++, nichts);
    for (let i = 0; i < 20; i++) await s.alleFahrten();
    gleich(5, f.anfragen.beobachten);  // vier Sammlungen und die Einstellungen, einmal beim Start
    await s.speichereFahrt({ ...FAHRT, id: null, km: 60 });
    gleich([60, 50], (await s.alleFahrten()).map(x => x.km).sort().reverse());
    gleich(1, gemeldet);
    wahr(f.daten.has('users/U/fahrten/neu1'));
});

test('Cloud: Änderung auf einem anderen Gerät kommt von selbst an', async () => {
    const f = firestoreNachbau({ start: { 'users/U/fahrten/a': FAHRT } });
    const s = new FirestoreSpeicher(f.fs, {}, 'U');
    let gemeldet = 0;
    await s.verbinden(() => gemeldet++, nichts);
    f.setzen({ pfad: 'users/U/fahrten/b' }, { ...FAHRT, km: 77 });
    gleich(1, gemeldet);
    gleich(2, (await s.alleFahrten()).length);
    s.trennen();
    gleich(0, f.beobachter.size);
});

test('Cloud: Bearbeiten behält die Kennung, gleichnamiger Ort wird überschrieben', async () => {
    const f = firestoreNachbau({ start: { 'users/U/fahrten/a': FAHRT } });
    const s = new FirestoreSpeicher(f.fs, {}, 'U');
    await s.verbinden(nichts, nichts);
    await s.speichereFahrt({ ...FAHRT, id: 'a', km: 51 });
    gleich([['a', 51]], (await s.alleFahrten()).map(x => [x.id, x.km]));
    await s.speichereOrt({ id: null, name: 'Zuhause', adresse: 'A', lat: 48, lon: 12 });
    await s.speichereOrt({ id: null, name: 'zuhause', adresse: 'B', lat: 48, lon: 12 });
    gleich(['B'], (await s.alleOrte()).map(o => o.adresse));
});

test('Cloud: Antwortet der Server nicht, hängt das Speichern nicht', async () => {
    const f = firestoreNachbau({ start: { 'users/U/fahrten/a': FAHRT }, antwortet: false });
    const s = new FirestoreSpeicher(f.fs, {}, 'U');
    await s.verbinden(nichts, nichts);
    const fertig = await Promise.race([s.speichereFahrt({ ...FAHRT, id: null }).then(() => true), pause(4000).then(() => false)]);
    wahr(fertig, 'Speichern ist hängen geblieben');
    gleich(2, (await s.alleFahrten()).length);
});

test('Cloud: Abgelehnte Änderung wird als Fehler gemeldet', async () => {
    const f = firestoreNachbau({ start: { 'users/U/fahrten/a': FAHRT }, schreibfehler: Object.assign(new Error('nein'), { code: 'permission-denied' }) });
    const s = new FirestoreSpeicher(f.fs, {}, 'U');
    await s.verbinden(nichts, nichts);
    gleich('permission-denied', (await lehntAb(() => s.speichereFahrt({ ...FAHRT, id: null }))).code);
});

test('Cloud: Start ohne Netz und ohne Kopie meldet Fehler statt leerer Daten', async () => {
    const leer = firestoreNachbau({ ausCache: true });
    gleich('unavailable', (await lehntAb(() => new FirestoreSpeicher(leer.fs, {}, 'U').verbinden(nichts, nichts))).code);
    // mit Kopie auf dem Gerät geht es weiter, und ein neues Konto (leer, aber vom Server) ist kein Fehler
    await new FirestoreSpeicher(firestoreNachbau({ ausCache: true, start: { 'users/U/fahrten/a': FAHRT } }).fs, {}, 'U').verbinden(nichts, nichts);
    await new FirestoreSpeicher(firestoreNachbau().fs, {}, 'U').verbinden(nichts, nichts);
});

test('Sicherung: wird als Paket hochgeladen und kommt vollständig wieder heraus', async () => {
    const f = firestoreNachbau();
    const s = new FirestoreSpeicher(f.fs, {}, 'U');
    await s.verbinden(nichts, nichts);
    const fahrten = Array.from({ length: 450 }, (_, i) => ({ ...FAHRT, id: 'f' + i, erstellt: i }));
    const sicherung = { format: 'fahrtkosten-tracker', version: 1, fahrten, einstellungen: { standardstreckeKm: 62 },
        tankbelege: [{ id: 'desktop-tankbeleg-1', datum: '2026-11-04', betragEur: 51, liter: 25, kmStand: 1000, vollgetankt: true }],
        ticketpreise: [{ id: 't/1', gueltigAb: '2026-11-01', preisEur: 63 }], orte: [{ id: 'o', name: 'Büro', adresse: '', lat: 48, lon: 12 }] };
    gleich(453, await s.importieren(sicherung));
    gleich(5, f.anfragen.pakete);      // 450 Fahrten in zwei Paketen, sonst je eines
    gleich(1, f.anfragen.einzeln);     // Einstellungen
    const heraus = await s.exportieren();
    gleich(450, heraus.fahrten.length);
    gleich('t_1', heraus.ticketpreise[0].id);
    gleich(62, heraus.einstellungen.standardstreckeKm);
});

test('Sicherung: beschädigte Datei ändert nichts', async () => {
    const f = firestoreNachbau({ start: { 'users/U/fahrten/a': FAHRT } });
    const s = new FirestoreSpeicher(f.fs, {}, 'U');
    await s.verbinden(nichts, nichts);
    const kaputt = [
        { fahrten: [{ ...FAHRT, id: 'gut' }, { id: 'ohneDatum' }] },
        { fahrten: [{ ...FAHRT, datum: '04.11.2026' }] },
        { tankbelege: [{ datum: '2026-11-04', betragEur: 0, liter: 1, kmStand: 1 }] },
        { orte: [{ name: 'X' }] },
        { einstellungen: { verbrauchBordcomputerL100: 99 } },
    ];
    for (const k of kaputt) await lehntAb(() => s.importieren({ format: 'fahrtkosten-tracker', ...k }));
    const e = await lehntAb(() => s.importieren({ format: 'fahrtkosten-tracker', ...kaputt[0] }));
    wahr(e.message.includes('Fahrt Nr. 2'), e.message);
    await lehntAb(() => s.importieren({ irgendwas: true }));
    gleich(['users/U/fahrten/a'], [...f.daten.keys()]);
});
