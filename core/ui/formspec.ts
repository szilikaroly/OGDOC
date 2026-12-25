/**
 * Regiszter → űrlapleírás. DOM-mentes: a felület ezt rendereli, de nem tud
 * semmit, amit a regiszter ne mondana meg. Ugyanez a leírás megy a webes
 * React-komponensbe és bármely más rendererbe.
 */
import type { Registry } from "../registry.ts";
import { pick } from "../i18n.ts";
import { hozzarendel, type FunkcioKeszlet } from "./funkciok.ts";
import type { VariableDef } from "../types.ts";
import { DerivationGraph } from "../derive/graph.ts";
import { idosoros } from "../idosor/idosor.ts";
import { cimzes } from "./modulcimek.ts";
import type { ModulCimKeszlet } from "./modulcimek.ts";

export interface FieldSpec {
  id: string;
  label: string;
  control: "number" | "text" | "date" | "datetime" | "select" | "multi" | "tristate" | "checkbox" | "readonly";
  /** Példányosított mező: a névsor minden elemére külön érték. */
  scopedBy?: { dimension: string; roster: string };
  /** Sorozatként mért érték: korábbi időpontra is rögzíthető. */
  idosoros?: boolean;
  unit?: string | null;
  min?: number | null;
  max?: number | null;
  step?: number | null;
  options?: Array<{ code: string | number; label: string; unknown?: boolean }>;
  /** Számított mező: nem szerkeszthető, a képlet magyarázata megjelenik. */
  computed?: { explain?: string; inputs: string[] };
  /** Ez a mező javaslatot kaphat — a felület forrásjelzést és visszaállítást ad. */
  prefillable?: boolean;
  /** Beteg-azonosító: külön jelölés, exportból kimarad. */
  phi?: boolean;
  /**
   * A CÍMKE NEM A KÉRT NYELVEN VAN — forrásnyelvi alak.
   *
   * A felület ezt JELÖLI. Egy csendes visszaesés a forrásnyelvre azt adná,
   * hogy a felhasználó „angol” felületet lát magyar tartalommal, és nem
   * tudja, melyik szó melyik.
   */
  labelFallback?: boolean;
  /** Mely opciók címkéje forrásnyelvi. */
  optionsFallback?: boolean;
  hint?: string;
  /** A súgó forrásnyelvi — a felület jelöli, mint a címkénél. */
  hintFallback?: boolean;
  /** Click-open lelet: alapból csukva; kóros vagy korlátozott értéknél nyílik a lánc. */
  finding?: {
    normal: string | number;
    limited?: string | number;
    impossible?: string | number;
    cascade: string[];
  };
  /** Ez a mező részletező — csak akkor látszik, ha valamelyik kapuja nyitva van. */
  openedBy?: string[];
  /** A beteg tölti ki a betegfelvételkor. */
  patientEntry?: boolean;
  /** Melyik funkcióhoz tartozik a szakaszon belül (`egyeb`, ha egyikhez sem). */
  fn?: string;
}

/** Egy szakasz fő funkciója — a kezdőlap egy csempéje, aztán egy fül. */
export interface FunctionSpec {
  key: string;
  /** `null` az automatikus „Egyebek”-nél — a felület a saját szótárából nevezi. */
  title: string | null;
  titleFallback: boolean;
  description: string | null;
  planned: boolean;
  fields: string[];
}

export interface SectionSpec {
  module: string;
  /** A megjelenítendő cím — a `registry/felulet/modulcimek.json`-ból. */
  title: string;
  /** Igaz, ha a cím nem a kért nyelven van, vagy egyáltalán nincs — a felület jelöli. */
  titleFallback: boolean;
  description: string | null;
  /** A navigátor csoportja és annak címe, sorrendje. */
  group: string;
  groupTitle: string;
  groupOrder: number;
  fields: FieldSpec[];
  /** A kezdőlap fő funkciói — csak ott, ahol a regiszter kimondja. */
  functions?: FunctionSpec[];
  /** Virtuális szakasz: más modulok mezőiből, egy vizit köré. */
  virtual?: boolean;
}

