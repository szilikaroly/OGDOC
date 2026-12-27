/**
 * Két generált kimenet minden rögzített leletből:
 *
 *   1. a BETEGNEK szóló szöveg — értéktől függetlenül, a normálisról is;
 *   2. a KLINIKUSNAK szóló javaslatok — beutalás, labor, képalkotás,
 *      kontroll, diéta.
 *
 * Egyik sem gépelt. Mindkettő a regiszterből és a rögzített értékből
 * generálódik, ezért nem tud eltérni attól, ami a rekordban van.
 */
import { atvett } from "../nyilvantartas/atvitel.ts";
import type { Registry } from "../registry.ts";
import type { CaseState, I18n, Lang, Recommendation } from "../types.ts";
import { resolve, rosterOf, usable } from "../derive/resolve.ts";
import { findingState, effectiveFinding } from "./disclosure.ts";
import { DerivationGraph } from "../derive/graph.ts";

const L = (x: I18n | undefined, lang: Lang): string | null =>
  x?.[lang] ?? x?.hu ?? x?.en ?? null;

export interface PatientLine {
  id: string;
  text: string;
  /** `false`, ha a mezőt nem rögzítették és az alapértelmezésből következik. */
  explicit: boolean;
  tone: "normal" | "abnormal" | "limited" | "impossible";
}

/**
 * A betegnek szóló összefoglaló.
 *
 * A normális lelet IS megjelenik: „a szívhangok vizsgálata eltérést nem
 * mutatott" többet mond a betegnek, mint a csend. De a nem rögzített mezőből
 * NEM állítunk semmit — az `explicit: false` sorok kimaradnak a beteg
 * példányából, mert azokat nem vizsgálták meg.
 */
export function patientSummary(
  reg: Registry, state: CaseState, lang: Lang = "hu",
): PatientLine[] {
  const out: PatientLine[] = [];
  for (const d of reg.all()) {
    if (d.aliasOf || !d.patientText) continue;
    const eff = effectiveFinding(reg, state, d.id);
    // A KIMARADT mezőről nem állítunk semmit — nem vizsgáltuk meg.
    if (!eff.explicit || eff.state === "omitted") continue;

    const text = L(d.patientText[eff.state as keyof typeof d.patientText] as I18n, lang);
    if (!text) continue;
    out.push({ id: d.id, text, explicit: true, tone: eff.state as PatientLine["tone"] });
  }
  return out;
}

export interface ActiveRecommendation extends Recommendation {
  /** Melyik változó váltotta ki — a felületen ez indokolja a javaslatot. */
  from: string;
  fromLabel: string;
  text: string;
}

const FEJFAJAS = ["compl.gen.headache", "compl.neuro.headache.visual"];
const LATASZAVAR = ["compl.gen.visualDisturbance", "compl.neuro.headache.visual"];

/**
 * MAGAS VÉRNYOMÁS FEJFÁJÁSSAL ÉS LÁTÁSZAVARRAL terhesen vagy gyermekágyban:
 * azonnali orvosi vizsgálat (tulajdonosi döntés, 2026-12-27). Nem kell hozzá
 * súlyos tartományú vérnyomás: a két tünet mellett a 158/98 sem várhat.
 */
function azonnaliHypertonia(reg: Registry, state: CaseState): string | null {
  const helyzet = usable(reg, state, "ctx.pregnant") === "pos"
    || usable(reg, state, "ctx.pathway") === "postpartum";
  if (!helyzet) return null;
  const panasz = rosterOf(reg, state, "compl.active");
  if (![FEJFAJAS, LATASZAVAR].every((t) => t.some((id) => panasz.includes(id)))) return null;
  const magas = (id: string, h: number) => Number(usable(reg, state, id) ?? NaN) >= h;
  return magas("vitals.bp.systolic", 140) ? "vitals.bp.systolic"
    : magas("vitals.bp.diastolic", 90) ? "vitals.bp.diastolic" : null;
}

/**
 * A klinikusnak szóló javaslatok a rögzített leletekből.
 *
 * A javaslat mellett MINDIG ott van, melyik mező váltotta ki. Egy indoklás
 * nélküli javaslatot a klinikus vagy vakon elfogad, vagy vakon elutasít —
 * mindkettő rossz.
 */
