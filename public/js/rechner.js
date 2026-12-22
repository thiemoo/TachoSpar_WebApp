// Rechenlogik – 1:1 aus dem Java-Modul `core` übernommen (Kostenrechner, Monatsauswertung, KmStandPruefung,
// Polyline, Koordinate). Reines JavaScript ohne Abhängigkeiten, damit es auch in Tests und später woanders läuft.
//
// Datumsangaben sind Texte „JJJJ-MM-TT“, Monate „JJJJ-MM“. Beide lassen sich direkt als Text vergleichen.
// „Unbekannt“ ist null (statt Java-OptionalDouble) bzw. NaN, wo Java NaN nutzt.

// ---------- Datum ----------

export function monatVon(datum) {
    return datum.slice(0, 7);
}

export function naechsterMonat(monat) {
    let [j, m] = monat.split('-').map(Number);
    m++;
    if (m > 12) { m = 1; j++; }
    return `${j}-${String(m).padStart(2, '0')}`;
}

export function monatsende(monat) {
    const [j, m] = monat.split('-').map(Number);
    const tage = new Date(Date.UTC(j, m, 0)).getUTCDate();
    return `${monat}-${String(tage).padStart(2, '0')}`;
}

export function heute() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function aktuellerMonat() {
    return monatVon(heute());
}

// ---------- Datenmodell: Prüfen wie die Java-Records ----------

/** Prüft und normalisiert einen Tankbeleg; wirft Error mit verständlichem Text. */
export function tankbeleg({ id = null, datum, betragEur, liter, kmStand, vollgetankt = false }) {
    if (!datum) throw new Error('Datum fehlt');
    if (!(betragEur > 0)) throw new Error('Betrag muss größer als 0 sein');
    if (!(liter > 0)) throw new Error('Liter müssen größer als 0 sein');
    if (!(kmStand >= 0)) throw new Error('km-Stand darf nicht negativ sein');
    return { id, datum, betragEur, liter, kmStand, vollgetankt: !!vollgetankt };
}

/**
 * Eine Fahrt. km: bei Autofahrten Pflicht (> 0), bei Zugfahrten optional (0 = unbekannt).
 * privat: keine Pendelfahrt – zählt nicht im Pendel-Vergleich.
 * kmStand: optional, nur bei Autofahrten – Tachostand am Ende der Fahrt (null = nicht eingetragen).
 */
export function fahrt({ id = null, datum, verkehrsmittel, km = 0, notiz = '', privat = false, erstellt, kmStand = null }) {
    if (!datum) throw new Error('Datum fehlt');
    if (verkehrsmittel !== 'AUTO' && verkehrsmittel !== 'ZUG') throw new Error('Verkehrsmittel fehlt');
    if (verkehrsmittel === 'AUTO' && !(km > 0)) throw new Error('Strecke muss größer als 0 km sein');
    if (km < 0) throw new Error('Strecke darf nicht negativ sein');
    const stand = verkehrsmittel === 'AUTO' && kmStand > 0 ? kmStand : null;
    if (stand !== null && !Number.isInteger(stand)) throw new Error('km-Stand muss eine ganze Zahl sein');
    return { id, datum, verkehrsmittel, km: km || 0, notiz: (notiz ?? '').trim(), privat: !!privat,
        erstellt: erstellt ?? Date.now(), kmStand: stand };
}

const neuester = liste => liste.reduce((a, b) =>
    (!a || b.datum > a.datum || (b.datum === a.datum && b.kmStand > a.kmStand) ? b : a), null);

/** Alle bekannten km-Stände aus Fahrten und Tankbelegen als {kmStand, datum, quelle}. */
function kmStaende(fahrten, belege, ohneId) {
    return {
        ausFahrten: fahrten
            .filter(f => f.kmStand > 0 && (ohneId == null || f.id !== ohneId))
            .map(f => ({ kmStand: f.kmStand, datum: f.datum, quelle: 'Fahrt' })),
        ausBelegen: belege
            .filter(b => b.kmStand > 0)
            .map(b => ({ kmStand: b.kmStand, datum: b.datum, quelle: 'Tankbeleg' })),
    };
}

