/**
 * DELTA-CHECK — a két egymást követő mérés eltérése.
 *
 * A hirtelen, nagy változásnak két oka lehet, és a rendszer NEM tudja
 * megmondani, melyik: valódi romlás, vagy hibás minta (csere, hígulás,
 * haemolysis, elírás). A jelzés ezért mindkettőt kimondja, és a beteggel
 * kezdi. Aki mintacserét olvas belőle, egy vérzést is elengedhet.
 *
 * A HATÁROK ALÁÍRATLANOK (`registry/labor/delta-check.json`): a kimenet
 * tájékoztatás, a riasztási rend nem hívja, és egyetlen értéket sem utasít el.
 */
import { readFileSync } from "node:fs";
import type { CaseState, I18n, Lang } from "../types.ts";
import type { Registry, RegistryIssue } from "../registry.ts";
import { resolve } from "../derive/resolve.ts";

export type DeltaCsoport = "vitalis" | "rutin" | "specialis";

export interface DeltaHatar {
  valtozo: string;
  csoport: DeltaCsoport;
  /** A csoport százaléka helyett ez érvényes. */
  egyedi?: number;
  /** Fix lépés a változó egységében: ekkora vagy nagyobb változás jelez, a százalék nem számít. */
  lepes?: number;
  /** Közölt 5. és 95. percentilis, az előző érték százalékában. */
  kozolt?: [number, number];
}

export interface DeltaKeszlet {
  id: string;
  label: I18n;
  note: string;
  forras: { elsodleges: string; megnezve: string };
  verification: "primary" | "secondary" | "assumed";
  /** Laborszakorvosi aláírás. Amíg nincs lenyomathoz kötött réteg, csak `null` lehet. */
  alairas: null;
  /** Ennél régebbi előző eredményhez nem hasonlítunk. */
  maxNap: number;
  maxNapOka: string;
  /** Csoportonként hány százalék feletti változás jelez, mindkét irányban. */
  csoportok: Record<DeltaCsoport, number>;
  hatarok: DeltaHatar[];
  /** Vitális érték vagy labor, amire szándékosan nincs határ. */
  kimarad: Array<{ valtozo: string; ok: string }>;
  /** Kódolt eredmények, amelyek egy embernél nem változnak: vércsoport. */
  valtozatlan: string[];
}

export function loadDeltaKeszlet(path: string): DeltaKeszlet {
  return JSON.parse(readFileSync(path, "utf8")) as DeltaKeszlet;
}

export interface DeltaEredmeny {
  /** `nemHasonlithato`: van határ, de az előző eredmény túl régi vagy nulla. */
  allapot: "kivul" | "belul" | "nemHasonlithato";
  elozo: number;
  mostani: number;
  /** Az előző érték százalékában, fix lépésnél a változó egységében. */
  valtozas: number | null;
  /** Fix lépésnél a változó egysége; `null`, ha a változás százalék. */
  egyseg: string | null;
  nap: number;
  hatar: [number, number];
  csoport: DeltaCsoport;
  maxNap: number;
  /** A két mérés között szülés volt: a vérkép és a máj-vese értékek ettől is elmozdulnak. */
  szulesKozben: boolean;
  alairatlan: boolean;
  /** A közölt határ forrása; `null`, ha az egyedi vagy a csoportos százalék a határ. */
  forras: string | null;
}

/** A fix lépés, az egyedi vagy a csoportos százalék, vagy a közölt határ, ha az szűkebb. */
export function deltaHatar(k: DeltaKeszlet, h: DeltaHatar): [number, number] {
  const sz = h.lepes ?? h.egyedi ?? k.csoportok[h.csoport];
  return [Math.max(-sz, h.kozolt?.[0] ?? -sz), Math.min(sz, h.kozolt?.[1] ?? sz)];
}

/** 4,0 → 4,4 pontosan 10%, de lebegőpontosan több: a határ maga még belül van. */
const TURES = 1e-9;

/** A százalékos határ FÖLÖTT, a fix lépés ELÉRÉSÉTŐL jelez. */
const kivul = (v: number, [also, felso]: [number, number], lepes: boolean) => {
  const t = lepes ? -TURES : TURES;
  return v < also - t || v > felso + t;
};

export function deltaCheck(
  reg: Registry, state: CaseState, k: DeltaKeszlet, id: string,
  pontok: Array<{ t: string; value: number }>,
): DeltaEredmeny | null {
  const h = k.hatarok.find((x) => x.valtozo === id);
  if (!h || pontok.length < 2) return null;
  const [a, b] = pontok.slice(-2);
  const ta = Date.parse(a.t), tb = Date.parse(b.t);
  const nap = (tb - ta) / 86_400_000;
  const valtozas = h.lepes ? b.value - a.value : a.value === 0 ? null : ((b.value - a.value) / a.value) * 100;
  const hatar = deltaHatar(k, h);
  const sz = h.lepes ?? h.egyedi ?? k.csoportok[h.csoport];
  const szukebb = hatar[0] > -sz || hatar[1] < sz;
  const szules = resolve(reg, state, "nb.birth.at");
  const tsz = szules.state === "missing" ? NaN : Date.parse(String(szules.value));
  return {
    allapot: valtozas === null || nap > k.maxNap ? "nemHasonlithato"
      : kivul(valtozas, hatar, h.lepes != null) ? "kivul" : "belul",
    elozo: a.value, mostani: b.value, valtozas, nap,
    egyseg: h.lepes ? reg.get(id)?.unit ?? null : null, hatar, csoport: h.csoport, maxNap: k.maxNap,
    szulesKozben: tsz > ta && tsz <= tb,
    alairatlan: k.alairas === null, forras: szukebb ? k.forras.elsodleges : null,
  };
}

