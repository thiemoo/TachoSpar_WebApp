// Datenzugriff, unabhängig von der Speichertechnik (wie PendlerRepository in Java).
//
// Zwei Umsetzungen mit denselben Methoden:
//  - FirestoreSpeicher: Cloud Firestore, Daten pro Benutzer unter users/{uid}/…
//  - LokalerSpeicher:   localStorage im Browser – für den Start ohne Firebase-Projekt
//
// Firestore-Aufbau (gleich nutzbar für die spätere Android-App):
//   users/{uid}                    { einstellungen: {...} }
//   users/{uid}/tankbelege/{id}    { datum: "2026-11-04", betragEur, liter, kmStand, vollgetankt }
//   users/{uid}/fahrten/{id}       { datum, verkehrsmittel: "AUTO" | "ZUG", km, notiz, privat, erstellt }
//   users/{uid}/ticketpreise/{id}  { gueltigAb, preisEur }
//   users/{uid}/orte/{id}          { name, adresse, lat, lon }

import { STANDARD_EINSTELLUNGEN, einstellungen as pruefeEinstellungen } from './rechner.js';

export const SAMMLUNGEN = ['tankbelege', 'fahrten', 'ticketpreise', 'orte'];

/** Sortierung wie in der Desktop-App: neueste zuerst. */
const SORTIERUNG = {
    tankbelege: (a, b) => b.datum.localeCompare(a.datum) || b.kmStand - a.kmStand,
    fahrten: (a, b) => b.datum.localeCompare(a.datum) || (b.erstellt ?? 0) - (a.erstellt ?? 0),
    ticketpreise: (a, b) => b.gueltigAb.localeCompare(a.gueltigAb),
    orte: (a, b) => a.name.localeCompare(b.name, 'de', { sensitivity: 'base' }),
};

/** Gemeinsame Methoden; Unterklassen liefern liste/schreibe/entferne/ladeDoc/schreibeDoc. */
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
    async speichereOrt(ort) {
        const gleich = (await this.liste('orte')).find(o => o.name.toLowerCase() === ort.name.toLowerCase());
        return this.schreibe('orte', { ...ort, id: ort.id ?? gleich?.id ?? null });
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

    /** Übernimmt einen Export; vorhandene Einträge bleiben, gleiche IDs werden überschrieben. */
    async importieren(daten) {
        if (daten?.format !== 'fahrtkosten-tracker') throw new Error('Das ist keine Sicherung von TachoSpar.');
        let anzahl = 0;
        for (const s of SAMMLUNGEN) {
            for (const eintrag of daten[s] ?? []) {
                await this.schreibe(s, eintrag);
                anzahl++;
            }
        }
        if (daten.einstellungen) await this.speichereEinstellungen({ ...STANDARD_EINSTELLUNGEN, ...daten.einstellungen });
        return anzahl;
    }

    async #sortiert(name) {
        return (await this.liste(name)).sort(SORTIERUNG[name]);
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
        const liste = this.#lesen(name);
        const mitId = { ...eintrag, id: eintrag.id ?? crypto.randomUUID() };
        const i = liste.findIndex(e => e.id === mitId.id);
        if (i >= 0) liste[i] = mitId; else liste.push(mitId);
        this.#schreiben(name, liste);
        return mitId;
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

export class FirestoreSpeicher extends Speicher {
    art = 'firebase';

    /**
     * @param fs   die Firestore-Funktionen (collection, doc, getDocs, …) aus dem Firebase-SDK
     * @param db   Firestore-Instanz
     * @param uid  angemeldeter Benutzer
     */
    constructor(fs, db, uid) {
        super();
        this.fs = fs;
        this.db = db;
        this.uid = uid;
    }

    #sammlung(name) {
        return this.fs.collection(this.db, 'users', this.uid, name);
    }

    async liste(name) {
        const snap = await this.fs.getDocs(this.#sammlung(name));
        return snap.docs.map(d => ({ ...d.data(), id: d.id }));
    }

    async schreibe(name, eintrag) {
        const { id, ...daten } = eintrag;
        const ref = id ? this.fs.doc(this.#sammlung(name), String(id)) : this.fs.doc(this.#sammlung(name));
        await this.fs.setDoc(ref, daten);
        return { ...daten, id: ref.id };
    }

    async entferne(name, id) {
        await this.fs.deleteDoc(this.fs.doc(this.#sammlung(name), id));
    }

    async ladeDoc() {
        const snap = await this.fs.getDoc(this.fs.doc(this.db, 'users', this.uid));
        return snap.exists() ? snap.data() : null;
    }

    async schreibeDoc(daten) {
        await this.fs.setDoc(this.fs.doc(this.db, 'users', this.uid), daten, { merge: true });
    }
}
