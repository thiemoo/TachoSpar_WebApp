// Datenzugriff, unabhängig von der Speichertechnik (wie PendlerRepository in Java).
//
// Zwei Umsetzungen mit denselben Methoden:
//  - FirestoreSpeicher: Cloud Firestore, Daten pro Benutzer unter users/{uid}/…
//  - LokalerSpeicher:   localStorage im Browser – für den Start ohne Firebase-Projekt
//
// Firestore-Aufbau (gleich nutzbar für die spätere Android-App):
//   users/{uid}                    { einstellungen: {...} }
//   users/{uid}/tankbelege/{id}    { datum: "2026-11-04", betragEur, liter, kmStand, vollgetankt }
//   users/{uid}/fahrten/{id}       { datum, verkehrsmittel: "AUTO" | "ZUG", km, notiz, privat, erstellt, kmStand }
//   users/{uid}/ticketpreise/{id}  { gueltigAb, preisEur }
//   users/{uid}/orte/{id}          { name, adresse, lat, lon }

import {
    STANDARD_EINSTELLUNGEN, einstellungen as pruefeEinstellungen, tankbeleg, fahrt, ticketpreis, ort,
} from './rechner.js';

export const SAMMLUNGEN = ['tankbelege', 'fahrten', 'ticketpreise', 'orte'];

/** Sortierung wie in der Desktop-App: neueste zuerst. */
const SORTIERUNG = {
    tankbelege: (a, b) => b.datum.localeCompare(a.datum) || b.kmStand - a.kmStand,
    fahrten: (a, b) => b.datum.localeCompare(a.datum) || (b.erstellt ?? 0) - (a.erstellt ?? 0),
    ticketpreise: (a, b) => b.gueltigAb.localeCompare(a.gueltigAb),
    orte: (a, b) => a.name.localeCompare(b.name, 'de', { sensitivity: 'base' }),
};

/** Für die Prüfung einer Sicherung: Name für Meldungen, Prüffunktion und Datumsfeld je Sammlung. */
const PRUEFUNG = {
    tankbelege: ['Tankbeleg', tankbeleg, 'datum'],
    fahrten: ['Fahrt', fahrt, 'datum'],
    ticketpreise: ['Ticketpreis', ticketpreis, 'gueltigAb'],
    orte: ['Ort', ort, null],
};

