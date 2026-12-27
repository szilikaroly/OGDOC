/**
 * MUNKALISTA — ami valakire vár, egy helyen.
 *
 * Három sor, egy szerkezet:
 *
 *   · NYUGTÁZATLAN: kritikus érték, vörös zászlós panasz, ellentmondó vércsoport.
 *   · KINTLÉVŐ: amit megrendeltek, és még nincs eredménye.
 *   · ÁTNÉZENDŐ: betegtől kapott vagy dokumentumból kiolvasott adat, amit
 *     ember még nem erősített meg.
 *
 * MINDEN TÉTELNEK KORA VAN, és egy soron belül csak a kor rangsorol. „Késik”
 * minősítés nincs: hogy melyik lelet mikorra várható, azt a labor mondja meg.
 *
 * EGY KRITIKUS ÉRTÉK NEM TŰNIK EL ATTÓL, HOGY A KÖVETKEZŐ JOBB. A 6,8-as
 * káliumot látnia kellett valakinek akkor is, ha az ismételt 4,5 lett.
 *
 * A NYUGTA AZT JELENTI: „LÁTTAM”. Nem azt, hogy a teendő megtörtént, és nem
 * helyettesíti a riasztási rendet (`core/riasztas/`): itt nincs címzett és
 * nincs eszkaláció, mert azt a szervezet még nem írta alá. Az aláíratlan
 * panaszpár- és delta-szabályok ezért nem kerülnek ide.
 */
import type { CaseState, Lang, Value } from "../types.ts";
import type { Registry, RegistryIssue } from "../registry.ts";
import { resolve } from "../derive/resolve.ts";
import { akkoriAllapot, egyIdopontraEgy, idosoros } from "../idosor/idosor.ts";
import { kritikusHatar } from "../ui/meres.ts";
import { needsConfirmation } from "../ui/output.ts";
import { atvett, nyitottJavaslatok } from "../nyilvantartas/atvitel.ts";
import type { PanaszJelzes } from "../complaints/jelzesek.ts";
import type { EllentmondoEredmeny } from "../idosor/delta.ts";
import type { ProposalStore } from "../import/proposals.ts";

/** Itt gyűlnek a nyugták: értékük a nyugtázott tétel kulcsa. */
export const NYUGTA = "munkalista.nyugta";
/** A megrendelt vizsgálatok névsora; a kódja annak a mezőnek az azonosítója, ahová az eredmény érkezik. */
export const RENDELT = "lab.ordered";
/** Vizsgálat, amelynek nincs saját eredménymezője: csak kézzel vehető le a listáról. */
export const MEZO_NELKUL = ["histology"];
const FOLYAMATBAN = "pending";

export type Sor = "nyugtazatlan" | "kintlevo" | "atnezendo";

export interface MunkaTetel {
  /** A tétel azonossága. Új érték új kulcs: a régi nyugta nem fedi le. */
  kulcs: string;
  sor: Sor;
  fajta: "kritikus" | "vorosZaszlo" | "ellentmondas" | "megrendelt" | "folyamatban" | "beteg" | "korabbiEset" | "import";
  /** Melyik mezőről szól; a felület ide ugrik. */
  mezo: string;
  cim: string;
  /** A szám és a határ, ha van. */
  ertek: string | null;
  /** Mióta vár. */
  ota: string;
}

export interface Nyugtazott { kulcs: string; cim: string; ertek: string | null; ki: string; mikor: string }

export interface Munkalista {
  nyugtazatlan: MunkaTetel[];
  kintlevo: MunkaTetel[];
  atnezendo: MunkaTetel[];
  nyugtazott: Nyugtazott[];
}

export interface MunkaForras {
  jelzesek: PanaszJelzes[];
  ellentmondok: EllentmondoEredmeny[];
  importok?: ProposalStore | null;
}

const ms = (t: string) => Date.parse(t);

/** Idő szerint, azonos időnél a rögzítés sorrendjében. */
const idorend = (v: Value[]) => [...v].sort((a, b) => ms(a.t) - ms(b.t));

/** Mióta áll fenn megszakítás nélkül egy tétel egy névsorban. */
function miotaTag(ertekek: Value[], kod: string): string | null {
  let ota: string | null = null;
  for (const v of idorend(ertekek)) {
    if (Array.isArray(v.value) && v.value.includes(kod)) ota ??= v.t;
    else ota = null;
  }
  return ota;
}