export interface EllentmondoEredmeny {
  id: string;
  label: string;
  /** Az egymásnak ellentmondó eredmények, idő szerint, a kódok feliratával. */
  eredmenyek: Array<{ t: string; ertek: string }>;
}

/**
 * Ellentmondó vércsoport. Itt nincs mit mérlegelni: két különböző AB0- vagy
 * Rh(D)-eredményből legalább az egyik téves, vagy nem ugyanattól a betegtől való.
 */
export function ellentmondoEredmenyek(
  reg: Registry, state: CaseState, k: DeltaKeszlet, lang: Lang = "hu",
): EllentmondoEredmeny[] {
  const out: EllentmondoEredmeny[] = [];
  for (const id of k.valtozatlan) {
    const d = reg.get(id);
    if (!d) continue;
    // Azonos időpontra írt új érték javítás, nem második lelet.
    const idopont = new Map<number, { t: string; kod: string }>();
    for (const v of state.values[id] ?? []) {
      idopont.set(Date.parse(v.t), { t: v.t, kod: String(v.value) });
    }
    const sor = [...idopont].sort((a, b) => a[0] - b[0]).map(([, v]) => v);
    if (new Set(sor.map((x) => x.kod)).size < 2) continue;
    const felirat = (kod: string) => {
      const o = d.valueSet?.find((x) => x.code === kod);
      return (lang === "en" ? o?.label_en : undefined) ?? o?.label_hu ?? kod;
    };
    out.push({
      id, label: d.label[lang] ?? d.label.hu ?? id,
      eredmenyek: sor.map((x) => ({ t: x.t, ertek: felirat(x.kod) })),
    });
  }
  return out;
}

export function validateDeltaKeszlet(k: DeltaKeszlet, reg: Registry): RegistryIssue[] {
  const out: RegistryIssue[] = [];
  const hiba = (id: string, message: string) => out.push({ severity: "error", id, message });
  if (!k.forras?.elsodleges?.trim() || !k.forras?.megnezve?.trim()) {
    hiba(k.id, "a határoknak meg kell nevezniük az elsődleges és a ténylegesen megnézett forrást");
  }
  if (k.alairas !== null) {
    hiba(k.id, "aláírás kézzel nem írható be: a határok tartalmához kötött lenyomat kell hozzá");
  }
  if (!(k.maxNap > 0)) hiba(k.id, "a legnagyobb időköznek pozitívnak kell lennie");
  const latott = new Set<string>();
  for (const h of k.hatarok) {
    if (latott.has(h.valtozo)) hiba(h.valtozo, "két delta-határ ugyanarra a változóra");
    latott.add(h.valtozo);
    const d = reg.get(h.valtozo);
    if (!d) { hiba(h.valtozo, "delta-határ ismeretlen változóra"); continue; }
    if (d.datatype !== "quantity" || d.cardinality !== "series" || d.derivation || d.scopedBy) {
      hiba(h.valtozo, "delta-határ csak sorozatként mért, nem levezetett mennyiségre adható");
    }
    if (h.lepes != null && !(h.lepes > 0)) hiba(h.valtozo, "a fix lépésnek pozitívnak kell lennie");
    if (!((h.egyedi ?? k.csoportok[h.csoport]) > 0)) hiba(h.valtozo, "a delta-határnak nincs pozitív százaléka");
    if (h.kozolt && !(h.kozolt[0] < 0 && h.kozolt[1] > 0)) {
      hiba(h.valtozo, "az alsó határnak negatívnak, a felsőnek pozitívnak kell lennie");
    }
  }
  for (const x of k.kimarad) {
    if (!reg.get(x.valtozo)) hiba(x.valtozo, "delta-kivétel ismeretlen változóra");
    if (latott.has(x.valtozo)) hiba(x.valtozo, "egyszerre van delta-határa és kivétele");
    if (!x.ok.trim()) hiba(x.valtozo, "a delta-kivétel indok nélkül áll");
    latott.add(x.valtozo);
  }
  // Új labor vagy vitális mező ne maradhasson ki csendben.
  for (const d of reg.all()) {
    if (/^(lab|vitals)\./.test(d.id) && !latott.has(d.id) && !d.aliasOf && !d.derivation && !d.scopedBy
      && d.datatype === "quantity" && d.cardinality === "series") {
      hiba(d.id, "ismételten mért érték delta-határ és indokolt kivétel nélkül");
    }
  }
  for (const id of k.valtozatlan) {
    if (reg.get(id)?.datatype !== "coded") hiba(id, "a változatlannak jelölt eredmény nem kódolt mező");
  }
  if (k.alairas === null) {
    out.push({ severity: "warning", id: k.id,
      message: `${k.hatarok.length} delta-check határ aláíratlan — ` +
        `tájékoztatásként látszanak, riasztás nem indul belőlük` });
  }
  return out;
}
