/**
 * EESZT-ELŐZMÉNYEK ÖSSZEGZÉSE — amikor a beteg nem tudja vagy nem akarja elmondani.
 *
 * Demens, eszméletlen vagy ellentmondásosan nyilatkozó betegnél a kikérdezett
 * anamnézis nem elég. Ez a modul a máshol keletkezett iratokat fűzi össze:
 * ugyanaz a betegség tíz iratból egy sor, tíz forrással.
 *
 * ÖT SZABÁLY:
 *
 *   1. MINDEN SOR FORRÁSRA MUTAT. Összegzés forrás nélkül állítás volna.
 *   2. A HIÁNY NEM NEMLEGES VÁLASZ. „Nem” sosem keletkezik abból, hogy valami
 *      nem szerepel. Ezért a kimaradt modul és a zárolt irat is eredmény.
 *   3. AZ ELTÉRÉST KIMONDJUK, NEM MINŐSÍTJÜK. Hogy a beteg tévedett, elfelejtette
 *      vagy eltitkolta, azt az orvos dönti el; a rendszer két adatot tesz egymás mellé.
 *   4. SEMMI NEM KERÜL MAGÁTÓL AZ ESETBE. A sor javaslat; elfogadáskor lesz az
 *      orvos saját bejegyzése (docs/megfeleles/12-eeszt.md, 2.3).
 *   5. NINCS NYELVI MODELL. Az összegzés kódokból és dátumokból számolódik.
 *
 * A kódok és mezők megfeleltetése aláíratlan javaslat: registry/eeszt/elozmeny-szabalyok.json.
 */
import { readFileSync } from "node:fs";
import type { Registry, RegistryIssue } from "../registry.ts";
import type { CaseState, I18n, Lang } from "../types.ts";
import { resolve } from "../derive/engine.ts";
import type { Csatlakozhatosag } from "./csatlakozas.ts";

const NAP = 86_400_000;

/* ── AMI AZ EESZT-BŐL JÖN ────────────────────────────────────────────── */

export const MODULOK = ["eprofil", "esemeny", "dokumentum", "recept"] as const;
export type Modul = typeof MODULOK[number];

export type Tetel =
  | { tipus: "diagnozis"; kod: string; nev: string; allapot?: "gyanu" }
  | { tipus: "allergia"; allergen: string; nev: string; allapot: "ismert" | "cafolt"; reakcio?: string; sulyossag?: string }
  | { tipus: "gyogyszer"; atc: string; nev: string; adagolas: string; kivaltva: string | null }
  | { tipus: "beavatkozas"; fajta: string; nev: string; mikor: string }
  | { tipus: "vercsoport"; abo: string; rhd: "pos" | "neg" }
  | { tipus: "implantatum"; nev: string }
  | { tipus: "labor"; nev: string; ertek: string; egyseg: string; jelzes?: "alacsony" | "magas" };

export interface Rekord {
  id: string;
  modul: Modul;
  fajta: string;
  mikor: string;
  intezmeny: string;
  szerzo: string;
  cim: string;
  szoveg?: string;
  tetelek: Tetel[];
}

export interface Lekerdezes {
  szemely: { taj: string; nev: string; szuletes: string };
  rekordok: Rekord[];
  modulok: Array<{ id: Modul; allapot: "ok" | "hiba" }>;
  /** Ennyi zárolt iratról tudunk. Lehet több is: a beteg azt is letilthatja, hogy ez látszódjon. */
  zarolt: number;
}

/** Kezelés: a beteg rendelkezése szerint. Sürgős: a zárolt irat is jön, indokkal és naplózva. */
export type Alap = "kezeles" | "surgos";

export interface ElozmenyForras {
  /** `null`: ehhez a TAJ-számhoz nincs beteg. */
  lekerdez(k: { taj: string; alap: Alap; indok: string; cselekvo: string; most: string }): Promise<Lekerdezes | null>;
}

/* ── MIKOR ÉL AZ ABLAK ───────────────────────────────────────────────── */

export type AblakAllapot = "eles" | "proba" | "inaktiv";