/** Neuester bekannter km-Stand überhaupt (Fahrt oder Tankbeleg), z. B. für die Übersicht; null ohne Angaben. */
export function aktuellerKmStand(fahrten, belege) {
    const { ausFahrten, ausBelegen } = kmStaende(fahrten, belege, null);
    return neuester([...ausFahrten, ...ausBelegen]);
}

/**
 * Ausgangspunkt, um aus dem km-Stand am Ende einer Fahrt am `datum` die Strecke zu berechnen.
 *
 * Grundsätzlich zählt das Ende der letzten Fahrt mit km-Stand – es ist der Start der neuen Fahrt.
 * Ein Tankbeleg zählt nur, wenn es keine solche Fahrt gibt oder er an einem späteren Tag liegt als sie
 * (aber vor dem Tag der neuen Fahrt). Ein Tankbeleg am selben Tag liegt meist mitten in der Fahrt;
 * würde man von ihm aus rechnen, fiele die Strecke bis zur Tankstelle weg.
 *
 * `ohneKmStand` zählt die Autofahrten zwischen Ausgangspunkt und neuer Fahrt, für die kein km-Stand
 * eingetragen ist: ihre km stecken in der Differenz mit drin (bei einem Tankbeleg auch die vom selben Tag).
 *
 * @param ohneId Fahrt, die gerade bearbeitet wird – zählt weder als Ausgangspunkt noch als Fahrt dazwischen
 * @param neu    km-Stand am Ende der neuen Fahrt, falls bekannt: Fahrten vom selben Tag mit höherem Stand kamen
 *               danach und scheiden als Ausgangspunkt aus (sonst ergäbe die erste von zwei Fahrten minus-km)
 * @returns {{kmStand, datum, quelle: 'Fahrt' | 'Tankbeleg', ohneKmStand: number} | null}
 */
export function kmStandVorFahrt(fahrten, belege, datum, ohneId = null, neu = null) {
    const { ausFahrten, ausBelegen } = kmStaende(fahrten, belege, ohneId);
    const f = neuester(ausFahrten.filter(s => s.datum < datum || (s.datum === datum && (neu === null || s.kmStand < neu))));
    const b = neuester(ausBelegen.filter(s => s.datum <= datum));
    let start = f ?? b;
    if (f && b && b.datum > f.datum && b.datum < datum) start = b;
    if (!start) return null;
    // Bei einem Tankbeleg zählen auch Autofahrten vom selben Tag: getankt wird meist unterwegs
    const nachStart = x => (start.quelle === 'Tankbeleg' ? x.datum >= start.datum : x.datum > start.datum);
    const dazwischen = fahrten.filter(x => x.verkehrsmittel === 'AUTO' && !(x.kmStand > 0)
        && (ohneId == null || x.id !== ohneId) && nachStart(x) && x.datum <= datum);
    return { ...start, ohneKmStand: dazwischen.length, kmOhneStand: dazwischen.reduce((s, x) => s + x.km, 0) };
}

/**
 * Strecke einer Fahrt aus dem km-Stand an ihrem Ende: Tacho-Differenz seit dem Ausgangspunkt minus die
 * eingetragenen km der Autofahrten dazwischen ohne km-Stand. So ergeben alle Fahrten seit dem letzten
 * bekannten Stand zusammen genau das, was der Tacho anzeigt.
 * @returns {{start, seitStart: number, km: number} | null} km ≤ 0 heißt: passt nicht (Tippfehler?)
 */
export function streckeAusKmStand(neu, fahrten, belege, datum, ohneId = null) {
    const start = kmStandVorFahrt(fahrten, belege, datum, ohneId, neu);
    if (!start) return null;
    const seitStart = neu - start.kmStand;
    return { start, seitStart, km: Math.round((seitStart - start.kmOhneStand) * 10) / 10 };
}

/** Gespeicherter Ort für den Routenrechner. */
export function ort({ id = null, name, adresse = '', lat, lon }) {
    if (!(name ?? '').trim()) throw new Error('Name fehlt');
    const k = koordinate(lat, lon);
    return { id, name: name.trim(), adresse: adresse ?? '', lat: k.lat, lon: k.lon };
}

export function ticketpreis({ id = null, gueltigAb, preisEur }) {
    if (!gueltigAb) throw new Error('Gültig-ab-Datum fehlt');
    if (!(preisEur >= 0)) throw new Error('Preis darf nicht negativ sein');
    return { id, gueltigAb, preisEur };
}