function kritikusok(reg: Registry, state: CaseState, L: (id: string) => string, lang: Lang): MunkaTetel[] {
  const out: MunkaTetel[] = [];
  for (const d of reg.all()) {
    if (d.aliasOf || d.datatype !== "quantity" || d.scopedBy) continue;
    const tabla = d.domain?.criticalByContext;
    if (!d.domain?.critical && !tabla) continue;
    const ertekek = egyIdopontraEgy((state.values[d.id] ?? [])
      .filter((v) => typeof v.value === "number" && (v.unit ?? null) === (d.unit ?? null)));
    for (const v of ertekek) {
      const n = v.value as number;
      // A határ is a mérés idejének helyzetéhez tartozik, nem a mostanihoz.
      const h = kritikusHatar(reg, tabla ? akkoriAllapot(reg, state, v.t) : state, d.id);
      if (!h) continue;
      const alatt = h[0] != null && n < h[0], felett = h[1] != null && n > h[1];
      if (!alatt && !felett) continue;
      // A levezetett érték ideje mindig a „most”: a bemenetei adják a korát.
      const ota = d.derivation
        ? reg.computedInputs(d.id).flatMap((i) => state.values[i] ?? []).map((x) => x.t)
          .sort((a, b) => ms(b) - ms(a))[0] ?? v.t
        : v.t;
      out.push({
        kulcs: `kritikus:${d.id}@${ota}=${n}`, sor: "nyugtazatlan", fajta: "kritikus", mezo: d.id,
        cim: L(d.id), ota,
        ertek: `${n.toLocaleString(lang)}${d.unit ? " " + d.unit : ""} ` +
          `(${alatt ? "<" : ">"} ${(alatt ? h[0] : h[1])!.toLocaleString(lang)})`,
      });
    }
  }
  return out;
}