const CONTROL: Record<string, FieldSpec["control"]> = {
  quantity: "number", text: "text", date: "date", datetime: "datetime",
  coded: "select", "coded-multi": "multi", tristate: "tristate", bool: "checkbox",
  structured: "text",
};

export function buildFormSpec(
  reg: Registry, lang: "hu" | "en" = "hu", cimek: ModulCimKeszlet | null = null,
  funkciok: FunkcioKeszlet | null = null,
): SectionSpec[] {
  // melyik mezőt melyik lelet nyitja meg — a gráf megfordítva
  const openedBy = new Map<string, string[]>();
  const gate = (t: string, by: string) =>
    openedBy.set(t, [...(openedBy.get(t) ?? []), by]);
  for (const d of reg.all()) {
    for (const t of d.finding?.cascade ?? []) gate(t, d.id);
    for (const o of d.valueSet ?? []) for (const t of o.opens ?? []) gate(t, d.id);
  }
  // A FELÜLETI SZAKASZ ≠ A REGISZTER-MODUL. A funkciókészlet mondja meg, mely
  // mező megy virtuális szakaszba (a nőgyógyászat a státusz kolposzkópiáját
  // viszi), és melyik funkció alá. Ami nincs kimondva, marad a moduljában.
  const hozz = funkciok ? hozzarendel(funkciok, reg.all().filter((d) => !d.aliasOf).map((d) => d.id)) : null;
  const virtualis = new Set(funkciok?.szakaszok.filter((x) => x.virtualis).map((x) => x.kulcs) ?? []);
  const byModule = new Map<string, FieldSpec[]>();
  for (const d of reg.all()) {
    if (d.aliasOf || d.belso) continue;            // a mirror nem önálló mező, a belső nem űrlapmező
    const f = fieldOf(d, lang, reg);
    const cel = hozz?.mezo.get(d.id);
    if (cel) f.fn = cel.funkcio;
    const szakasz = cel && virtualis.has(cel.szakasz) ? cel.szakasz : d.module;
    if (d.finding) {
      f.finding = {
        normal: d.finding.normal,
        limited: d.finding.limited,
        impossible: d.finding.impossible,
        cascade: d.finding.cascade ?? [],
      };
    }
    const gates = openedBy.get(d.id);
    if (gates) f.openedBy = gates;
    if (d.patientEntry) f.patientEntry = true;
    byModule.set(szakasz, [...(byModule.get(szakasz) ?? []), f]);
  }
  // A SORREND A BETEGÚTÉ, NEM AZ ÁBÉCÉÉ. Cím nélkül (cimek === null) marad
  // az ábécé — a régi viselkedés —, mert akkor nincs mi szerint rendezni.
  return [...byModule.entries()]
    .map(([module, fields]) => {
      const sz = funkciok?.szakaszok.find((x) => x.kulcs === module);
      const rendezett = sz ? funkcioSorrend(orderByFinding(fields), sz.funkciok.map((f) => f.kulcs)) : orderByFinding(fields);
      const sec: SectionSpec = { module, ...cimzes(cimek, module, lang), fields: rendezett };
      if (sz) {
        sec.functions = sz.funkciok.map((f) => {
          const t = pick(f.cim, lang);
          return {
            key: f.kulcs, title: t.text || f.kulcs, titleFallback: t.fallback,
            description: f.leiras ? (pick(f.leiras, lang).text || null) : null,
            planned: Boolean(f.tervezett),
            fields: rendezett.filter((x) => x.fn === f.kulcs).map((x) => x.id),
          };
        });
        const egyeb = rendezett.filter((x) => !x.fn);
        if (egyeb.length) {
          for (const x of egyeb) x.fn = "egyeb";
          sec.functions.push({ key: "egyeb", title: null, titleFallback: false, description: null,
            planned: false, fields: egyeb.map((x) => x.id) });
        }
        if (sz.virtualis) sec.virtual = true;
      }
      return sec;
    })
    .sort((a, b) => a.groupOrder - b.groupOrder || a.title.localeCompare(b.title, lang));
}