export const STANDARD_EINSTELLUNGEN = Object.freeze({
    standardstreckeKm: 0, fixkostenAutoEurMonat: 0, verbrauchBordcomputerL100: 0,
    spritpreisEurProLiter: 0, ticketLaeuftSowieso: false,
});

export function einstellungen({ standardstreckeKm = 0, fixkostenAutoEurMonat = 0, verbrauchBordcomputerL100 = 0,
                                  spritpreisEurProLiter = 0, ticketLaeuftSowieso = false } = {}) {
    if (standardstreckeKm < 0) throw new Error('Standardstrecke darf nicht negativ sein');
    if (fixkostenAutoEurMonat < 0) throw new Error('Fixkosten dürfen nicht negativ sein');
    if (verbrauchBordcomputerL100 < 0 || verbrauchBordcomputerL100 > 50) {
        throw new Error('Verbrauch bitte in l/100 km zwischen 0 und 50 angeben');
    }
    if (spritpreisEurProLiter < 0 || spritpreisEurProLiter > 10) {
        throw new Error('Spritpreis bitte in €/Liter zwischen 0 und 10 angeben');
    }
    return { standardstreckeKm, fixkostenAutoEurMonat, verbrauchBordcomputerL100, spritpreisEurProLiter,
        ticketLaeuftSowieso: !!ticketLaeuftSowieso };
}

const kmBekannt = f => f.km > 0;
const preisProLiter = b => b.betragEur / b.liter;

// ---------- Kostenrechner ----------

/** Woher der Verbrauch kommt. */
export const Grundlage = Object.freeze({
    VOLLTANKUNGEN: 'VOLLTANKUNGEN', BORDCOMPUTER: 'BORDCOMPUTER', SCHAETZUNG: 'SCHAETZUNG', UNBEKANNT: 'UNBEKANNT',
});

const nachDatumUndKm = (a, b) => a.datum.localeCompare(b.datum) || a.kmStand - b.kmStand;

/**
 * Rechnet aus Belegen, Fahrten und Ticketpreisen die Monatskosten.
 *
 * Verbrauch (l/100 km), in dieser Reihenfolge:
 *  1. Volltankungen, sobald es zwei gibt: Liter von der ersten bis zur letzten Volltankung (nach km-Stand).
 *  2. Bordcomputer, wenn in den Einstellungen ein Verbrauch steht.
 *  3. Schätzung sonst: vom ersten bis zum letzten Beleg.
 * Liter zählen jeweils ab dem Beleg nach dem Startbeleg, denn dessen Sprit wurde vorher verfahren.
 *
 * Autokosten pro km = Verbrauch × Spritpreis des jeweiligen Monats. Spritpreis eines Monats: Durchschnitt (€/l)
 * der Belege in diesem Monat, sonst der letzte Beleg davor, sonst der Start-Spritpreis, sonst der erste Beleg danach.
 */
export class Kostenrechner {
    /**
     * @param festerVerbrauch optional: mit genau diesem Verbrauch (l/100 km) rechnen statt ihn zu ermitteln –
     *                        für die Spanne „berechnet bis Bordcomputer“, siehe kostenspanne()
     */
    constructor(belege, fahrten, ticketpreise, einst = STANDARD_EINSTELLUNGEN, festerVerbrauch = null) {
        this.einstellungen = einst;
        this.belegeNachDatum = [...belege].sort(nachDatumUndKm);
        this.fahrten = [...fahrten];
        this.preiseNachDatum = [...ticketpreise].sort((a, b) => a.gueltigAb.localeCompare(b.gueltigAb));

        const basis = basisBerechnen([...belege].sort((a, b) => a.kmStand - b.kmStand));
        /** Verbrauch allein aus den Tankbelegen (genau oder geschätzt), null ohne zwei passende Belege. */
        this.verbrauchAusBelegen = basis ? basis.liter / basis.deltaKm * 100 : null;
        this.verbrauchAusBelegenExakt = !!basis?.exakt;
        const bordcomputer = einst.verbrauchBordcomputerL100;
        if (festerVerbrauch > 0) {
            this.grundlage = Grundlage.BORDCOMPUTER;
            this.verbrauch = festerVerbrauch;
        } else if (basis && basis.exakt) {
            this.grundlage = Grundlage.VOLLTANKUNGEN;
            this.verbrauch = basis.liter / basis.deltaKm * 100;
        } else if (bordcomputer > 0) {
            this.grundlage = Grundlage.BORDCOMPUTER;
            this.verbrauch = bordcomputer;
        } else if (basis) {
            this.grundlage = Grundlage.SCHAETZUNG;
            this.verbrauch = basis.liter / basis.deltaKm * 100;
        } else {
            this.grundlage = Grundlage.UNBEKANNT;
            this.verbrauch = null;
        }
    }

