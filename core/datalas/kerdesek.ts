/**
 * DATÁLÁSI KÉRDÉSEK — amikor a terhességi korra rá kell kérdezni.
 *
 * A kort a sorrend dönti el (`calc.datalas.*`). Ez a réteg azt keresi, ami
 * mellett a sorrend rossz számot adhat: 44 hétnél régebbi utolsó menstruáció,
 * hiányos IVF- vagy CRL-adat, és a mért méret meg a dátum jelentős eltérése.
 *
 * KÉRDEZ, NEM JAVÍT. Egy eltérés mögött téves dátum, elírt mérés és
 * növekedési zavar is állhat; ha a rendszer magától átdatálna, a növekedésben
 * elmaradt magzat egyszerűen fiatalabbnak látszana.
 */
import { readFileSync } from "node:fs";
import type { CaseState, Lang } from "../types.ts";
import type { Registry, RegistryIssue } from "../registry.ts";
import type { PanaszJelzes } from "../complaints/jelzesek.ts";
import { resolve, usable } from "../derive/resolve.ts";
import { CALC_BY_ID } from "../calc/defs.ts";

/** `eddigNap`: a sáv utolsó napja, beleértve. `tobbMint`: ennél nagyobb eltérés kérdez. */
interface Sav { eddigNap: number | null; tobbMint: number }

export interface DatalasSzabalyok {
  id: string;
  menstruacio: { maxHet: number };
  elteres: {
    crl: Sav[];
    biometria: Sav[];
    forras: { elsodleges: string; megnezve: string; note?: string };
    verification: "primary" | "secondary" | "assumed";
    alairas: null;
  };
}

export function loadDatalasSzabalyok(path: string): DatalasSzabalyok {
  return JSON.parse(readFileSync(path, "utf8")) as DatalasSzabalyok;
}

const NAP = 86_400_000;
const ASSZISZTALT = ["ivf", "icsi", "fet"];

const SZOVEG = {
  hu: {
    regi: "Régi utolsó menstruáció",
    regiMiert: (h: number, max: number) => `eszerint a terhesség ${h} hetes, ez több mint ${max} hét`,
    regiTeendo: "Kérdezze meg újra az utolsó menstruáció napját, és ellenőrizze ultrahanggal.",
    ivf: "Hiányos transzferadat",
    ivfMiert: "asszisztált reprodukcióból fogant, de a transzfer napja vagy az embriókor hiányzik",
    ivfTeendo: "Rögzítse mindkettőt: a terhességi kor addig más forrásból számol.",
    zarva: "A pontosabb forrás még nem számol",
    zarvaMiert: "van teljes IVF- vagy CRL-adat, de a sorrend számítása aláírásra vár, ezért a kor nem ebből jön",
    zarvaTeendo: "Számolja ki a terhességi kort a pontosabb forrásból is.",
    crlNap: "Hiányzik a CRL-mérés napja",
    crlNapMiert: "első trimeszteri CRL van, de a vizsgálat napja nélkül nem datál",
    crlNapTeendo: "Rögzítse, melyik napon mérték.",
    crlMasik: "A CRL-mérés nem datál",
    crlMasikMiert: "van korai CRL-mérés, de nincs kijelölve a terminust adó mérésnek",
    crlMasikTeendo: "Ha ez adja a terminust, írja be az első trimeszteri CRL mezőbe, a vizsgálat napjával.",
    elter: "A magzati méret és a dátum eltér",
    crlMiert: (crl: string, masik: string, mi: string, n: number, h: number) =>
      `a CRL napján a méret szerint ${crl}, ${mi} szerint ${masik}: ${n} nap eltérés (határ: több mint ${h})`,
    lmp: "az utolsó menstruáció", transzfer: "a transzfer napja",
    crlTeendo: "Ellenőrizze a dátumot, a mérés napját és a betegazonosságot. A kor a sorrend szerinti forrásból számol tovább.",
    bioMiert: (uh: string, kor: string, n: number, h: number) =>
      `a fejkörfogat és a combcsont szerint ${uh}, a terhességi kor akkor ${kor}: ${n} nap eltérés (határ: több mint ${h})`,
    bioTeendo: "Ellenőrizze a datálást és a mérést, és mérlegelje a növekedési zavart. A kort ez a mérés nem írja át.",
    kor: (nap: number) => `${Math.floor(nap / 7)} hét ${nap % 7} nap`,
  },
  en: {
    regi: "Old last menstrual period",
    regiMiert: (h: number, max: number) => `this makes the pregnancy ${h} weeks, more than ${max} weeks`,
    regiTeendo: "Ask for the last menstrual period again and check by ultrasound.",
    ivf: "Incomplete transfer data",
    ivfMiert: "conceived by assisted reproduction, but the transfer date or embryo age is missing",
    ivfTeendo: "Record both: until then gestational age uses another source.",
    zarva: "The more accurate source is not used yet",
    zarvaMiert: "complete IVF or CRL data exist, but the source order awaits signature, so gestational age does not use them",
    zarvaTeendo: "Also work out gestational age from the more accurate source.",
    crlNap: "CRL scan date missing",
    crlNapMiert: "a first-trimester CRL is recorded, but it cannot date without the scan date",
    crlNapTeendo: "Record the day it was measured.",
    crlMasik: "The CRL measurement does not date",
    crlMasikMiert: "there is an early CRL, but it is not marked as the dating scan",
    crlMasikTeendo: "If it sets the due date, enter it in the first-trimester CRL field with the scan date.",
    elter: "Fetal size and dates differ",
    crlMiert: (crl: string, masik: string, mi: string, n: number, h: number) =>
      `on the scan day ${crl} by size, ${masik} by ${mi}: ${n} days apart (limit: more than ${h})`,
    lmp: "last menstrual period", transzfer: "transfer date",
    crlTeendo: "Check the date, the scan day and patient identity. Gestational age keeps using the source given by the order.",
    bioMiert: (uh: string, kor: string, n: number, h: number) =>
      `${uh} by head circumference and femur length, gestational age then ${kor}: ${n} days apart (limit: more than ${h})`,
    bioTeendo: "Check the dating and the measurement, and consider a growth disorder. This scan does not change gestational age.",
    kor: (nap: number) => `${Math.floor(nap / 7)} weeks ${nap % 7} days`,
  },
};

