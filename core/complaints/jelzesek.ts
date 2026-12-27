/**
 * PANASZJELZÉSEK — amit a panaszok EGYÜTT vagy IDŐBEN mondanak.
 *
 * A panaszszótár tételenként tudja, mi vörös zászló. Három dolgot nem tudott:
 *
 *   · PÁR. Fejfájás és látászavar terhesben együtt praeeclampsia-gyanú.
 *   · IDŐABLAK. A húsz perce és a három napja tartó mellkasi fájdalom két
 *     külön sürgősség.
 *   · TAGADÁS. A „nincs” és a „nem kérdeztük” eddig ugyanúgy nézett ki.
 *
 * A JELZÉS SOHA NEM NYUGTAT MEG. Ha egy pár nem áll fenn, vagy a kezdet
 * kívül esik az ablakon, az egyedi vörös zászló attól még megmarad. Ami nem
 * dönthető el, az eldönthetetlenként látszik, és megmondja, mit kell megkérdezni.
 *
 * A SZABÁLYOK ALÁÍRATLAN JAVASLATOK (`registry/panaszjelzes/szabalyok.json`).
 * A kimenet ezért tájékoztatás, nem riasztás: a riasztási rend nem hívja.
 */
import { readFileSync } from "node:fs";
import type { CaseState, I18n, Lang } from "../types.ts";
import type { Registry, RegistryIssue } from "../registry.ts";
import { resolve, rosterOf } from "../derive/resolve.ts";
import type { Condition } from "./types.ts";
import type { ComplaintDict } from "./registry.ts";
import { kiertekel } from "./feltetel.ts";

const AKTIV = "compl.active";
const TAGADOTT = "compl.denied";
const KEZDET = "compl.q.onset";

interface SzabalyAlap {
  id: string;
  label: I18n;
  /**
   * Mikor érvényes: feltételcsoportok, amelyek közül BÁRMELYIK elég; egy
   * csoporton belül mindnek teljesülnie kell. Üres = mindig.
   */
  helyzetek: Condition[][];
  teendo: I18n;
  forras: { elsodleges: string; megnezve: string; note?: string };
  verification: "primary" | "secondary" | "assumed";
  /** Szakorvosi aláírás. Amíg nincs lenyomathoz kötött réteg, csak `null` lehet. */
  alairas: null;
}

export interface PanaszCsoport {
  nev: I18n;
  /** Ezek bármelyike elég ahhoz, hogy a csoport fennálljon. */
  barmelyik: string[];
  /** Ezek MINDEGYIKÉT tagadni kell ahhoz, hogy a csoport tagadott legyen. */
  tagadja: string[];
}

export interface ParSzabaly extends SzabalyAlap {
  csoportok: PanaszCsoport[];
  legalabb: number;
}

export interface IdoablakSzabaly extends SzabalyAlap {
  panasz: string;
  /** Ennél RÉGEBBI kezdet (óra), kizárólag. */
  minOra: number | null;
  /** Legfeljebb ennyi órája kezdődött, beleértve. */
  maxOra: number | null;
}

export interface PanaszSzabalyok {
  id: string;
  label: I18n;
  note?: string;
  parok: ParSzabaly[];
  idoablakok: IdoablakSzabaly[];
}

export function loadPanaszSzabalyok(path: string): PanaszSzabalyok {
  return JSON.parse(readFileSync(path, "utf8")) as PanaszSzabalyok;
}

/** Mit tud a rekord egy panaszról. */
export type PanaszAllapot = "fennall" | "tagadott" | "nemKerdezett" | "ellentmondas";

export function panaszAllapot(reg: Registry, state: CaseState, id: string): PanaszAllapot {
  const van = rosterOf(reg, state, AKTIV).includes(id);
  const nincs = rosterOf(reg, state, TAGADOTT).includes(id);
  if (van && nincs) return "ellentmondas";
  return van ? "fennall" : nincs ? "tagadott" : "nemKerdezett";
}

export interface PanaszJelzes {
  id: string;
  fajta: "panasz" | "par" | "idoablak" | "ellentmondas" | "datalas";
  /**
   * `fennall`         a feltételek teljesülnek
   * `kerdezendo`      egy tünet megvan, a párját még nem kérdezték meg
   * `nemEldontheto`   a panaszok megvannak, de hiányzik hozzá egy adat
   */
  allapot: "fennall" | "kerdezendo" | "nemEldontheto";
  cim: string;
  miert: string;
  teendo?: string;
  /** Aláíratlan szabályból származik — a felületnek jelölnie KELL. */
  alairatlan: boolean;
  /** Az elsődleges forrás, amivel az aláírónak össze kell vetnie. */
  forras?: string;
}