/**
 * Éles lekérdezéshez nyitott kapuk ÉS bekötött EESZT-forrás kell. A próba csak
 * szintetikus üzemben létezik: valódi beteg mellett kitalált előzmény nem jelenhet meg.
 */
export function ablakAllapot(
  cs: Csatlakozhatosag, van: { eles: boolean; minta: boolean }, szintetikusUzem: boolean,
): AblakAllapot {
  if (!szintetikusUzem && cs.csatlakozhato && van.eles) return "eles";
  return szintetikusUzem && van.minta ? "proba" : "inaktiv";
}

/* ── SZABÁLYOK ───────────────────────────────────────────────────────── */

interface Nevezett { elotag: string; nev: I18n }

export interface BnoSzabaly {
  bno: string;
  valtozo: string;
  ertek: string;
  /** Melyik rögzített válasz mond ellent ennek. */
  ellentmond: string[];
  /** Csak akkor előzmény, ha nem a mostani terhességhez tartozik. */
  korabbiTerhesseg?: boolean;
}

export interface ElozmenySzabalyok {
  id: string;
  label: I18n;
  allapot: "alairatlan" | "alairt";
  note: string;
  korabbiTerhessegNap: number;
  frissGyogyszerNap: number;
  tobbFeliro: { nap: number; legalabb: number; atc: Nevezett[] };
  azonnal: { atc: Nevezett[]; bno: Nevezett[] };
  bno: BnoSzabaly[];
}

export function loadElozmenySzabalyok(path: string): ElozmenySzabalyok {
  return JSON.parse(readFileSync(path, "utf8")) as ElozmenySzabalyok;
}

/* ── AZ ÖSSZEGZÉS ────────────────────────────────────────────────────── */

export const CSOPORTOK = ["allergia", "betegseg", "gyogyszer", "beavatkozas", "eszkoz", "vercsoport", "labor"] as const;
export type Csoport = typeof CSOPORTOK[number];

export interface Iras { id: string; value: unknown; scope?: string }

export interface Sor {
  kulcs: string;
  csoport: Csoport;
  cim: string;
  kod?: string;
  allapot: "ismert" | "gyanu" | "cafolt" | "ellentmondo";
  elso: string;
  utolso: string;
  /** Rekordazonosítók, a legfrissebb elöl. */
  forrasok: string[];
  /** Miért kerül az összegzés tetejére. */
  azonnal?: string;
  allergia?: { reakcio?: string; sulyossag?: string };
  gyogyszer?: { adagolas: string; kivaltva: string | null; friss: boolean; felirok: number };
  labor?: Array<{ mikor: string; ertek: string; egyseg: string; jelzes?: "alacsony" | "magas" }>;
  /** `lista`: előbb a már listán álló, megerősítetlen allergiákról kell dönteni. */
  esetben?: "megvan" | "atveheto" | "lista";
  irasok?: Iras[];
  /** Ennyi ilyen esemény van az iratokban; több is lehetett. */
  legalabb?: number;
}

export interface Elteres {
  /** `anamnezis`: az esetben más áll. `forrasok`: az iratok mondanak ellent egymásnak. */
  fajta: "anamnezis" | "forrasok";
  sor: string;
  cim: string;
  /** Csak `anamnezis`-nél: mit rögzítettek, és ki mondta. */
  mezo?: string;
  felvett?: unknown;
  eredet?: string;
}

export interface Osszegzes {
  szemely: Lekerdezes["szemely"];
  rekordok: Rekord[];
  sorok: Sor[];
  elteresek: Elteres[];
  tobbFeliro: Array<{ nev: string; felirok: number; nap: number; sorok: string[] }>;
  hianyok: {
    modulok: Modul[];
    zarolt: number;
    /** Olvashatatlan vagy jövőbeli dátumú irat: nem számolunk vele, de nem is hallgatjuk el. */
    hibas: number;
    /** Amiről egyetlen irat sincs. Nem azonos azzal, hogy „nincs”. */
    ures: Csoport[];
  };
  alairatlan: boolean;
}

const elotaggal = (l: Nevezett[], kod: string) => l.find((x) => kod.startsWith(x.elotag));