const hatar = (savok: Sav[], nap: number) =>
  savok.find((s) => s.eddigNap === null || nap <= s.eddigNap)!.tobbMint;

export function datalasKerdesek(
  reg: Registry, sz: DatalasSzabalyok, state: CaseState, lang: Lang = "hu",
): PanaszJelzes[] {
  if (usable(reg, state, "ctx.pregnant") !== "pos") return [];
  const T = SZOVEG[lang];
  const out: PanaszJelzes[] = [];
  const nap = (id: string) => {
    const t = Date.parse(String(usable(reg, state, id) ?? ""));
    return Number.isFinite(t) ? t / NAP : null;
  };
  const szam = (id: string) => {
    const v = usable(reg, state, id);
    return typeof v === "number" ? v : null;
  };
  const kerdez = (id: string, cim: string, miert: string, teendo: string, forras?: string) =>
    out.push({ id: `datalas:${id}`, fajta: "datalas", allapot: "kerdezendo", cim, miert, teendo,
      alairatlan: forras !== undefined, forras });

  const lmp = nap("ctx.lmp"), transzfer = nap("ctx.ivfTransferDate"), embrio = szam("ctx.ivfEmbryoAge");
  // Aláírásig a kezdőnap az utolsó menstruáció, bármilyen pontosabb adat van.
  const nyitva = CALC_BY_ID.get("calc.datalas.kezdet")!.verified;
  const forras = nyitva ? usable(reg, state, "ctx.gaSource") : lmp !== null ? "lmp" : null;
  const kezdet = nap("ctx.gaStart");

  // 1. Régi utolsó menstruáció, ha ebből számol a kor.
  const most = Math.floor(Date.parse(state.ctx.now) / NAP);
  if (forras === "lmp" && lmp !== null && most - lmp > sz.menstruacio.maxHet * 7) {
    kerdez("regi-menstruacio", T.regi,
      T.regiMiert(Math.floor((most - lmp) / 7), sz.menstruacio.maxHet), T.regiTeendo);
  }

  // 2. Van pontosabb forrás, csak hiányos: a sorrend némán a következőre lépne.
  const fogamzas = usable(reg, state, "ctx.conception");
  const felTranszfer = (transzfer === null) !== (embrio === null);
  const crl = szam("us.crl.first"), crlNap = nap("us.crl.first.date");
  if (!nyitva && ((transzfer !== null && embrio !== null) || (crl !== null && crlNap !== null))) {
    kerdez("sorrend-zarva", T.zarva, T.zarvaMiert, T.zarvaTeendo);
  }
  if (forras !== "ivf.transfer" && !(transzfer !== null && embrio !== null) && (felTranszfer || ASSZISZTALT.includes(String(fogamzas)))) {
    kerdez("transzfer", T.ivf, T.ivfMiert, T.ivfTeendo);
  }
  if (crl !== null && crlNap === null) kerdez("crl-napja", T.crlNap, T.crlNapMiert, T.crlNapTeendo);
  const crlKora = (mm: number) => {
    const k = CALC_BY_ID.get("calc.ga.crl.ig21")!;
    const het = k.verified && mm <= 84 ? k.fn(mm) : null;
    return het === null ? null : Math.round(het * 7);
  };
  if (crl === null && (state.values["us.crl"] ?? []).some((v) => typeof v.value === "number" && crlKora(v.value) !== null)) {
    kerdez("crl-kijelolese", T.crlMasik, T.crlMasikMiert, T.crlMasikTeendo);
  }

  // 3. A korai méret a dátummal szemben. IVF-nél a transzfer a dátum.
  const e = sz.elteres;
  const kora = crl === null ? null : crlKora(crl);
  const ivf = forras === "ivf.transfer";
  const datum = ivf ? kezdet : lmp;
  if (kora !== null && crlNap !== null && datum !== null) {
    const datumKora = Math.round(crlNap - datum), n = Math.abs(kora - datumKora), h = hatar(e.crl, datumKora);
    if (n > h) {
      kerdez("crl-elteres", T.elter,
        T.crlMiert(T.kor(kora), datumKora < 0 ? `−${T.kor(-datumKora)}` : T.kor(datumKora),
          ivf ? T.transzfer : T.lmp, n, h), T.crlTeendo, e.forras.elsodleges);
    }
  }

  // 4. A későbbi méret a terhességi korral szemben, ha a képlete már alá van írva.
  const uh = szam("us.ga.hcfl"), hc = resolve(reg, state, "us.hc"), fl = resolve(reg, state, "us.fl");
  if (uh !== null && kezdet !== null && hc.t && hc.t.slice(0, 10) === fl.t?.slice(0, 10)) {
    const kor = Math.floor(Date.parse(hc.t) / NAP - kezdet), uhNap = Math.round(uh * 7);
    const n = Math.abs(uhNap - kor), h = hatar(e.biometria, kor);
    if (kor >= 14 * 7 && n > h) {
      kerdez("biometria-elteres", T.elter, T.bioMiert(T.kor(uhNap), T.kor(kor), n, h), T.bioTeendo, e.forras.elsodleges);
    }
  }
  return out;
}