/** A funkciók sorrendje a regiszteré; egy funkción belül a lelet-sorrend marad. */
function funkcioSorrend(fields: FieldSpec[], kulcsok: string[]): FieldSpec[] {
  const rang = new Map(kulcsok.map((k, i) => [k, i]));
  const r = (f: FieldSpec) => (f.fn && rang.has(f.fn) ? rang.get(f.fn)! : kulcsok.length);
  return fields.map((f, i) => [f, i] as const).sort((a, b) => r(a[0]) - r(b[0]) || a[1] - b[1]).map(([f]) => f);
}

/**
 * A részletező mező a LELETJE UTÁN jöjjön.
 *
 * A regiszter sorrendje ábécés, ezért a „Zörej fokozata” a „Szívhallgatózás”
 * elé kerülne — a felületen ez érthetetlen. A lelet nyitja meg a részletet,
 * tehát alatta a helye.
 */
function orderByFinding(fields: FieldSpec[]): FieldSpec[] {
  const byId = new Map(fields.map((f) => [f.id, f]));
  const placed = new Set<string>();
  const out: FieldSpec[] = [];
  for (const f of fields) {
    if (f.openedBy && f.openedBy.some((g) => byId.has(g))) continue;  // majd a leletje után
    if (placed.has(f.id)) continue;
    out.push(f); placed.add(f.id);
    for (const t of f.finding?.cascade ?? []) {
      const d = byId.get(t);
      if (d && !placed.has(t)) { out.push(d); placed.add(t); }
    }
  }
  // az opció-nyitott mezők a kérdésük után; ami marad, a végére
  for (const f of fields) if (!placed.has(f.id)) out.push(f);
  return out;
}

function fieldOf(d: VariableDef, lang: "hu" | "en", reg: Registry): FieldSpec {
  const computed = d.derivation?.kind === "computed";
  const f: FieldSpec = {
    id: d.id,
    label: pick(d.label, lang).text || d.id,
    ...(pick(d.label, lang).fallback ? { labelFallback: true } : {}),
    control: computed ? "readonly" : CONTROL[d.datatype] ?? "text",
    unit: d.unit ?? null,
    phi: d.phi === true,
  };
  if (idosoros(d)) f.idosoros = true;
  if (d.scopedBy) f.scopedBy = { dimension: d.scopedBy.dimension, roster: d.scopedBy.roster };
  if (d.domain) {
    f.min = d.domain.min ?? null;
    f.max = d.domain.max ?? null;
    f.step = d.domain.step ?? null;
  }
  if (d.valueSet?.length) {
    // AZ OPCIÓCÍMKE UGYANÚGY. Egy legördülő, aminek fele angol, fele magyar,
    // rosszabb, mint a következetesen forrásnyelvi — mert az elsőnél a
    // felhasználó azt hiszi, érti.
    if (d.valueSet.some((o) => !(lang === "hu" ? o.label_hu : o.label_en))) {
      f.optionsFallback = true;
    }
    f.options = d.valueSet.map((o) => ({
      code: o.code,
      label: (lang === "hu" ? o.label_hu : o.label_en) ?? o.label_hu ?? String(o.code),
      unknown: o.flags?.includes("unknown") || undefined,
    }));
  }
  if (d.derivation?.kind === "computed") {
    f.computed = { explain: d.derivation.explain?.[lang], inputs: reg.computedInputs(d.id) };
  }
  if (d.derivation?.kind === "prefill") f.prefillable = true;
  // A SÚGÓ IS VISSZAESIK A FORRÁSNYELVRE — JELÖLVE. Korábban a célnyelvi
  // alak hiányában a súgó egyszerűen ELTŰNT: az angol felületen 350 mező
  // mérési útmutatója némán hiányzott, miközben a címke ugyanott forrásnyelvi
  // jellel megjelent. A hiányzó fordítás nem hiányzó tudás.
  const sugo = pick(d.documentation.howToMeasure ?? {}, lang).text
    ? pick(d.documentation.howToMeasure!, lang)
    : pick(d.documentation.pitfalls ?? {}, lang);
  if (sugo.text) { f.hint = sugo.text; if (sugo.fallback) f.hintFallback = true; }
  return f;
}