export function recommendations(
  reg: Registry, state: CaseState, lang: Lang = "hu",
): ActiveRecommendation[] {
  const out: ActiveRecommendation[] = [];
  const azonnal = azonnaliHypertonia(reg, state);
  if (azonnal) {
    const what = {
      hu: "Azonnali orvosi vizsgálat: magas vérnyomás fejfájással és látászavarral",
      en: "Immediate medical assessment: high blood pressure with headache and visual disturbance",
    };
    out.push({ when: "always", kind: "referral", what, urgency: "urgent", text: L(what, lang)!,
      from: azonnal, fromLabel: L(reg.get(azonnal)!.label, lang) ?? azonnal });
  }
  for (const d of reg.all()) {
    if (d.aliasOf || !d.recommends?.length) continue;
    const st = findingState(reg, state, d.id);
    const val = resolve(reg, state, d.id);

    for (const r of d.recommends) {
      if (r.code !== undefined) {
        if (val.state !== "ok" || val.value !== r.code) continue;
      } else if (r.when !== "always") {
        if (st === "omitted") continue;          // kimaradtból nem következtetünk
        if (st !== r.when) continue;
      }
      // Az azonnali vizsgálat mellett a halasztott ellenőrzés ellentmondás volna.
      if (azonnal && r.kind === "followup" && r.targetCode === "vitals.bp") continue;
      const text = L(r.what, lang);
      if (!text) continue;
      out.push({
        ...r, text, from: d.id,
        fromLabel: L(d.label, lang) ?? d.id,
      });
    }
  }
  const rank = { urgent: 0, soon: 1, routine: 2 } as const;
  return out.sort((a, b) =>
    (rank[a.urgency ?? "routine"] - rank[b.urgency ?? "routine"])
    || a.kind.localeCompare(b.kind));
}

export interface NeedsConfirmation {
  id: string;
  label: string;
  value: unknown;
  t: string;
  /** Kitől vagy honnan való: a beteg közlése, vagy egy korábbi eset. */
  forras: "beteg" | "korabbiEset";
  /** Vércsoportnál a kattintás nem lelet: csak új eredmény erősíti meg. */
  csakLelettel: boolean;
  /** Amire ez a mező hatna, ha megerősítenék — ez indokolja a sürgősséget. */
  wouldAffect: string[];
}

/**
 * A beteg által megadott vagy korábbi esetből átvett, de klinikus által még meg
 * nem erősített értékek.
 *
 * A betegfelvétel beteg oldalán rögzült anamnézis `patient` eredetet kap — ez a
 * precedencia legalja, tehát bármely klinikusi bejegyzés felülírja. De amíg
 * senki nem erősítette meg, **döntés nem épülhet rá**: egy hard-stop kaput a
 * beteg saját bejelölése önmagában nem húzhat meg.
 *
 * Sorozatként mért adatnál a klinikus RÉGEBBI mérése nem erősíti meg a beteg
 * frissebbjét: az otthon mért mai vérnyomás átnézésre vár.
 */
export function needsConfirmation(
  reg: Registry, state: CaseState, lang: Lang = "hu",
): NeedsConfirmation[] {
  const out: NeedsConfirmation[] = [];
  for (const d of reg.all()) {
    if (d.aliasOf || d.belso) continue;
    const vals = state.values[d.id] ?? [];
    if (!vals.length) continue;
    // Az átvett allergia részleteit a névsor megerősítése fedi le.
    const fromPatient = vals.filter((v) => v.provenance === "patient" || (atvett(v) && !d.scopedBy));
    if (!fromPatient.length) continue;
    const latest = [...fromPatient].sort((a, b) => Date.parse(b.t) - Date.parse(a.t))[0];
    const korabbi = atvett(latest);
    if (vals.some((v) => (v.provenance === "clinician"
        || (korabbi && (v.provenance === "device" || v.provenance === "imported")))
      && (d.cardinality !== "series" || Date.parse(v.t) >= Date.parse(latest.t)))) continue;
    out.push({
      id: d.id,
      label: L(d.label, lang) ?? d.id,
      value: latest.value,
      t: latest.t,
      forras: korabbi ? "korabbiEset" : "beteg",
      csakLelettel: korabbi && d.module === "lab",
      wouldAffect: new DerivationGraph(reg).impactOf(d.id),
    });
  }
  return out.sort((a, b) => b.wouldAffect.length - a.wouldAffect.length);
}