    /** Verbrauch in l/100 km, null wenn unbekannt. */
    verbrauchLiterPro100Km() {
        return this.verbrauch;
    }

    /** Spritpreis (€/l) für einen Monat „JJJJ-MM“; null ohne Beleg und ohne Start-Spritpreis. */
    literpreisFuer(monat) {
        let euro = 0, liter = 0, letzterDavor = null;
        for (const b of this.belegeNachDatum) {
            const m = monatVon(b.datum);
            if (m === monat) {
                euro += b.betragEur;
                liter += b.liter;
            } else if (m < monat) {
                letzterDavor = b;
            }
        }
        if (liter > 0) return euro / liter;
        if (letzterDavor) return preisProLiter(letzterDavor);
        if (this.einstellungen.spritpreisEurProLiter > 0) return this.einstellungen.spritpreisEurProLiter;
        if (this.belegeNachDatum.length > 0) return preisProLiter(this.belegeNachDatum[0]);
        return null;
    }

    /**
     * Autokosten pro km. Mit Monat: Verbrauch × Spritpreis dieses Monats.
     * Ohne Monat: mit dem aktuellsten bekannten Spritpreis (neuester Beleg, sonst Start-Spritpreis).
     */
    autokostenProKm(monat) {
        if (monat === undefined) {
            if (this.belegeNachDatum.length === 0) {
                const sprit = this.einstellungen.spritpreisEurProLiter;
                return this.verbrauch !== null && sprit > 0 ? this.verbrauch / 100 * sprit : null;
            }
            return this.autokostenProKm(monatVon(this.belegeNachDatum[this.belegeNachDatum.length - 1].datum));
        }
        const preis = this.literpreisFuer(monat);
        if (this.verbrauch === null || preis === null) return null;
        return this.verbrauch / 100 * preis;
    }

    /**
     * Ticketpreis, der in diesem Monat galt: der jüngste Preis mit Gültig-ab bis Monatsende.
     * Vor dem ersten Preis gibt es kein Ticket (0 €). Kündigung: Preis 0 € ab dem Kündigungsdatum.
     */
    ticketpreisFuer(monat) {
        const ende = monatsende(monat);
        let preis = 0;
        for (const p of this.preiseNachDatum) {
            if (p.gueltigAb > ende) break;
            preis = p.preisEur;
        }
        return preis;
    }

    auswerten(monat) {
        let autoKm = 0, privatAutoKm = 0, zugKm = 0, privatZugKm = 0;
        let autoFahrten = 0, zugFahrten = 0, privatAutoFahrten = 0, privatZugFahrten = 0;
        let zugMitKm = 0, privatZugMitKm = 0;
        for (const f of this.fahrten) {
            if (monatVon(f.datum) !== monat) continue;
            const auto = f.verkehrsmittel === 'AUTO';
            if (f.privat) {
                if (auto) {
                    privatAutoKm += f.km;
                    privatAutoFahrten++;
                } else {
                    privatZugFahrten++;
                    if (kmBekannt(f)) {
                        privatZugKm += f.km;
                        privatZugMitKm++;
                    }
                }
            } else if (auto) {
                autoKm += f.km;
                autoFahrten++;
            } else {
                zugFahrten++;
                if (kmBekannt(f)) {
                    zugKm += f.km;
                    zugMitKm++;
                }
            }
        }
        const proKm = this.autokostenProKm(monat);
        const kmPreis = proKm ?? 0;
        const ticket = this.ticketpreisFuer(monat);
        const sowieso = this.einstellungen.ticketLaeuftSowieso;
        const standard = this.einstellungen.standardstreckeKm;
        const proPendelfahrt = proKm !== null && standard > 0 ? standard * kmPreis : NaN;
        return new Monatsauswertung({
            monat,
            autoKm, autoFahrten, zugFahrten,
            privatAutoKm, privatAutoFahrten, privatZugFahrten,
            zugKm, zugFahrtenMitKm: zugMitKm, privatZugKm, privatZugFahrtenMitKm: privatZugMitKm,
            autokostenBekannt: proKm !== null, autokostenProKm: kmPreis,
            autokosten: autoKm * kmPreis,
            privatAutokosten: privatAutoKm * kmPreis,
            ticketpreis: ticket, ticketLaeuftSowieso: sowieso,
            nurAuto: (autoKm + zugFahrten * standard) * kmPreis + (sowieso ? ticket : 0),
            nurZug: ticket,
            autokostenProPendelfahrt: proPendelfahrt,
        });
    }