export function osszegez(
  reg: Registry, state: CaseState, sz: ElozmenySzabalyok, l: Lekerdezes, lang: Lang = "hu",
): Osszegzes {
  const most = Date.parse(state.ctx.now);
  const nev = (n: I18n) => n[lang] ?? n.hu ?? "";

  // Ugyanaz az irat két modulból is megjöhet; kétszer számolva két műtétnek látszana.
  const egyedi = [...new Map(l.rekordok.map((r) => [r.id, r])).values()];
  const jo = (t: string) => Date.parse(t) <= most;
  const rekordok = egyedi.filter((r) => jo(r.mikor)).sort((a, b) => Date.parse(b.mikor) - Date.parse(a.mikor));

  type Tag = { r: Rekord; t: Tetel; mikor: string };
  const csop = new Map<string, Tag[]>();
  for (const r of rekordok) for (const t of r.tetelek) {
    const mikor = t.tipus === "beavatkozas" ? t.mikor : r.mikor;
    if (!jo(mikor)) continue;
    const kulcs = t.tipus === "diagnozis" ? `bno:${t.kod}`
      : t.tipus === "allergia" ? `allergia:${t.allergen}:${t.allergen === "allergen.egyeb" ? t.nev : ""}`
      : t.tipus === "gyogyszer" ? `atc:${t.atc}`
      : t.tipus === "beavatkozas" ? `beav:${t.fajta === "egyeb" ? t.nev : t.fajta}:${t.mikor.slice(0, 10)}`
      : t.tipus === "vercsoport" ? "vercsoport"
      : t.tipus === "implantatum" ? `eszkoz:${t.nev}` : `labor:${t.nev}:${t.egyseg}`;
    csop.set(kulcs, [...(csop.get(kulcs) ?? []), { r, t, mikor }]);
  }

  const sorok: Sor[] = [];
  const elteresek: Elteres[] = [];
  const tobbFeliro = new Map<Nevezett, { felirok: Set<string>; sorok: string[] }>();

  /** Rögzített értékhez mér; csak a rögzített ellenkezője eltérés, a hiány nem. */
  const esethez = (s: Sor, irasok: Iras[], mezo: string, megvan: (v: unknown) => boolean, mas: (v: unknown) => boolean) => {
    const v = resolve(reg, state, mezo);
    const van = v.state !== "missing";
    if (van && megvan(v.value)) { s.esetben = "megvan"; return; }
    s.esetben = "atveheto";
    s.irasok = irasok;
    if (van && mas(v.value)) {
      elteresek.push({ fajta: "anamnezis", sor: s.kulcs, cim: s.cim, mezo, felvett: v.value, eredet: v.provenance });
    }
  };

  for (const [kulcs, tagok] of csop) {
    const idok = tagok.map((x) => x.mikor).sort((a, b) => Date.parse(a) - Date.parse(b));
    const alap = { kulcs, elso: idok[0], utolso: idok.at(-1)!, forrasok: [...new Set(tagok.map((x) => x.r.id))] };
    const uj = tagok[0].t;                                      // a rekordok rendezettek: ez a legfrissebb

    if (uj.tipus === "diagnozis") {
      const biztos = tagok.filter((x) => (x.t as typeof uj).allapot !== "gyanu");
      const s: Sor = { ...alap, csoport: "betegseg", cim: uj.nev, kod: uj.kod, allapot: biztos.length ? "ismert" : "gyanu" };
      sorok.push(s);
      const fontos = biztos.length ? elotaggal(sz.azonnal.bno, uj.kod) : undefined;
      if (fontos) s.azonnal = nev(fontos.nev);
      const szab = sz.bno.find((b) => uj.kod.startsWith(b.bno));
      if (!szab || !biztos.length) continue;
      // A mostani terhesség szövődménye nem „korábbi”: mezőbe írva rossz kérdésre felelne.
      if (szab.korabbiTerhesseg
        && !biztos.some((x) => most - Date.parse(x.mikor) > sz.korabbiTerhessegNap * NAP)) continue;
      esethez(s, [{ id: szab.valtozo, value: szab.ertek }], szab.valtozo,
        (v) => v === szab.ertek, (v) => szab.ellentmond.includes(String(v)));
      continue;
    }

    if (uj.tipus === "allergia") {
      const t = tagok.map((x) => x.t as typeof uj);
      const ismert = t.find((x) => x.allapot === "ismert");
      const vegyes = Boolean(ismert) && t.some((x) => x.allapot === "cafolt");
      const s: Sor = { ...alap, csoport: "allergia", cim: uj.nev,
        allapot: vegyes ? "ellentmondo" : ismert ? "ismert" : "cafolt",
        ...(ismert ? { allergia: { reakcio: ismert.reakcio, sulyossag: ismert.sulyossag } } : {}) };
      sorok.push(s);
      if (vegyes) elteresek.push({ fajta: "forrasok", sor: kulcs, cim: s.cim });
      if (!ismert) continue;
      s.azonnal = nev({ hu: "Allergia", en: "Allergy" });
      // Az ellentmondásról az orvos dönt; addig a rendszer egyiket sem kínálja.
      if (vegyes) continue;
      const lista = resolve(reg, state, "allergy.list");
      const volt = Array.isArray(lista.value) ? lista.value as string[] : [];
      const iras: Iras[] = [{ id: "allergy.list", value: [...volt, uj.allergen] }];
      if (ismert.reakcio) iras.push({ id: "allergy.reaction", value: ismert.reakcio, scope: uj.allergen });
      if (ismert.sulyossag) iras.push({ id: "allergy.severity", value: ismert.sulyossag, scope: uj.allergen });
      if (volt.includes(uj.allergen)) { s.esetben = "megvan"; continue; }
      // A lista EGY érték: hozzáírva a beteg közlését vagy a korábbi esetből
      // átvett tételeket is megerősítené, kérdés nélkül.
      const megerositetlen = volt.length > 0 && (lista.provenance === "patient" || lista.provenance === "prefilled");
      s.esetben = megerositetlen ? "lista" : "atveheto";
      if (!megerositetlen) s.irasok = iras;
      // Megkérdezték, és ez az allergén nincs a listán: akkor is, ha a lista üres.
      const asked = resolve(reg, state, "allergy.asked");
      if (lista.state !== "missing" || asked.value === "pos") {
        elteresek.push({ fajta: "anamnezis", sor: kulcs, cim: s.cim, mezo: "allergy.list", felvett: volt,
          eredet: lista.state !== "missing" ? lista.provenance : asked.provenance });
      }
      continue;
    }

    if (uj.tipus === "gyogyszer") {
      const kivaltasok = tagok.map((x) => (x.t as typeof uj).kivaltva).filter((x): x is string => Boolean(x) && jo(x!))
        .sort((a, b) => Date.parse(b) - Date.parse(a));
      const friss = kivaltasok.length > 0 && most - Date.parse(kivaltasok[0]) <= sz.frissGyogyszerNap * NAP;
      const s: Sor = { ...alap, csoport: "gyogyszer", cim: uj.nev, kod: uj.atc, allapot: "ismert",
        gyogyszer: { adagolas: uj.adagolas, kivaltva: kivaltasok[0] ?? null, friss,
          felirok: new Set(tagok.map((x) => x.r.szerzo)).size } };
      sorok.push(s);
      const fontos = friss ? elotaggal(sz.azonnal.atc, uj.atc) : undefined;
      if (fontos) s.azonnal = nev(fontos.nev);
      const figyelt = elotaggal(sz.tobbFeliro.atc, uj.atc);
      if (figyelt) {
        const g = tobbFeliro.get(figyelt) ?? { felirok: new Set<string>(), sorok: [] };
        for (const x of tagok) if (most - Date.parse(x.mikor) <= sz.tobbFeliro.nap * NAP) g.felirok.add(x.r.szerzo);
        g.sorok.push(kulcs);
        tobbFeliro.set(figyelt, g);
      }
      continue;
    }

    if (uj.tipus === "vercsoport") {
      const par = new Set(tagok.map((x) => { const v = x.t as typeof uj; return `${v.abo}/${v.rhd}`; }));
      const s: Sor = { ...alap, csoport: "vercsoport", allapot: par.size > 1 ? "ellentmondo" : "ismert",
        cim: [...par].map((p) => p.replace("/pos", " Rh(D) +").replace("/neg", " Rh(D) −")).join(" ↔ "),
        azonnal: nev({ hu: "Vércsoport", en: "Blood group" }) };
      sorok.push(s);
      if (par.size > 1) { elteresek.push({ fajta: "forrasok", sor: kulcs, cim: s.cim }); continue; }
      const mezok = [["lab.bloodGroup.abo", uj.abo], ["lab.bloodGroup.rhd", uj.rhd]] as const;
      const mas = mezok.find(([id, v]) => { const r = resolve(reg, state, id); return r.state !== "missing" && r.value !== v; });
      if (mas) {
        const r = resolve(reg, state, mas[0]);
        elteresek.push({ fajta: "anamnezis", sor: kulcs, cim: s.cim, mezo: mas[0], felvett: r.value, eredet: r.provenance });
      } else if (mezok.every(([id]) => resolve(reg, state, id).state !== "missing")) s.esetben = "megvan";
      // Átvételt nem kínálunk: a kattintás nem lelet (ld. `csakLelettel`, core/ui/output.ts).
      continue;
    }

    if (uj.tipus === "labor") {
      sorok.push({ ...alap, csoport: "labor", cim: uj.nev, allapot: "ismert",
        labor: tagok.map((x) => { const v = x.t as typeof uj; return { mikor: x.mikor, ertek: v.ertek, egyseg: v.egyseg, jelzes: v.jelzes }; }) });
      continue;
    }

    sorok.push({ ...alap, csoport: uj.tipus === "implantatum" ? "eszkoz" : "beavatkozas", cim: uj.nev, allapot: "ismert",
      ...(uj.tipus === "implantatum" ? { azonnal: nev({ hu: "Beültetett eszköz", en: "Implanted device" }) } : {}) });
  }

  // A császármetszések SZÁMA egyetlen mező, ezért a legfrissebb műtét sora viszi.
  const cs = sorok.filter((s) => s.kulcs.startsWith("beav:cs:")).sort((a, b) => Date.parse(b.utolso) - Date.parse(a.utolso));
  if (cs.length) {
    cs[0].legalabb = cs.length;
    esethez(cs[0], [{ id: "hx.repro.prevBirth.cs", value: cs.length }], "hx.repro.prevBirth.cs",
      (v) => Number(v) >= cs.length, () => true);
  }

  const rang = (s: Sor) => CSOPORTOK.indexOf(s.csoport);
  sorok.sort((a, b) => rang(a) - rang(b) || Date.parse(b.utolso) - Date.parse(a.utolso) || a.kulcs.localeCompare(b.kulcs));
  return {
    szemely: l.szemely, rekordok, sorok, elteresek,
    tobbFeliro: [...tobbFeliro].filter(([, g]) => g.felirok.size >= sz.tobbFeliro.legalabb)
      .map(([n, g]) => ({ nev: nev(n.nev), felirok: g.felirok.size, nap: sz.tobbFeliro.nap, sorok: g.sorok })),
    hianyok: {
      modulok: MODULOK.filter((m) => l.modulok.find((x) => x.id === m)?.allapot !== "ok"),
      zarolt: l.zarolt, hibas: egyedi.length - rekordok.length,
      ures: CSOPORTOK.filter((c) => !sorok.some((s) => s.csoport === c)),
    },
    alairatlan: sz.allapot !== "alairt",
  };
}