const SZOVEG = {
  hu: {
    vorosZaszlo: "vörös zászló",
    egyutt: "együtt fennáll",
    fennall: "fennáll",
    kerdezd: "még nem kérdezték meg",
    hianyzik: "nem dönthető el, hiányzó vagy bizonytalan adat",
    nincsKezdet: "a kezdet időpontja nincs rögzítve",
    jovo: "a kezdet időpontja a jövőben van",
    perce: (n: number) => `${n} perce kezdődött`,
    oraja: (n: number) => `${n} órája kezdődött`,
    ellentmondas: "aktívként és tagadottként is szerepel; tisztázásig fennállónak tekintjük",
  },
  en: {
    vorosZaszlo: "red flag",
    egyutt: "present together",
    fennall: "present",
    kerdezd: "not asked yet",
    hianyzik: "cannot be decided, missing or uncertain data",
    nincsKezdet: "the time of onset is not recorded",
    jovo: "the time of onset is in the future",
    perce: (n: number) => `started ${n} minutes ago`,
    oraja: (n: number) => `started ${n} hours ago`,
    ellentmondas: "listed as both active and denied; treated as present until clarified",
  },
};

function helyzet(
  reg: Registry, state: CaseState, helyzetek: Condition[][],
): { ertek: boolean | "unknown"; hianyzik: string[] } {
  if (!helyzetek.length) return { ertek: true, hianyzik: [] };
  const hianyzik = new Set<string>();
  for (const csoport of helyzetek) {
    const e = csoport.map((c) => ({ c, ...kiertekel(reg, state, c) }));
    if (e.every((x) => x.ertek === true)) return { ertek: true, hianyzik: [] };
    if (e.some((x) => x.ertek === false)) continue;
    for (const x of e) if (x.ertek === "unknown") hianyzik.add(x.c.var);
  }
  return { ertek: hianyzik.size ? "unknown" : false, hianyzik: [...hianyzik] };
}

/**
 * Minden jelzés az adott állapotban. A `fennall` előre kerül, a megkérdezendő
 * a végére: a felület sorrendje a sürgősségé.
 */
export function panaszJelzesek(
  reg: Registry, dict: ComplaintDict, sz: PanaszSzabalyok, state: CaseState,
  lang: Lang = "hu",
): PanaszJelzes[] {
  const T = SZOVEG[lang];
  const L = (x?: I18n) => x?.[lang] ?? x?.hu ?? "";
  const mezo = (id: string) => L(reg.get(id)?.label) || id;
  const aktiv = rosterOf(reg, state, AKTIV);
  const out: PanaszJelzes[] = [];
  const szabalybol = (r: SzabalyAlap): Pick<PanaszJelzes,
    "id" | "cim" | "teendo" | "alairatlan" | "forras"> => ({
    id: r.id, cim: L(r.label), teendo: L(r.teendo),
    alairatlan: r.alairas === null, forras: r.forras.elsodleges,
  });

  for (const id of aktiv) {
    const nev = L(dict.get(id)?.label) || id;
    if (panaszAllapot(reg, state, id) === "ellentmondas") {
      out.push({ id: `ellentmondas:${id}`, fajta: "ellentmondas", allapot: "nemEldontheto",
        cim: nev, miert: T.ellentmondas, alairatlan: false });
    }
    const f = dict.redflagState(reg, state, id);
    if (f.flag === false) continue;
    const hianyzik = (dict.get(id)?.redflagWhen ?? [])
      .filter((c) => kiertekel(reg, state, c).ertek === "unknown").map((c) => mezo(c.var));
    out.push({ id: `panasz:${id}`, fajta: "panasz",
      allapot: f.flag === true ? "fennall" : "nemEldontheto", cim: nev,
      miert: f.flag === true ? T.vorosZaszlo : `${T.hianyzik}: ${hianyzik.join(", ")}`,
      alairatlan: false });
  }

  for (const r of sz.parok) {
    const van = r.csoportok.filter((c) => c.barmelyik.some((id) => aktiv.includes(id)));
    if (!van.length) continue;
    const nyitott = r.csoportok.filter((c) => !van.includes(c)
      && !c.tagadja.every((id) => panaszAllapot(reg, state, id) === "tagadott"));
    if (van.length + nyitott.length < r.legalabb) continue;
    const h = helyzet(reg, state, r.helyzetek);
    if (h.ertek === false) continue;
    const nevek = (cs: PanaszCsoport[]) => cs.map((c) => L(c.nev)).join(" + ");
    const teljes = van.length >= r.legalabb;
    const reszek = [`${nevek(van)}: ${teljes ? T.egyutt : T.fennall}`];
    if (!teljes) reszek.push(`${nyitott.map((c) => L(c.nev)).join(", ")}: ${T.kerdezd}`);
    if (h.ertek === "unknown") reszek.push(`${T.hianyzik}: ${h.hianyzik.map(mezo).join(", ")}`);
    const alap = szabalybol(r);
    // Amíg csak kérdés van, teendőt nem mutatunk: az a gyanút ténynek láttatná.
    if (!teljes) delete alap.teendo;
    out.push({ ...alap, fajta: "par", miert: reszek.join("; "),
      allapot: !teljes ? "kerdezendo" : h.ertek === "unknown" ? "nemEldontheto" : "fennall" });
  }

  for (const r of sz.idoablakok) {
    if (!aktiv.includes(r.panasz)) continue;
    const h = helyzet(reg, state, r.helyzetek);
    if (h.ertek === false) continue;
    const alap = { ...szabalybol(r), fajta: "idoablak" as const };
    const k = resolve(reg, state, KEZDET, r.panasz);
    const ora = k.state === "ok"
      ? (Date.parse(state.ctx.now) - Date.parse(String(k.value))) / 3_600_000 : NaN;
    if (!Number.isFinite(ora) || ora < 0) {
      out.push({ ...alap, allapot: "nemEldontheto", miert: ora < 0 ? T.jovo : T.nincsKezdet });
      continue;
    }
    if (r.minOra !== null && ora <= r.minOra) continue;
    if (r.maxOra !== null && ora > r.maxOra) continue;
    const reszek = [ora < 2 ? T.perce(Math.floor(ora * 60)) : T.oraja(Math.floor(ora))];
    if (h.ertek === "unknown") reszek.push(`${T.hianyzik}: ${h.hianyzik.map(mezo).join(", ")}`);
    out.push({ ...alap, allapot: h.ertek === "unknown" ? "nemEldontheto" : "fennall",
      miert: reszek.join("; ") });
  }

  const rang = { fennall: 0, nemEldontheto: 1, kerdezendo: 2 };
  const fajta = { par: 0, idoablak: 1, panasz: 2, ellentmondas: 3, datalas: 4 };
  return out.sort((a, b) => rang[a.allapot] - rang[b.allapot] || fajta[a.fajta] - fajta[b.fajta]);
}