    /** Alle Monate vom ersten Eintrag bis `bis` bzw. bis zum letzten Eintrag, falls der später liegt. Älteste zuerst. */
    alleMonate(bis) {
        const alle = [
            ...this.fahrten.map(f => monatVon(f.datum)),
            ...this.belegeNachDatum.map(b => monatVon(b.datum)),
            ...this.preiseNachDatum.map(p => monatVon(p.gueltigAb)),
        ].sort();
        if (alle.length === 0) return [];
        const letzter = alle[alle.length - 1];
        const ende = letzter > bis ? letzter : bis;
        const ergebnis = [];
        for (let m = alle[0]; m <= ende; m = naechsterMonat(m)) ergebnis.push(this.auswerten(m));
        return ergebnis;
    }
}

/**
 * Autokosten als Spanne: einmal mit dem Verbrauch aus den Tankbelegen, einmal mit dem Bordcomputer-Wert aus den
 * Einstellungen. Belege können täuschen (Tank nicht ganz voll, Beleg vergessen), der Bordcomputer auch –
 * die Wahrheit liegt meist dazwischen.
 *
 * @returns {{belege: Kostenrechner, bordcomputer: Kostenrechner} | null} null, wenn einer der beiden Werte fehlt
 *          oder sie praktisch gleich sind (weniger als 0,1 l/100 km Unterschied) – dann reicht eine Rechnung
 */
export function kostenspanne(belege, fahrten, ticketpreise, einst) {
    const bordcomputer = einst.verbrauchBordcomputerL100;
    const ausBelegen = new Kostenrechner(belege, fahrten, ticketpreise, einst, null);
    const verbrauch = ausBelegen.verbrauchAusBelegen;
    if (!(bordcomputer > 0) || verbrauch === null || Math.abs(verbrauch - bordcomputer) < 0.1) return null;
    return {
        belege: new Kostenrechner(belege, fahrten, ticketpreise, einst, verbrauch),
        bordcomputer: new Kostenrechner(belege, fahrten, ticketpreise, einst, bordcomputer),
    };
}

function basisBerechnen(b) {
    let ersteVoll = -1, letzteVoll = -1;
    b.forEach((beleg, i) => {
        if (beleg.vollgetankt) {
            if (ersteVoll < 0) ersteVoll = i;
            letzteVoll = i;
        }
    });
    if (ersteVoll >= 0 && letzteVoll > ersteVoll) {
        const exakt = summe(b, ersteVoll, letzteVoll, true);
        if (exakt.deltaKm > 0) return exakt;
    }
    if (b.length >= 2) {
        const schaetzung = summe(b, 0, b.length - 1, false);
        if (schaetzung.deltaKm > 0) return schaetzung;
    }
    return null;
}

function summe(b, start, ende, exakt) {
    let liter = 0;
    for (let i = start + 1; i <= ende; i++) liter += b[i].liter;
    return { deltaKm: b[ende].kmStand - b[start].kmStand, liter, exakt };
}

// ---------- Monatsauswertung ----------

/**
 * Ergebnis für einen Monat. Alle Pendel-Werte enthalten nur Pendelfahrten; Privatfahrten stehen getrennt
 * in den privat…-Feldern. Methoden mit `mitPrivat` rechnen sie wahlweise dazu:
 * Private Autofahrten kosten Sprit und zählen überall mit – auch bei „nur Zug“, denn z. B. „Kinder bringen“
 * ginge nicht mit dem Zug. Private Zugfahrten senken den Ticketpreis pro Fahrt.
 */
