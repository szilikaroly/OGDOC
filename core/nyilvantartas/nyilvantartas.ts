/**
 * NYILVÁNTARTÁS — melyik eset melyik betegé, és hol fekszik.
 *
 * Ez az, amiből a jogosultság számolódik, ezért a lelet felnyitása ELŐTT
 * olvasható kell legyen. Betegazonosító emiatt nem állhat benne nyíltan:
 *
 *   · az ESEMÉNYEK (felvétel, áthelyezés, elbocsátás) csak álnevesített
 *     azonosítókat, helyet, időt és a dolgozók nevét tartalmazzák;
 *   · a NÉV, a SZÜLETÉSI DÁTUM és a TAJ a beteg saját titkosított láncában áll
 *     (`beteg.…`), ugyanabban a tárolóban, mint az esetek;
 *   · a kettős felvétel kiszűréséhez KULCSOS LENYOMAT kell belőlük: egyezést
 *     mutat, de kulcs nélkül nem fejthető vissza.
 *
 * AZ ÁLLAPOT AZ ESEMÉNYEKBŐL SZÁMOLÓDIK. Hol fekszik a beteg, és nyitott-e az
 * eset, azt nem tároljuk külön: két igazságból az egyik mindig elavul.
 */
import { createHmac } from "node:crypto";
import type { Fekves } from "../auth/csoport.ts";
import type { HelyKeszlet } from "../fekvo/hely.ts";
import { adtRogzitheto, type AdtEsemeny } from "../fekvo/adt.ts";

/** Ami a BETEGÉ, nem az eseté: minden esetében ugyanaz, egy helyen tárolva. */
export const BETEG_MEZOK = ["patient.name", "patient.birthDate", "patient.taj"];

/** Ahová beteg felvehető. A részleg és a tágabb szintek nem ellátóhelyek. */
const ELLATOHELY = ["osztaly", "alosztaly", "szoba", "agy"];

export interface Bejegyzes extends AdtEsemeny {
  eset: string;
  /** Ki vitte be; nem feltétlenül az, aki elrendelte. */
  rogzitette: string;
}

export interface Jel { taj?: string; nev?: string; szul?: string }

export interface NyilvantartasAllapot {
  format: 1;
  esemenyek: Bejegyzes[];
  /** Betegenként a kulcsos lenyomatok. */
  jelek: Record<string, Jel>;
}

export interface NyilvantartasTar {
  load(): NyilvantartasAllapot | null;
  save(a: NyilvantartasAllapot): void;
}

export interface Eset {
  id: string;
  beteg: string;
  felvetel: string;
  /** Ahol most fekszik, vagy lezárt esetnél ahol utoljára feküdt. */
  hely: string;
  lezarva: string | null;
  fekvesek: Fekves[];
}

export interface Azonositok { nev?: string | null; szuletes?: string | null; taj?: string | null }

/**
 * TAJ: kilenc számjegy, az utolsó ellenőrző. Az első nyolc a páratlan helyen
 * 3-mal, a páros helyen 7-tel szorozva; az összeg tízes maradéka a kilencedik.
 * A csupa nulla átmenne rajta, de az kitöltő érték, nem azonosító.
 */
export function tajSzam(nyers: string): string {
  const t = nyers.replace(/[\s-]/g, "");
  if (!/^\d{9}$/.test(t)) throw new Error("A TAJ-szám kilenc számjegy.");
  const ossz = [...t.slice(0, 8)].reduce((s, c, i) => s + Number(c) * (i % 2 ? 7 : 3), 0);
  if (ossz % 10 !== Number(t[8]) || /^0+$/.test(t)) {
    throw new Error("Hibás TAJ-szám: az ellenőrző számjegy nem egyezik. Valószínűleg elírás.");
  }
  return t;
}

const nevAlak = (s: string) =>
  s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\bdr\b\.?/g, "").replace(/[^\p{L}\d]+/gu, " ").trim();

export type Egyezes =
  | { fajta: "nincs" }
  /** Ugyanaz a TAJ. Másik beteg nem lehet. */
  | { fajta: "taj"; beteg: string; nevElter: boolean }
  /** Ugyanaz a TAJ, de más születési dátum: valamelyik elírás. */
  | { fajta: "tajElteres" }
  /** Azonos név és születési dátum: lehet ugyanaz, lehet névrokon. */
  | { fajta: "nev"; betegek: string[] };

export class Nyilvantartas {
  private tar: NyilvantartasTar;
  private helyek: HelyKeszlet;
  private kulcs: Buffer;
  private a: NyilvantartasAllapot;

  constructor(tar: NyilvantartasTar, helyek: HelyKeszlet, kulcs: Buffer) {
    this.tar = tar;
    this.helyek = helyek;
    this.kulcs = kulcs;
    const a = tar.load() ?? { format: 1, esemenyek: [], jelek: {} };
    if (a.format !== 1) throw new Error(`Ismeretlen nyilvántartás-formátum: ${a.format}`);
    this.a = a;
  }

  /** A lemezre írás ELŐBB, a memória utána: sikertelen mentés nem látszik megtörténtnek. */
  private ment(a: NyilvantartasAllapot): void {
    this.tar.save(a);
    this.a = a;
  }