/** Mezőnkénti dokumentáció — a ⇦ FELTÖLTI és ⇨ EZT TÖLTI lista GENERÁLT. */
export function fieldDoc(reg: Registry, id: string, lang: "hu" | "en" = "hu"): string {
  const d = reg.get(id);
  if (!d) throw new Error(`Ismeretlen változó: ${id}`);
  const g = new DerivationGraph(reg);
  const L = (x?: Record<string, string | undefined> | null) => x?.[lang] ?? "";
  const lines: string[] = [];

  lines.push(`${d.id} — ${d.label[lang] ?? d.id}    [v${d.version}, ${d.status}]`);
  lines.push("");
  const doc = d.documentation;
  if (L(doc.definition)) lines.push(pad("MI EZ", L(doc.definition)));
  if (L(doc.howToMeasure)) lines.push(pad("HOGYAN MÉRD", L(doc.howToMeasure)));
  if (L(doc.pitfalls)) lines.push(pad("CSAPDÁK", L(doc.pitfalls)));
  if (L(doc.whyItMatters)) lines.push(pad("MIÉRT SZÁMÍT", L(doc.whyItMatters)));
  lines.push("");

  if (d.domain) {
    const r = [d.domain.min, d.domain.max].filter((x) => x != null).join("–");
    const parts = [r ? `${r}${d.unit ? " " + d.unit : ""}` : ""];
    if (d.domain.plausible) parts.push(`szokásos ${d.domain.plausible.join("–")}`);
    if (d.domain.critical) {
      const [lo, hi] = d.domain.critical;
      parts.push(`kritikus ${lo != null ? "≤" + lo : ""}${lo != null && hi != null ? " / " : ""}${hi != null ? "≥" + hi : ""}`);
    }
    lines.push(pad("TARTOMÁNY", parts.filter(Boolean).join(" │ ")));
  }
  if (d.validity) {
    lines.push(pad("ÉRVÉNYESSÉG", Object.entries(d.validity).map(([k, v]) => `${k} ${v}`).join(" │ ")));
  }
  const codes = [
    d.standards?.loinc && `LOINC ${d.standards.loinc}`,
    d.standards?.snomed && `SNOMED ${d.standards.snomed}`,
    d.standards?.fhir && `FHIR ${d.standards.fhir.resource}`,
  ].filter(Boolean);
  if (codes.length) lines.push(pad("KÓDOK", codes.join(" │ ")));
  if (d.phi) lines.push(pad("JELÖLÉS", "phi — beteg-azonosító, az exportból és a lekérdezőből kimarad"));
  lines.push("");

  const src = g.sourcesOf(id);
  const con = g.consumersOf(id);
  lines.push(pad("⇦ FELTÖLTI", src.length ? src.join(" · ") : "—"));
  lines.push(pad("⇨ EZT TÖLTI", con.length ? con.join(" · ") : "—"));
  if (con.length) {
    const impact = g.impactOf(id);
    lines.push(pad("", `(${con.length} közvetlen, ${impact.length} összesen érintett — módosításkor mind újraszámol)`));
  }
  if (d.evidence?.length) {
    lines.push("");
    lines.push(pad("BIZONYÍTÉK", d.evidence.map((e) => e.cite + (e.doi ? ` · doi:${e.doi}` : "")).join("\n" + " ".repeat(15))));
  }
  return lines.join("\n");
}

function pad(key: string, val: string): string {
  return key.padEnd(14) + " " + val;
}