export class Monatsauswertung {
    constructor(felder) {
        Object.assign(this, felder);
    }

    gesamtFahrten() {
        return this.autoFahrten + this.zugFahrten;
    }

    privatFahrten() {
        return this.privatAutoFahrten + this.privatZugFahrten;
    }

    anteilAutoFahrten() {
        return this.gesamtFahrten() === 0 ? 0 : this.autoFahrten / this.gesamtFahrten();
    }

    /** Kündbares Ticket: ab wie vielen Pendel-Zugfahrten es günstiger ist als das Auto; null wenn nicht sinnvoll. */
    zugfahrtenBisTicketSichLohnt() {
        if (this.ticketLaeuftSowieso || Number.isNaN(this.autokostenProPendelfahrt) || this.autokostenProPendelfahrt <= 0) {
            return null;
        }
        return Math.ceil(this.ticketpreis / this.autokostenProPendelfahrt - 1e-9);
    }

    /** Was die Pendel-Zugfahrten mit dem Auto gekostet hätten (NaN wenn unbekannt). */
    durchZugGespart() {
        return Number.isNaN(this.autokostenProPendelfahrt) ? NaN : this.zugFahrten * this.autokostenProPendelfahrt;
    }

    autoKmGesamt(mitPrivat = false) {
        return this.autoKm + (mitPrivat ? this.privatAutoKm : 0);
    }

    autoFahrtenGesamt(mitPrivat = false) {
        return this.autoFahrten + (mitPrivat ? this.privatAutoFahrten : 0);
    }

    zugFahrtenGesamt(mitPrivat = false) {
        return this.zugFahrten + (mitPrivat ? this.privatZugFahrten : 0);
    }

    autokostenGesamt(mitPrivat = false) {
        return this.autokosten + (mitPrivat ? this.privatAutokosten : 0);
    }

    /** Tatsächliche Kosten: Autokosten + Ticketpreis. */
    gesamtkosten(mitPrivat = false) {
        return this.autokostenGesamt(mitPrivat) + this.ticketpreis;
    }

    /** Mit Privatfahrten auch private Zugfahrten mit bekannten Bahn-km, als wären sie mit dem Auto gefahren worden. */
    nurAutoGesamt(mitPrivat = false) {
        return this.nurAuto + (mitPrivat ? this.privatAutokosten + this.privatZugKm * this.autokostenProKm : 0);
    }

    nurZugGesamt(mitPrivat = false) {
        return this.nurZug + (mitPrivat ? this.privatAutokosten : 0);
    }

    zugKmGesamt(mitPrivat = false) {
        return this.zugKm + (mitPrivat ? this.privatZugKm : 0);
    }

    zugFahrtenMitKmGesamt(mitPrivat = false) {
        return this.zugFahrtenMitKm + (mitPrivat ? this.privatZugFahrtenMitKm : 0);
    }

    /** true, wenn für jede Zugfahrt km eingetragen sind. */
    zugKmVollstaendig(mitPrivat = false) {
        return this.zugFahrtenMitKmGesamt(mitPrivat) === this.zugFahrtenGesamt(mitPrivat);
    }

    /** Ticketpreis pro Bahn-km; NaN ohne Bahn-km. */
    ticketProZugKm(mitPrivat = false) {
        const km = this.zugKmGesamt(mitPrivat);
        return km > 0 ? this.ticketpreis / km : NaN;
    }

    /** Ticketpreis pro Zugfahrt; NaN ohne Zugfahrten. */
    ticketProZugfahrt(mitPrivat = false) {
        const n = this.zugFahrtenGesamt(mitPrivat);
        return n === 0 ? NaN : this.ticketpreis / n;
    }
}

// ---------- km-Stand-Prüfung ----------

/** Mehr km zwischen zwei Belegen ist für Pendler sehr ungewöhnlich. */
export const GROSSER_SPRUNG_KM = 3000;

const datumDe = d => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;
const ganzzahlDe = n => n.toLocaleString('de-DE', { maximumFractionDigits: 0 });

