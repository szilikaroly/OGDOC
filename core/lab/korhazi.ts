/**
 * KÓRHÁZI NORMÁLTARTOMÁNY — a speciális laboroké, a használt reagens szerint.
 *
 * Ugyanaz az AMH-minta két gyártó reagensével két különböző szám, két
 * különböző normáltartománnyal. Egy közleményből vett tartomány ezért ezeknél
 * a vizsgálatoknál csak akkor jó, ha a kórház épp azzal a reagenssel mér.
 *
 * A tartomány nem a regiszterbe kerül: a regiszter a vizsgálatot írja le, ami
 * minden kórházban ugyanaz. Ez a kórház saját adata, az admin felületen rögzül.
 *
 * ÖT SZABÁLY:
 *
 *   · A TARTOMÁNY A MÉRÉS IDEJÉHEZ ÉS HELYÉHEZ TARTOZIK. Reagensváltás után a
 *     régi leletet továbbra is a régi tartományra olvassuk. Új bejegyzés új
 *     szakaszt nyit, a régi nem íródik felül és nem törlődik.
 *   · A FELVÉTEL ELŐTTI MÉRÉS LABORJA ISMERETLEN, arra a kórház tartománya
 *     nem alkalmazható.
 *   · AMI A SÁV KIVÁLASZTÁSÁHOZ HIÁNYZIK (kor, ciklusfázis), AZT NEM TALÁLJUK
 *     KI. Ha minden szóba jövő sáv ugyanazt mondja, az az olvasat; ha eltérnek,
 *     az eredmény nem értékelhető, és a sávok mind látszanak.
 *   · A CIKLUSFÁZIST A KLINIKUS MONDJA MEG, a mintavétel napjára. Az utolsó
 *     menstruációból csak a ciklusnapot számoljuk ki, abból fázist nem: a határ
 *     betegenként más, és egy téves fázis hihető olvasatot adna.
 *   · A JÓVÁHAGYÁS BEJEGYZÉS, NEM ALÁÍRÁS. Az admin azt rögzíti, melyik
 *     laborszakorvos hagyta jóvá; ettől a regiszter hitelesítési kapui nem
 *     nyílnak ki.
 */
import type { CaseState, VariableDef } from "../types.ts";
import type { Registry } from "../registry.ts";
import type { Fekves } from "../auth/csoport.ts";
import { lanc, type HelyFajta, type HelyKeszlet } from "../fekvo/hely.ts";
import { resolve } from "../derive/resolve.ts";
import { REFERENCIA_KONTEXTUSOK, type ReferenciaKontextus } from "../ui/meres.ts";

/** Amelyik szinten egy labor (és a reagense) megadható. */
export const KORHAZ_FAJTAK: readonly HelyFajta[] = ["klinika", "intezmeny", "intezet", "telephely"];

export const FAZISOK = ["follicularis", "ovulacios", "lutealis", "postmenopauza"] as const;

export type Fazis = (typeof FAZISOK)[number];

export interface KorhaziSav {
  kontextus: ReferenciaKontextus;
  /** Csak nem terhes sávnál. Hiánya: a ciklustól független. */
  fazis?: Fazis;
  /** Betöltött életévek, mindkét vége beleértve. Hiánya: nyitott. */
  korTol?: number;
  korIg?: number;
  low: number | null;
  high: number | null;
}

export interface Tartomany {
  id: string;
  valtozo: string;
  hely: string;
  reagens: string;
  keszulek: string;
  /** Honnan valók a számok: a reagens leírása (kiadással) vagy a labor saját meghatározása. */
  forras: string;
  egyseg: string;
  savok: KorhaziSav[];
  /** Mikortól mérnek ezzel. A végét a következő bejegyzés kezdete adja. */
  ervenyesTol: string;
  rogzitette: { nev: string; mikor: string };
  jovahagyta: { nev: string; mikor: string; rogzitette: string } | null;
  /** A téves bejegyzés nem törlődik: látszik, ki, mikor és miért vonta vissza. */
  visszavonva: { nev: string; mikor: string; miert: string } | null;
}

/* ── MELYIK ÉRVÉNYES ─────────────────────────────────────────────────── */