/* ── A MINTABETEGEK ──────────────────────────────────────────────────── */

type Napos<T> = T extends unknown ? Omit<T, "mikor" | "kivaltva"> & { napja?: number; kivaltvaNapja?: number | null } : never;

export interface Minta {
  id: string;
  taj: string;
  nev: string;
  szuletes: string;
  cim: I18n;
  leiras: I18n;
  modulok: Lekerdezes["modulok"];
  rekordok: Array<Omit<Rekord, "mikor" | "tetelek"> & {
    napja: number; korlatozott?: boolean; jelezheto?: boolean; tetelek: Array<Napos<Tetel>>;
  }>;
}

export function loadMintak(path: string): Minta[] {
  return (JSON.parse(readFileSync(path, "utf8")) as { mintak: Minta[] }).mintak;
}

/** Az EESZT helyén áll: a zárolást is ő érvényesíti, ahogy majd a valódi szolgáltatás. */
export class MintaForras implements ElozmenyForras {
  readonly mintak: Minta[];
  constructor(mintak: Minta[]) { this.mintak = mintak; }

  async lekerdez(k: { taj: string; alap: Alap; most: string }): Promise<Lekerdezes | null> {
    const m = this.mintak.find((x) => x.taj === k.taj);
    if (!m) return null;
    const nap = Math.floor(Date.parse(k.most) / NAP) * NAP;
    const datum = (n: number) => new Date(nap - n * NAP).toISOString();
    const lathato = m.rekordok.filter((r) => !r.korlatozott || k.alap === "surgos");
    return {
      szemely: { taj: m.taj, nev: m.nev, szuletes: m.szuletes },
      modulok: m.modulok,
      zarolt: m.rekordok.filter((r) => !lathato.includes(r) && r.jelezheto).length,
      rekordok: lathato.map(({ napja, korlatozott: _k, jelezheto: _j, tetelek, ...r }) => ({
        ...r, mikor: datum(napja),
        tetelek: tetelek.map(({ napja: n, kivaltvaNapja, ...t }) => ({
          ...t,
          ...(n != null ? { mikor: datum(n) } : {}),
          ...(t.tipus === "gyogyszer" ? { kivaltva: kivaltvaNapja == null ? null : datum(kivaltvaNapja) } : {}),
        }) as Tetel),
      })),
    };
  }
}