/**
 * Findet wahrscheinliche Tippfehler beim km-Stand (z. B. 15050 statt 150500).
 * Liefert eine Warnung (Text) oder null; speichern darf man trotzdem.
 */
export function pruefeKmStand(neu, alle) {
    const andere = alle.filter(b => neu.id == null || b.id !== neu.id);
    let davor = null, danach = null;
    for (const b of andere) {
        if (b.datum < neu.datum && (!davor || nachDatumUndKm(b, davor) > 0)) davor = b;
        if (b.datum > neu.datum && (!danach || nachDatumUndKm(b, danach) < 0)) danach = b;
    }
    if (davor && neu.kmStand < davor.kmStand) {
        return `Der km-Stand ${ganzzahlDe(neu.kmStand)} ist kleiner als beim früheren Beleg vom ${datumDe(davor.datum)} (${ganzzahlDe(davor.kmStand)} km).`;
    }
    if (danach && neu.kmStand > danach.kmStand) {
        return `Der km-Stand ${ganzzahlDe(neu.kmStand)} ist größer als beim späteren Beleg vom ${datumDe(danach.datum)} (${ganzzahlDe(danach.kmStand)} km).`;
    }
    if (davor && neu.kmStand - davor.kmStand > GROSSER_SPRUNG_KM) {
        return `Seit dem Beleg vom ${datumDe(davor.datum)} wären es ${ganzzahlDe(neu.kmStand - davor.kmStand)} km – das ist ungewöhnlich viel.`;
    }
    return null;
}

// ---------- Koordinaten und Polylinien ----------

const ERDRADIUS_KM = 6371.0;
const rad = g => g * Math.PI / 180;

export function koordinate(lat, lon) {
    if (!(lat >= -90 && lat <= 90)) throw new Error('Breitengrad außerhalb -90..90: ' + lat);
    if (!(lon >= -180 && lon <= 180)) throw new Error('Längengrad außerhalb -180..180: ' + lon);
    return { lat, lon };
}

/** Luftlinie in km (Haversine). Nur zum Sortieren von Treffern, nicht für die gefahrene Strecke. */
export function luftlinieKm(a, b) {
    const dLat = rad(b.lat - a.lat);
    const dLon = rad(b.lon - a.lon);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
    return 2 * ERDRADIUS_KM * Math.asin(Math.sqrt(h));
}

/** Treffer ({beschreibung, koordinate}) nach Luftlinie zu `naheBei` sortiert; ohne Bezugspunkt unverändert. */
export function nachEntfernung(treffer, naheBei) {
    if (!naheBei) return [...treffer];
    return [...treffer].sort((a, b) => luftlinieKm(a.koordinate, naheBei) - luftlinieKm(b.koordinate, naheBei));
}

/** Dekodiert eine Polylinie (Google-Format); precision = Nachkommastellen (5 bei Google, 6 oder 7 bei Transitous). */
export function dekodierePolyline(kodiert, precision) {
    const faktor = 10 ** precision;
    const punkte = [];
    let i = 0, lat = 0, lon = 0;
    while (i < kodiert.length) {
        const delta = [0, 0];
        for (let k = 0; k < 2; k++) {
            // BigInt nicht nötig: Werte passen bei realen Koordinaten in 53 Bit, Bit-Operationen aber nur in 32 –
            // deshalb mit Multiplikation statt Shift rechnen.
            let wert = 0, faktorBits = 1, b;
            do {
                if (i >= kodiert.length) throw new Error('Polylinie ist unvollständig');
                b = kodiert.charCodeAt(i++) - 63;
                wert += (b & 0x1f) * faktorBits;
                faktorBits *= 32;
            } while (b >= 0x20);
            delta[k] = wert % 2 === 1 ? -(wert + 1) / 2 : wert / 2;
        }
        lat += delta[0];
        lon += delta[1];
        punkte.push({ lat: lat / faktor, lon: lon / faktor });
    }
    return punkte;
}

/** Länge der Linie in km. */
export function polylineLaengeKm(kodiert, precision) {
    const p = dekodierePolyline(kodiert, precision);
    let km = 0;
    for (let i = 1; i < p.length; i++) km += luftlinieKm(p[i - 1], p[i]);
    return km;
}