export function validateDatalasSzabalyok(sz: DatalasSzabalyok): RegistryIssue[] {
  const out: RegistryIssue[] = [];
  const hiba = (message: string) => out.push({ severity: "error", id: sz.id, message });
  if (!(sz.menstruacio.maxHet >= 42)) hiba("a menstruációs határ túlhordott terhességre is kérdezne");
  for (const nev of ["crl", "biometria"] as const) {
    const s = sz.elteres[nev];
    if (s.at(-1)?.eddigNap !== null) hiba(`${nev}: az utolsó sávnak nyitottnak kell lennie`);
    if (s.some((x, i) => i > 0 && x.eddigNap !== null && x.eddigNap <= s[i - 1].eddigNap!)) hiba(`${nev}: a sávok nem növekvők`);
    if (s.some((x) => !(x.tobbMint > 0))) hiba(`${nev}: hiányzó eltérési határ`);
  }
  if (!sz.elteres.forras?.elsodleges || !sz.elteres.forras.megnezve) hiba("hiányzik a küszöbök forrása");
  if (sz.elteres.alairas !== null) hiba("aláírás kézzel nem írható be");
  else out.push({ severity: "warning", id: sz.id, message: "a méret és a dátum eltérésének küszöbei aláíratlanok — csak kérdést váltanak ki" });
  return out;
}