/* ── INTEGRITÁS ──────────────────────────────────────────────────────── */

export function validateElozmeny(
  sz: ElozmenySzabalyok, mintak: Minta[], reg: Registry, bnoKodok: string[],
): RegistryIssue[] {
  const out: RegistryIssue[] = [];
  const hiba = (id: string, message: string) => out.push({ severity: "error", id, message });
  const kodja = (id: string) => reg.get(id)?.valueSet?.map((x) => x.code) ?? [];
  const letezik = (elotag: string) => bnoKodok.some((k) => k.startsWith(elotag));

  for (const n of [sz.korabbiTerhessegNap, sz.frissGyogyszerNap, sz.tobbFeliro.nap]) {
    if (!(n > 0)) hiba(sz.id, "az időablak pozitív napszám kell legyen");
  }
  if (!(sz.tobbFeliro.legalabb >= 2)) hiba(sz.id, "a több felíróhoz legalább kettő kell");
  for (const x of sz.azonnal.bno) if (!letezik(x.elotag)) hiba(sz.id, `ismeretlen BNO-előtag: ${x.elotag}`);
  sz.bno.forEach((b, i) => {
    if (!letezik(b.bno)) hiba(sz.id, `ismeretlen BNO-előtag: ${b.bno}`);
    for (const v of [b.ertek, ...b.ellentmond]) {
      if (!kodja(b.valtozo).includes(v)) hiba(sz.id, `${b.bno}: a(z) ${b.valtozo} mezőnek nincs „${v}” értéke`);
    }
    if (sz.bno.some((m, j) => j < i && (b.bno.startsWith(m.bno) || m.bno.startsWith(b.bno)))) {
      hiba(sz.id, `${b.bno}: átfedő előtag, nem egyértelmű, melyik szabály érvényes`);
    }
  });
  const tajok = new Set<string>();
  for (const m of mintak) {
    if (tajok.has(m.taj)) hiba(m.id, "két minta azonos TAJ-számmal");
    tajok.add(m.taj);
    for (const r of m.rekordok) for (const t of r.tetelek) {
      if (t.tipus === "diagnozis" && !bnoKodok.includes(t.kod)) hiba(m.id, `${r.id}: ismeretlen BNO-kód: ${t.kod}`);
      if (t.tipus === "allergia" && !kodja("allergy.list").includes(t.allergen)) hiba(m.id, `${r.id}: ismeretlen allergén: ${t.allergen}`);
    }
  }
  if (sz.allapot !== "alairt") {
    out.push({ severity: "warning", id: sz.id, message:
      "az összegzés szabályai aláíratlanok: a felület javaslatként, jelölve mutatja őket" });
  }
  return out;
}