export function munkalista(
  reg: Registry, state: CaseState, f: MunkaForras, lang: Lang = "hu",
): Munkalista {
  const L = (id: string) => {
    const l = reg.get(id)?.label;
    return l?.[lang] ?? l?.hu ?? id;
  };
  const kod = (id: string, k: string) => {
    const o = reg.get(id)?.valueSet?.find((x) => x.code === k);
    return (lang === "en" ? o?.label_en : undefined) ?? o?.label_hu ?? k;
  };

  // 1. NYUGTÁRA VÁR
  const jelzett = kritikusok(reg, state, L, lang);
  for (const j of f.jelzesek) {
    if (j.fajta !== "panasz" || j.allapot !== "fennall") continue;
    const id = j.id.slice("panasz:".length);
    const ota = miotaTag(state.values["compl.active"] ?? [], id) ?? state.ctx.now;
    jelzett.push({ kulcs: `${j.id}@${ota}`, sor: "nyugtazatlan", fajta: "vorosZaszlo",
      mezo: "compl.active", cim: j.cim, ertek: null, ota });
  }
  for (const e of f.ellentmondok) {
    const ota = e.eredmenyek.at(-1)!.t;
    jelzett.push({ kulcs: `ellentmondas:${e.id}@${ota}`, sor: "nyugtazatlan", fajta: "ellentmondas",
      mezo: e.id, cim: e.label, ertek: e.eredmenyek.map((x) => x.ertek).join(" → "), ota });
  }
  const nyugtak = new Map<string, Value>();
  for (const v of state.values[NYUGTA] ?? []) {
    if (!nyugtak.has(String(v.value))) nyugtak.set(String(v.value), v);   // az ELSŐ átvétel számít
  }

  // 2. KINTLÉVŐ
  const kintlevo: MunkaTetel[] = [];
  const rendelt = resolve(reg, state, RENDELT);
  for (const k of Array.isArray(rendelt.value) ? rendelt.value as string[] : []) {
    const ota = miotaTag(state.values[RENDELT] ?? [], k);
    if (!ota) continue;
    // Csak a rendelés UTÁNI mérés eredménye zárja le. Egy utólag beírt régi
    // lelet nem, különben a friss rendelés némán eltűnne a listáról.
    if ((state.values[k] ?? []).some((v) => ms(v.t) >= ms(ota))) continue;
    kintlevo.push({ kulcs: `megrendelt:${k}@${ota}`, sor: "kintlevo", fajta: "megrendelt",
      mezo: RENDELT, cim: kod(RENDELT, k), ertek: null, ota });
  }
  for (const d of reg.all()) {
    if (d.aliasOf || d.scopedBy || !d.valueSet?.some((o) => o.code === FOLYAMATBAN)) continue;
    const sor = egyIdopontraEgy(state.values[d.id] ?? []);
    if (sor.at(-1)?.value !== FOLYAMATBAN) continue;
    let i = sor.length - 1;
    while (i > 0 && sor[i - 1].value === FOLYAMATBAN) i--;
    kintlevo.push({ kulcs: `folyamatban:${d.id}@${sor[i].t}`, sor: "kintlevo", fajta: "folyamatban",
      mezo: d.id, cim: L(d.id), ertek: null, ota: sor[i].t });
  }

  // 3. ÁTNÉZENDŐ
  const varo = needsConfirmation(reg, state, lang);
  const atnezendo: MunkaTetel[] = varo.filter((c) => c.forras === "beteg").map((c) => ({
    kulcs: `beteg:${c.id}@${c.t}`, sor: "atnezendo", fajta: "beteg", mezo: c.id, cim: c.label, ota: c.t,
    ertek: (Array.isArray(c.value) ? c.value : [c.value]).map((x) => kod(c.id, String(x))).join(", "),
  }));
  // Az átvett adat EGY tétel: harminc külön sor a többi beteg teendőit takarná el.
  const atvettek = varo.filter((c) => c.forras === "korabbiEset"), kerdes = nyitottJavaslatok(reg, state);
  if (atvettek.length || kerdes.length) {
    const ota = [...kerdes.map((j) => j.recordedAt),
      ...atvettek.flatMap((c) => state.values[c.id].filter(atvett).map((v) => v.recordedAt ?? v.t))]
      .sort((a, b) => ms(a) - ms(b))[0];
    atnezendo.push({ kulcs: `korabbiEset@${ota}`, sor: "atnezendo", fajta: "korabbiEset",
      mezo: (atvettek[0] ?? kerdes[0]).id, ota,
      cim: lang === "en" ? "Data from an earlier case" : "Korábbi esetből átvett adat",
      ertek: lang === "en" ? `${atvettek.length} to confirm, ${kerdes.length} to re-ask`
        : `${atvettek.length} megerősítendő, ${kerdes.length} újra kérdezendő` });
  }
  for (const p of f.importok?.byStatus("pending") ?? []) {
    const dok = f.importok!.document(p.document)!;
    atnezendo.push({ kulcs: `import:${p.id}`, sor: "atnezendo", fajta: "import", mezo: p.variable,
      cim: L(p.variable), ota: dok.receivedAt,
      ertek: `${kod(p.variable, String(p.value))}${p.unit ? " " + p.unit : ""} (${dok.title})` });
  }

  const kor = (a: MunkaTetel, b: MunkaTetel) => ms(a.ota) - ms(b.ota) || a.kulcs.localeCompare(b.kulcs);
  return {
    nyugtazatlan: jelzett.filter((x) => !nyugtak.has(x.kulcs)).sort(kor),
    kintlevo: kintlevo.sort(kor),
    atnezendo: atnezendo.sort(kor),
    nyugtazott: jelzett.filter((x) => nyugtak.has(x.kulcs)).map((x) => {
      const v = nyugtak.get(x.kulcs)!;
      return { kulcs: x.kulcs, cim: x.cim, ertek: x.ertek, ki: v.sourceRef ?? "?", mikor: v.t };
    }).sort((a, b) => ms(b.mikor) - ms(a.mikor)),
  };
}

export function validateMunkalista(reg: Registry): RegistryIssue[] {
  const out: RegistryIssue[] = [];
  const hiba = (id: string, message: string) => out.push({ severity: "error", id, message });
  if (!reg.get(NYUGTA)?.belso) hiba(NYUGTA, "a nyugta mezője hiányzik, vagy nem belső: kézzel írható lenne");
  const rendelt = new Set((reg.get(RENDELT)?.valueSet ?? []).map((o) => String(o.code)));
  if (!rendelt.size) hiba(RENDELT, "a megrendelt vizsgálatok névsora üres vagy hiányzik");
  for (const k of rendelt) {
    if (!MEZO_NELKUL.includes(k) && !reg.get(k)) hiba(RENDELT, `megrendelhető, de nincs hová érkeznie: ${k}`);
  }
  for (const d of reg.all()) {
    if (d.module === "lab" && idosoros(d) && !rendelt.has(d.id)) {
      hiba(d.id, `laborérték, de nem rendelhető meg: hiányzik a(z) ${RENDELT} értékkészletéből`);
    }
  }
  return out;
}