  esetek(): Eset[] {
    const map = new Map<string, Eset>();
    for (const e of this.a.esemenyek) {
      if (e.tipus === "A01") {
        map.set(e.eset, { id: e.eset, beteg: e.beteg, felvetel: e.mikor, hely: e.hova!, lezarva: null,
          fekvesek: [{ caseId: e.eset, hely: e.hova!, tol: e.mikor, ig: null }] });
        continue;
      }
      const x = map.get(e.eset)!;
      x.fekvesek.at(-1)!.ig = e.mikor;
      if (e.tipus === "A03") { x.lezarva = e.mikor; continue; }
      x.hely = e.hova!;
      x.fekvesek.push({ caseId: e.eset, hely: e.hova!, tol: e.mikor, ig: null });
    }
    return [...map.values()];
  }

  eset(id: string): Eset | null {
    return this.esetek().find((e) => e.id === id) ?? null;
  }

  /**
   * AMIBŐL AZ ELLÁTÁSI KAPCSOLAT SZÁMOLÓDIK. A beteg saját lánca is itt van:
   * aki az esetet elláthatja, annak a nevét és a születési dátumát is látnia kell.
   */
  fekvesek(): Fekves[] {
    return this.esetek().flatMap((e) => e.fekvesek.flatMap((f) => [f, { ...f, caseId: e.beteg }]));
  }

  /** Miért nem vehető fel ide beteg; `null`, ha felvehető. */
  helyGond(hely: string, kiveve?: string): string | null {
    const h = this.helyek.helyek.find((x) => x.id === hely);
    if (!h) return "Nincs ilyen hely.";
    if (!ELLATOHELY.includes(h.fajta)) return `${h.nev}: ide nem vehető fel beteg, válasszon osztályt, szobát vagy ágyat.`;
    if (h.fajta !== "agy") return null;
    const rajta = this.esetek().filter((e) => !e.lezarva && e.hely === hely && e.id !== kiveve).length;
    // Rooming-in ágyon az újszülött külön beteg, ezért kettő fér rá.
    return rajta >= (h.roomingIn ? 2 : 1) ? `${h.nev}: ez az ágy foglalt.` : null;
  }

  /* ── KETTŐS FELVÉTEL ─────────────────────────────────────────────── */

  private hmac(fajta: string, ertek: string): string {
    return createHmac("sha256", this.kulcs).update(`${fajta}\n${ertek}`).digest("hex");
  }

  private jel(x: Azonositok): Jel {
    return {
      ...(x.taj ? { taj: this.hmac("taj", x.taj) } : {}),
      ...(x.nev ? { nev: this.hmac("nev", nevAlak(x.nev)) } : {}),
      ...(x.szuletes ? { szul: this.hmac("szul", x.szuletes.slice(0, 10)) } : {}),
    };
  }

  egyezes(x: Azonositok, kiveve?: string): Egyezes {
    const j = this.jel(x);
    const masok = Object.entries(this.a.jelek).filter(([b]) => b !== kiveve);
    const taj = j.taj && masok.find(([, m]) => m.taj === j.taj);
    if (taj) {
      const [beteg, m] = taj;
      if (j.szul && m.szul && j.szul !== m.szul) return { fajta: "tajElteres" };
      return { fajta: "taj", beteg, nevElter: Boolean(j.nev && m.nev && j.nev !== m.nev) };
    }
    // Két KÜLÖNBÖZŐ TAJ két ember, akkor is, ha a nevük és a születésnapjuk azonos.
    const nev = j.nev && j.szul
      ? masok.filter(([, m]) => m.nev === j.nev && m.szul === j.szul && !(j.taj && m.taj)) : [];
    return nev.length ? { fajta: "nev", betegek: nev.map(([b]) => b) } : { fajta: "nincs" };
  }

  azonositokRogzit(beteg: string, x: Azonositok): void {
    this.ment({ ...this.a, jelek: { ...this.a.jelek, [beteg]: this.jel(x) } });
  }

  /** Kriptográfiai törlés után a lenyomat sem maradhat: a beteg különben felismerhető lenne. */
  azonositokTorol(beteg: string): void {
    const { [beteg]: _, ...jelek } = this.a.jelek;
    this.ment({ ...this.a, jelek });
  }

  /* ── ESEMÉNYEK ───────────────────────────────────────────────────── */

  /** Rögzít, vagy megmondja, miért nem lehet. */
  rogzit(e: Bejegyzes): string | null {
    const itelet = adtRogzitheto(e);
    if (!itelet.rogzitheto) return itelet.miert;
    const x = this.eset(e.eset);
    if (e.tipus === "A01") {
      if (x) return "Ez az esetazonosító már foglalt.";
    } else {
      if (!x) return "Nincs ilyen eset.";
      if (x.lezarva) return "Az eset már lezárult.";
      if (e.honnan !== x.hely) return "A beteg időközben máshová került. Frissítse az esetet.";
      if (Date.parse(e.mikor) < Date.parse(x.fekvesek.at(-1)!.tol)) return "Az időpont korábbi az előző eseménynél.";
    }
    const gond = e.tipus === "A03" ? null : this.helyGond(e.hova!, e.eset);
    if (gond) return gond;
    this.ment({ ...this.a, esemenyek: [...this.a.esemenyek, e] });
    return null;
  }

  /** Csak a félbemaradt felvételhez: az eset, amelynek az adatai nem mentődtek, nem jött létre. */
  felvetelVissza(eset: string, ujBeteg: string | null): void {
    const jelek = { ...this.a.jelek };
    if (ujBeteg) delete jelek[ujBeteg];
    this.ment({ ...this.a, esemenyek: this.a.esemenyek.filter((e) => e.eset !== eset), jelek });
  }
}