export function validatePanaszSzabalyok(
  sz: PanaszSzabalyok, reg: Registry, dict: ComplaintDict,
): RegistryIssue[] {
  const out: RegistryIssue[] = [];
  const hiba = (id: string, message: string) => out.push({ severity: "error", id, message });
  const mind: SzabalyAlap[] = [...sz.parok, ...sz.idoablakok];
  const latott = new Set<string>();

  for (const r of mind) {
    if (latott.has(r.id)) hiba(r.id, "két szabály ugyanazzal az azonosítóval");
    latott.add(r.id);
    if (!r.label.hu || !r.teendo.hu) hiba(r.id, "hiányzik a magyar címke vagy teendő");
    if (!r.forras?.elsodleges?.trim() || !r.forras?.megnezve?.trim()) {
      hiba(r.id, "a szabálynak meg kell neveznie az elsődleges és a ténylegesen megnézett forrást");
    }
    if (r.alairas !== null) {
      hiba(r.id, "aláírás kézzel nem írható be: a szabály tartalmához kötött lenyomat kell hozzá");
    }
    for (const c of r.helyzetek.flat()) {
      if (!reg.get(c.var)) hiba(r.id, `ismeretlen változóra hivatkozik: ${c.var}`);
    }
  }
  for (const r of sz.parok) {
    if (r.legalabb < 2 || r.legalabb > r.csoportok.length) {
      hiba(r.id, `a „legalább” (${r.legalabb}) nem értelmes ${r.csoportok.length} csoportnál`);
    }
    for (const c of r.csoportok) {
      if (!c.barmelyik.length || !c.tagadja.length) hiba(r.id, `üres panaszcsoport: ${c.nev.hu}`);
      for (const id of [...c.barmelyik, ...c.tagadja]) {
        if (!dict.get(id)) hiba(r.id, `ismeretlen panasz: ${id}`);
      }
    }
  }
  for (const r of sz.idoablakok) {
    const t = dict.get(r.panasz);
    if (!t) hiba(r.id, `ismeretlen panasz: ${r.panasz}`);
    else if (!t.asks?.includes(KEZDET)) {
      hiba(r.id, `${r.panasz} nem kérdezi meg a kezdet időpontját, így az ablak sosem értékelhető`);
    }
    if (r.minOra === null && r.maxOra === null) hiba(r.id, "az időablaknak nincs határa");
    if (r.minOra !== null && r.maxOra !== null && r.minOra >= r.maxOra) {
      hiba(r.id, "az időablak alsó határa nem kisebb a felsőnél");
    }
  }
  const nyers = mind.filter((r) => r.alairas === null).length;
  if (nyers) {
    out.push({ severity: "warning", id: sz.id,
      message: `${nyers}/${mind.length} panaszpár- és időablak-szabály aláíratlan — ` +
        `tájékoztatásként látszanak, riasztás nem indul belőlük` });
  }
  return out;
}