export function ervenyes(
  tartomanyok: Tartomany[], hely: string, valtozo: string, t: string,
): Tartomany | null {
  const ms = Date.parse(t);
  return tartomanyok
    .filter((x) => x.hely === hely && x.valtozo === valtozo && !x.visszavonva && Date.parse(x.ervenyesTol) <= ms)
    .sort((a, b) => Date.parse(b.ervenyesTol) - Date.parse(a.ervenyesTol))[0] ?? null;
}

export type HelyiTalalat =
  | { tartomany: Tartomany; korhaz: string }
  /** Van kórházi tartomány ehhez a vizsgálathoz, de erre a mérésre nem alkalmazható. */
  | { miertNem: string };

/** Egy esethez: melyik kórházi tartomány illik egy `t` időpontú mérésre. */
export type HelyiTartomanyok = (valtozo: string, t: string) => HelyiTalalat | null;

export function helyiTartomanyok(
  tartomanyok: Tartomany[], helyek: HelyKeszlet, fekvesek: Fekves[],
): HelyiTartomanyok {
  const sor = [...fekvesek].sort((a, b) => Date.parse(a.tol) - Date.parse(b.tol));
  // A legközelebbi szint nyer: a telephely saját reagense felülírja a klinikáét.
  const itt = (hely: string) => lanc(helyek, hely).ut.filter((h) => KORHAZ_FAJTAK.includes(h.fajta)).reverse();
  return (valtozo, t) => {
    const enyem = tartomanyok.filter((x) => x.valtozo === valtozo && !x.visszavonva);
    if (!enyem.length || !sor.length) return null;
    // Az elbocsátás után beérkező eredmény az utolsó hely laborjából való.
    const f = sor.filter((x) => Date.parse(x.tol) <= Date.parse(t)).at(-1);
    if (!f) {
      return itt(sor[0].hely).some((h) => enyem.some((x) => x.hely === h.id))
        ? { miertNem: "A mérés a felvétel előtti, ezért nem tudni, melyik labor és melyik reagens adta; a kórház tartománya nem alkalmazható rá." }
        : null;
    }
    const szintek = itt(f.hely);
    for (const h of szintek) {
      const x = ervenyes(enyem, h.id, valtozo, t);
      if (x) return { tartomany: x, korhaz: h.nev };
    }
    return szintek.some((h) => enyem.some((x) => x.hely === h.id))
      ? { miertNem: "A mérés idejére a kórház nem adott meg tartományt." } : null;
  };
}

/* ── CIKLUSFÁZIS ─────────────────────────────────────────────────────── */

export const CIKLUSFAZIS = "ctx.cyclePhase";

const NAPTAR = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Budapest" });
/** A budapesti naptári nap: az éjfél utáni minta már a következő ciklusnapé. */
const napja = (t: string) => NAPTAR.format(new Date(t));

export interface FazisAdat {
  /** A minta ideje; erre az időpontra kell rögzíteni a fázist. */
  t: string;
  /** A rögzített kód, a „nem besorolható” is. `null`: erre a napra nincs bejegyzés. */
  kod: string | null;
  /** Hányadik nap az utolsó menstruáció első napjától (az az 1. nap). */
  ciklusnap: number | null;
}

/** Mit tudunk a ciklusról a mintavétel napján. */
export function fazisAdat(state: CaseState, t: string): FazisAdat {
  const nap = napja(t);
  // Azonos időpontnál a később rögzített a javítás, ezért a sorrend stabil marad.
  const sor = (state.values[CIKLUSFAZIS] ?? []).filter((v) => napja(v.t) <= nap)
    .sort((a, b) => Date.parse(a.t) - Date.parse(b.t));
  // Ami épp erre a mintára szól, az erősebb egy aznapi másik mintáénál.
  const u = sor.filter((v) => Date.parse(v.t) === Date.parse(t)).at(-1) ?? sor.at(-1);
  const kod = u && (napja(u.t) === nap || u.value === "postmenopauza") ? String(u.value) : null;
  const lmp = (state.values["ctx.lmp"] ?? []).map((v) => String(v.value).slice(0, 10)).filter((x) => x <= nap).at(-1);
  const ciklusnap = lmp ? Math.round((Date.parse(nap) - Date.parse(lmp)) / 86_400_000) + 1 : null;
  return { t, kod, ciklusnap: Number.isFinite(ciklusnap) ? ciklusnap : null };
}