/** Gemeinsame Methoden; Unterklassen liefern liste/schreibe/schreibeAlle/entferne/ladeDoc/schreibeDoc. */
class Speicher {
    async alleTankbelege() { return this.#sortiert('tankbelege'); }
    async alleFahrten() { return this.#sortiert('fahrten'); }
    async alleTicketpreise() { return this.#sortiert('ticketpreise'); }
    async alleOrte() { return this.#sortiert('orte'); }

    speichereTankbeleg(b) { return this.schreibe('tankbelege', b); }
    speichereFahrt(f) { return this.schreibe('fahrten', f); }
    speichereTicketpreis(p) { return this.schreibe('ticketpreise', p); }

    loescheTankbeleg(id) { return this.entferne('tankbelege', id); }
    loescheFahrt(id) { return this.entferne('fahrten', id); }
    loescheTicketpreis(id) { return this.entferne('ticketpreise', id); }
    loescheOrt(id) { return this.entferne('orte', id); }

    /** Ein Ort mit gleichem Namen (ohne Groß-/Kleinschreibung) wird überschrieben. */
    async speichereOrt(neu) {
        const gleich = (await this.liste('orte')).find(o => o.name.toLowerCase() === neu.name.toLowerCase());
        return this.schreibe('orte', { ...neu, id: neu.id ?? gleich?.id ?? null });
    }

    async ladeEinstellungen() {
        const doc = await this.ladeDoc();
        return { ...STANDARD_EINSTELLUNGEN, ...(doc?.einstellungen ?? {}) };
    }

    async speichereEinstellungen(e) {
        await this.schreibeDoc({ einstellungen: pruefeEinstellungen(e) });
    }

    /** Alle Daten als ein Objekt, z. B. zum Sichern oder zum Umziehen in ein anderes Konto. */
    async exportieren() {
        const daten = { format: 'fahrtkosten-tracker', version: 1, einstellungen: await this.ladeEinstellungen() };
        for (const s of SAMMLUNGEN) daten[s] = await this.liste(s);
        return daten;
    }

    /**
     * Übernimmt einen Export; vorhandene Einträge bleiben, gleiche IDs werden überschrieben.
     * Erst wird alles geprüft, dann geschrieben: Eine beschädigte Datei ändert nichts.
     */
    async importieren(daten) {
        if (daten?.format !== 'fahrtkosten-tracker') throw new Error('Das ist keine Sicherung von TachoSpar.');
        const geprueft = SAMMLUNGEN.map(s => [s, (daten[s] ?? []).map((e, i) => pruefeEintrag(s, e, i))]);
        const einst = daten.einstellungen ? pruefeEinstellungen({ ...STANDARD_EINSTELLUNGEN, ...daten.einstellungen }) : null;
        for (const [s, eintraege] of geprueft) if (eintraege.length > 0) await this.schreibeAlle(s, eintraege);
        if (einst) await this.speichereEinstellungen(einst);
        return geprueft.reduce((n, [, eintraege]) => n + eintraege.length, 0);
    }

    async #sortiert(name) {
        return (await this.liste(name)).sort(SORTIERUNG[name]);
    }
}

function pruefeEintrag(sammlung, eintrag, i) {
    const [name, pruefe, datumsfeld] = PRUEFUNG[sammlung];
    try {
        if (datumsfeld && !/^\d{4}-\d{2}-\d{2}$/.test(eintrag?.[datumsfeld] ?? '')) throw new Error('Datum fehlt oder ist ungültig');
        // „/“ würde in Firestore als Unterordner gelesen
        return pruefe({ ...eintrag, id: eintrag.id == null ? null : String(eintrag.id).replaceAll('/', '_') });
    } catch (e) {
        throw new Error(`Die Sicherung ist beschädigt (${name} Nr. ${i + 1}: ${e.message}). Es wurde nichts übernommen.`);
    }
}

// ---------- localStorage ----------

export class LokalerSpeicher extends Speicher {
    art = 'lokal';

    #lesen(name) {
        return JSON.parse(localStorage.getItem('pendler:' + name) ?? '[]');
    }

    #schreiben(name, liste) {
        localStorage.setItem('pendler:' + name, JSON.stringify(liste));
    }

    async liste(name) {
        return this.#lesen(name);
    }

    async schreibe(name, eintrag) {
        const mitId = { ...eintrag, id: eintrag.id ?? crypto.randomUUID() };
        await this.schreibeAlle(name, [mitId]);
        return mitId;
    }

    async schreibeAlle(name, eintraege) {
        const nachId = new Map(this.#lesen(name).map(e => [e.id, e]));
        for (const e of eintraege) {
            const id = e.id ?? crypto.randomUUID();
            nachId.set(id, { ...e, id });
        }
        this.#schreiben(name, [...nachId.values()]);
    }

    async entferne(name, id) {
        this.#schreiben(name, this.#lesen(name).filter(e => e.id !== id));
    }

    async ladeDoc() {
        return JSON.parse(localStorage.getItem('pendler:benutzer') ?? 'null');
    }

    async schreibeDoc(daten) {
        localStorage.setItem('pendler:benutzer', JSON.stringify({ ...(await this.ladeDoc()), ...daten }));
    }
}

// ---------- Cloud Firestore ----------

/** So lange wird beim Speichern auf die Bestätigung des Servers gewartet; danach läuft es im Hintergrund weiter. */
const WARTEN_MS = 2500;
/** Firestore erlaubt höchstens 500 Änderungen auf einmal. */
const PAKET = 400;

/**
 * Hält alle Daten des Benutzers im Speicher und lässt sie von Firestore aktuell halten (onSnapshot):
 * Seitenwechsel lesen nichts neu aus der Cloud, und Änderungen von einem anderen Gerät kommen von selbst an.
 * Vor dem ersten Lesen einmal verbinden() aufrufen.
 */
export class FirestoreSpeicher extends Speicher {
    art = 'firebase';
    #daten = new Map();      // Sammlung → Einträge, 'benutzer' → Dokument mit den Einstellungen
    #beobachter = [];
    #beiFehler = () => {};

    /**
     * @param fs   die Firestore-Funktionen (collection, doc, onSnapshot, …) aus dem Firebase-SDK
     * @param db   Firestore-Instanz
     * @param uid  angemeldeter Benutzer
     */
    constructor(fs, db, uid) {
        super();
        this.fs = fs;
        this.db = db;
        this.uid = uid;
    }

    /**
     * Startet die Live-Verbindung und wartet, bis alle Daten einmal da sind.
     * @param beiAenderung wird danach bei jeder Änderung aufgerufen (eigene und von anderen Geräten)
     * @param beiFehler    Fehler, die erst später auftreten, z. B. wenn der Server eine Änderung ablehnt
     */
    async verbinden(beiAenderung, beiFehler) {
        this.#beiFehler = beiFehler;
        let vomServer = false;
        const beobachte = (ziel, name, lesen) => new Promise((fertig, fehler) => {
            let erster = true;
            this.#beobachter.push(this.fs.onSnapshot(ziel, snap => {
                this.#daten.set(name, lesen(snap));
                if (!snap.metadata.fromCache) vomServer = true;
                if (erster) {
                    erster = false;
                    fertig();
                } else {
                    beiAenderung();
                }
            }, e => (erster ? fehler(e) : beiFehler(e))));
        });
        await Promise.all([
            beobachte(this.#benutzer(), 'benutzer', d => (d.exists() ? d.data() : null)),
            ...SAMMLUNGEN.map(s => beobachte(this.#sammlung(s), s, snap => snap.docs.map(d => ({ ...d.data(), id: d.id })))),
        ]);
        // Ohne Netz und ohne Kopie auf dem Gerät liefert Firestore leere Listen – das sähe aus, als wären alle Daten weg
        if (!vomServer && SAMMLUNGEN.every(s => this.#daten.get(s).length === 0)) {
            throw Object.assign(new Error('Keine Verbindung zur Cloud'), { code: 'unavailable' });
        }
    }

    trennen() {
        this.#beobachter.forEach(beenden => beenden());
        this.#beobachter = [];
        this.#daten.clear();
    }

    #benutzer() {
        return this.fs.doc(this.db, 'users', this.uid);
    }

    #sammlung(name) {
        return this.fs.collection(this.db, 'users', this.uid, name);
    }

    #ref(name, id) {
        return id ? this.fs.doc(this.#sammlung(name), String(id)) : this.fs.doc(this.#sammlung(name));
    }

    /**
     * Firestore übernimmt eine Änderung sofort auf dem Gerät und lädt sie im Hintergrund hoch. Kurz auf den Server
     * warten, damit Fehler (z. B. fehlende Rechte) gleich beim Speichern erscheinen – aber ohne Netz nicht hängen bleiben.
     */
    async #senden(auftrag) {
        let gewartet = false;
        auftrag.catch(e => gewartet && this.#beiFehler(e));
        await Promise.race([auftrag, new Promise(r => setTimeout(r, navigator.onLine ? WARTEN_MS : 0))]);
        gewartet = true;
    }

    async liste(name) {
        return [...(this.#daten.get(name) ?? [])];
    }

    async schreibe(name, eintrag) {
        const { id, ...daten } = eintrag;
        const ref = this.#ref(name, id);
        await this.#senden(this.fs.setDoc(ref, daten));
        return { ...daten, id: ref.id };
    }

    /** Viele Einträge auf einmal: ein Paket statt einzelner Anfragen. */
    async schreibeAlle(name, eintraege) {
        for (let i = 0; i < eintraege.length; i += PAKET) {
            const paket = this.fs.writeBatch(this.db);
            for (const { id, ...daten } of eintraege.slice(i, i + PAKET)) paket.set(this.#ref(name, id), daten);
            await this.#senden(paket.commit());
        }
    }

    async entferne(name, id) {
        await this.#senden(this.fs.deleteDoc(this.#ref(name, id)));
    }

    async ladeDoc() {
        return this.#daten.get('benutzer') ?? null;
    }

    async schreibeDoc(daten) {
        await this.#senden(this.fs.setDoc(this.#benutzer(), daten, { merge: true }));
    }
}