/** Ha a kórház erre a vizsgálatra fázisonként adott sávot: mit tudunk a fázisról. */
export function fazisKerdes(
  state: CaseState, helyi: HelyiTartomanyok | null | undefined, valtozo: string, t: string, kontextus: string | null,
): FazisAdat | null {
  const x = kontextus === "nonpregnant" ? helyi?.(valtozo, t) : null;
  return x && !("miertNem" in x) && x.tartomany.savok.some((s) => s.fazis) ? fazisAdat(state, t) : null;
}

/* ── AZ OLVASAT ──────────────────────────────────────────────────────── */

const FAZIS_NEV: Record<Fazis, string> = {
  follicularis: "follicularis fázis", ovulacios: "ovuláció", lutealis: "lutealis fázis", postmenopauza: "postmenopauza",
};

export function savSzoveg(s: KorhaziSav): string {
  const kor = s.korTol != null && s.korIg != null ? `${s.korTol}–${s.korIg} év`
    : s.korTol != null ? `${s.korTol} évtől` : s.korIg != null ? `${s.korIg} évig` : "";
  const mikor = [s.fazis ? FAZIS_NEV[s.fazis] : "", kor].filter(Boolean).join(", ");
  return (mikor ? `${mikor}: ` : "") + `${s.low ?? "−∞"}–${s.high ?? "∞"}`;
}

export interface KorhaziOlvasat {
  tartomany: Tartomany;
  korhaz: string;
  /** Minden sáv, ami erre a betegre szóba jön. Soha nem üres. */
  savok: KorhaziSav[];
  /** `null`: a szóba jövő sávok eltérnek, az eredmény nem dönthető el. */
  olvasat: "alatta" | "benne" | "folotte" | null;
  /** Ami a sáv kiválasztásához hiányzik, emberi olvasatban. */
  hianyzik: string[];
}

export function savOlvasat(v: number, s: KorhaziSav): "alatta" | "benne" | "folotte" {
  return s.low != null && v < s.low ? "alatta" : s.high != null && v > s.high ? "folotte" : "benne";
}

/**
 * Egy mért érték a kórház tartományán. `null`: nincs kórházi tartomány ehhez a
 * vizsgálathoz. `miertNem`: van, de erre a mérésre vagy betegre nem jó.
 */
export function korhaziOlvasat(
  reg: Registry, state: CaseState, helyi: HelyiTartomanyok | null | undefined,
  valtozo: string, v: number, t: string, kontextus: string | null,
): KorhaziOlvasat | { miertNem: string } | null {
  const x = helyi?.(valtozo, t) ?? null;
  if (!x || "miertNem" in x) return x;
  if (!kontextus) return { miertNem: "A kórház tartománya nem választható ki, mert a terhességi állapot vagy a terhességi kor ismeretlen." };
  const r = resolve(reg, state, "patient.age");
  const kor = r.state === "ok" && typeof r.value === "number" ? Math.floor(r.value) : null;
  const korra = x.tartomany.savok.filter((s) => s.kontextus === kontextus
    && (kor === null || ((s.korTol ?? -Infinity) <= kor && kor <= (s.korIg ?? Infinity))));
  if (!korra.length) return { miertNem: `A kórház tartománya (${x.tartomany.reagens}) erre a helyzetre vagy életkorra nincs megadva.` };
  const kod = korra.some((s) => s.fazis) ? fazisAdat(state, t).kod : null;
  const fazis = FAZISOK.find((f) => f === kod) ?? null;
  const savok = korra.filter((s) => !fazis || !s.fazis || s.fazis === fazis);
  if (!savok.length) return { miertNem: `A kórház tartománya (${x.tartomany.reagens}) erre a ciklusfázisra (${FAZIS_NEV[fazis!]}) nincs megadva.` };
  const hianyzik = [
    ...(!fazis && savok.some((s) => s.fazis) ? [kod === "indeterminate" ? "a ciklusfázis nem besorolható" : "a ciklusfázis nem ismert"] : []),
    ...(kor === null && savok.some((s) => s.korTol != null || s.korIg != null) ? ["az életkor nem ismert"] : []),
  ];
  const olvasatok = new Set(savok.map((s) => savOlvasat(v, s)));
  return { ...x, savok, hianyzik, olvasat: olvasatok.size === 1 ? [...olvasatok][0] : null };
}

/* ── RÖGZÍTÉS ELŐTTI ELLENŐRZÉS ──────────────────────────────────────── */

const atfed = (a: KorhaziSav, b: KorhaziSav) =>
  a.kontextus === b.kontextus && (!a.fazis || !b.fazis || a.fazis === b.fazis)
  && (a.korTol ?? -Infinity) <= (b.korIg ?? Infinity) && (b.korTol ?? -Infinity) <= (a.korIg ?? Infinity);

/** Miért nem rögzíthető; üres lista, ha rögzíthető. */
export function savHibak(d: VariableDef, savok: KorhaziSav[]): string[] {
  const ki: string[] = [];
  if (!savok.length) ki.push("Legalább egy sáv kell.");
  savok.forEach((s, i) => {
    const hol = `${i + 1}. sáv: `;
    if (!REFERENCIA_KONTEXTUSOK.includes(s.kontextus)) ki.push(hol + "ismeretlen helyzet.");
    if (s.fazis && !FAZISOK.includes(s.fazis)) ki.push(hol + "ismeretlen ciklusfázis.");
    if (s.fazis && s.kontextus !== "nonpregnant") ki.push(hol + "ciklusfázis csak nem terhes sávhoz adható meg.");
    const szamok = [s.low, s.high, s.korTol ?? null, s.korIg ?? null];
    if (szamok.some((x) => x !== null && !Number.isFinite(x))) { ki.push(hol + "a határ nem szám."); return; }
    if (s.low === null && s.high === null) ki.push(hol + "legalább az egyik határ kell.");
    if (s.low !== null && s.high !== null && s.low >= s.high) ki.push(hol + `az alsó határ (${s.low}) nem kisebb a felsőnél (${s.high}).`);
    for (const x of [s.low, s.high]) {
      if (x !== null && ((d.domain?.min != null && x < d.domain.min) || (d.domain?.max != null && x > d.domain.max))) {
        ki.push(hol + `a(z) ${x} ${d.unit} nem rögzíthető érték ennél a vizsgálatnál (${d.domain?.min ?? "−∞"}–${d.domain?.max ?? "∞"}). Más mértékegységben áll?`);
      }
    }
    if ((s.korTol ?? 0) < 0 || (s.korIg ?? 0) < 0 || (s.korTol ?? 0) > (s.korIg ?? Infinity)) ki.push(hol + "hibás életkorhatár.");
    savok.slice(0, i).forEach((m, j) => { if (atfed(m, s)) ki.push(hol + `átfed a(z) ${j + 1}. sávval, így nem dönthető el, melyik érvényes.`); });
  });
  return ki;
}

/** Ennyiszeres eltérés az irodalmitól már inkább elcserélt mértékegység, mint másik reagens. */
const ELTERES = 5;

/** Ami rögzíthető, de előbb rá kell kérdezni. */
export function savGyanuk(d: VariableDef, savok: KorhaziSav[]): string[] {
  const ki: string[] = [];
  const kivul = (s: KorhaziSav, [lo, hi]: [number | null, number | null]) =>
    (lo !== null && s.high !== null && s.high < lo) || (hi !== null && s.low !== null && s.low > hi);
  savok.forEach((s, i) => {
    const hol = `${i + 1}. sáv: `;
    const crit = d.domain?.critical;
    if (crit && kivul(s, crit)) ki.push(hol + `az egész sáv a kritikus küszöbön kívül van (${crit[0] ?? "−∞"}–${crit[1] ?? "∞"} ${d.unit}).`);
    const irod = d.reference?.ranges.find((r) => r.context === s.kontextus);
    if (irod?.high && s.high && (s.high / irod.high > ELTERES || irod.high / s.high > ELTERES)) {
      ki.push(hol + `a felső határ (${s.high}) több mint ${ELTERES}-szörösen eltér az irodalmitól (${irod.high} ${d.unit}). Biztosan ${d.unit} egységben áll?`);
    }
  });
  return ki;
}
