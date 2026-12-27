/**
 * A webes API szállítás-független rétege.
 *
 * Itt NINCS http, nincs framework, nincs adatbázis — csak függvények, amik
 * kérés-objektumot kapnak és válasz-objektumot adnak. Ezért ugyanez a réteg
 * megy a Node-os csontvázba, a Cloudflare Worker alá és a TanStack server
 * function-ökbe: a szállítást cserélni kell, az üzleti logikát nem.
 *
 * Ez a `docs/01-architektura.md` portolhatósági szerződésének webes fele.
 */
import type { Registry } from "../core/registry.ts";
import type { CaseState } from "../core/types.ts";
import type { ComplaintDict } from "../core/complaints/registry.ts";
import { panaszJelzesek, type PanaszJelzes, type PanaszSzabalyok } from "../core/complaints/jelzesek.ts";
import { datalasKerdesek, type DatalasSzabalyok } from "../core/datalas/kerdesek.ts";
import { idosorok, idosoros, type Idosor } from "../core/idosor/idosor.ts";
import { meresiGyanuk, type MeresiGyanu } from "../core/idosor/gyanu.ts";
import { ellentmondoEredmenyek, type DeltaKeszlet, type EllentmondoEredmeny } from "../core/idosor/delta.ts";
import { CIKLUSFAZIS, type HelyiTartomanyok } from "../core/lab/korhazi.ts";
import { atvett, nyitottJavaslatok } from "../core/nyilvantartas/atvitel.ts";
import { munkalista, type Munkalista } from "../core/munkalista/munkalista.ts";
import { recompute, resolve, rosterOf, setValue, suggestPrefills } from "../core/derive/engine.ts";
import { DerivationGraph } from "../core/derive/graph.ts";
import { buildFormSpec, fieldDoc } from "../core/ui/formspec.ts";
import type { ModulCimKeszlet } from "../core/ui/modulcimek.ts";
import type { FunkcioKeszlet } from "../core/ui/funkciok.ts";
import { CALCULATORS, CALC_BY_ID } from "../core/calc/defs.ts";
import { runCalc } from "../core/calc/run.ts";
import { interactionCount, visibleFields } from "../core/ui/disclosure.ts";
import { needsConfirmation, patientSummary, recommendations } from "../core/ui/output.ts";
import { meresek, type MeresErtekeles } from "../core/ui/meres.ts";

export interface ValueView {
  id: string;
  value: unknown;
  state: "ok" | "missing" | "stale";
  provenance?: string;
  sourceRef?: string | null;
  /** Korábbi esetből átvett érték: mikori az adat. */
  korabbi?: string;
  /** `derived` értéknél: melyik képlet adta, emberi olvasatban. */
  formula?: string;
  ageMs?: number;
}

/** A panaszszótár, a jelzési szabályok és a delta-határok — a kiszolgáló tölti be egyszer. */
export interface PanaszKeszlet {
  dict: ComplaintDict;
  szabalyok: PanaszSzabalyok;
  delta?: DeltaKeszlet;
  /** Mikor kérdezzen rá a rendszer a terhességi korra. */
  datalas?: DatalasSzabalyok;
  /** A kórház saját labortartományai, már az esethez kötve (`esetKeszlet`). */
  helyi?: HelyiTartomanyok;
}

export interface CaseView {
  ctx: CaseState["ctx"];
  values: ValueView[];
  /** Példányosított mezők értékei: melyik mező, melyik példányra. */
  scoped: Array<{ id: string; scope: string; value: unknown }>;
  /** Amit a panaszok együtt vagy időben mondanak. Üres, ha nincs szótár. */
  jelzesek: PanaszJelzes[];
  /** Minden mérés, amiből legalább két időpont van. */
  idosorok: Idosor[];
  /** Hol gyanús a vezető érték mérési hibára, és miért. */
  gyanuk: MeresiGyanu[];
  /** Egymásnak ellentmondó vércsoport-eredmények. */
  ellentmondok: EllentmondoEredmeny[];
  /** Ami valakire vár: nyugta, eredmény vagy átnézés. */
  munkalista: Munkalista;
  suggestions: Array<{ id: string; value: unknown; note: string; sourceRef: string;
    /** Korábbi eset adata: mikori. Elfogadása a klinikus kijelentése. */
    korabbi?: string }>;
  /** A most látható mezők — a click-open minta eredménye. */
  visible: string[];
  /** Hány mezőt kellett megérinteni, és mennyi maradt rejtve. */
  effort: { touched: number; total: number; hiddenByDefault: number };
  /** A betegnek szóló generált szöveg — a normálisról is. */
  patient: Array<{ id: string; text: string; tone: string }>;
  /** A klinikusnak szóló javaslatok, kiváltó mezővel. */
  advice: Array<{ kind: string; text: string; urgency?: string; from: string; fromLabel: string }>;
  /** Beteg által megadott vagy korábbi esetből átvett, még meg nem erősített értékek. */
  confirm: NeedsConfirmation[];
  /** Kalkulátoronként: eredmény vagy a hiány oka. Sosem üres helyett nulla. */
  calc: Array<{
    id: string; label: string; status: "ok" | "insufficient";
    value?: number; display?: string; unit?: string | null; band?: string; severity?: string;
    missing?: string[]; reason?: string;
  }>;
  /**
   * A MÉRT ÉRTÉKEK MEGÍTÉLÉSE MEZŐNKÉNT — a skálához.
   *
   * A felület a mező alatt rajzolja a sávot és rajta a mért értéket. A
   * megítélés (kontextus, kritikus vagy referencia, hitelesítési szint) a
   * magban dől el; a felület csak a kész számokat kapja. A „nincs mihez
   * mérni” állapot is itt van — a hallgatás nem megnyugtatás.
   */
  meresek: Array<Pick<MeresErtekeles,
    "id" | "allapot" | "value" | "unit" | "sav" | "hatar" | "kontextus" | "verification" | "korhazi" | "fazis" | "miert">>;
}

/** Az esetek közötti lista ennyit kér egy esetből; a teljes nézet is ebből épül. */
export function esetMunka(reg: Registry, state: CaseState, lang: "hu" | "en", panasz: PanaszKeszlet | null) {
  const jelzesek = panasz ? [
    ...panaszJelzesek(reg, panasz.dict, panasz.szabalyok, state, lang),
    ...(panasz.datalas ? datalasKerdesek(reg, panasz.datalas, state, lang) : []),
  ] : [];
  const sorok = idosorok(reg, state, panasz?.delta ?? null, lang, panasz?.helyi ?? null);
  const ellentmondok = panasz?.delta ? ellentmondoEredmenyek(reg, state, panasz.delta, lang) : [];
  return {
    jelzesek, ellentmondok, idosorok: sorok, gyanuk: meresiGyanuk(reg, state, sorok),
    munkalista: munkalista(reg, state, { jelzesek, ellentmondok }, lang),
  };
}

/** A teljes eset nézete — ezt kapja a felület minden változás után. */
export function caseView(
  reg: Registry, state: CaseState, lang: "hu" | "en" = "hu", panasz: PanaszKeszlet | null = null,
): CaseView {
  const values: ValueView[] = [];
  const scoped: CaseView["scoped"] = [];
  for (const d of reg.all()) {
    if (d.aliasOf || d.belso) continue;
    if (d.scopedBy) {
      for (const scope of rosterOf(reg, state, d.scopedBy.roster)) {
        const r = resolve(reg, state, d.id, scope);
        if (r.state !== "missing") scoped.push({ id: d.id, scope, value: r.value });
      }
      continue;
    }
    const r = resolve(reg, state, d.id);
    if (r.state === "missing") continue;
    values.push({
      id: d.id, value: r.value, state: r.state,
      provenance: r.provenance, sourceRef: r.sourceRef, ageMs: r.ageMs,
      korabbi: atvett(r) ? r.t : undefined,
      formula: r.sourceRef ? CALC_BY_ID.get(r.sourceRef)?.formula : undefined,
    });
  }

  const calc = CALCULATORS.map((c) => {
    const r = runCalc(reg, state, c.id, lang);
    const label = c.label[lang] ?? c.label.hu ?? c.id;
    return r.status === "ok"
      ? { id: c.id, label, status: "ok" as const, value: r.value, display: r.display, unit: r.unit,
          band: r.band?.label, severity: r.band?.severity }
      : { id: c.id, label, status: "insufficient" as const,
          missing: r.missing, reason: r.reason };
  });

  return {
    ctx: state.ctx,
    scoped,
    ...esetMunka(reg, state, lang, panasz),
    visible: [...visibleFields(reg, state)].sort(),
    effort: interactionCount(reg, state),
    patient: patientSummary(reg, state, lang).map((p) => ({ id: p.id, text: p.text, tone: p.tone })),
    advice: recommendations(reg, state, lang).map((r) => ({
      kind: r.kind, text: r.text, urgency: r.urgency, from: r.from, fromLabel: r.fromLabel,
    })),
    confirm: needsConfirmation(reg, state, lang),
    values: values.sort((a, b) => a.id.localeCompare(b.id)),
    suggestions: [
      ...nyitottJavaslatok(reg, state).map((j) => ({
        id: j.id, value: j.value, note: "", sourceRef: j.sourceRef, korabbi: j.t })),
      ...suggestPrefills(reg, state).map((s) => ({
        id: s.id, value: s.value, note: s.note, sourceRef: s.sourceRef })),
    ],
    calc,
    meresek: meresek(reg, state, lang, panasz?.helyi ?? null).map((m) => ({
      id: m.id, allapot: m.allapot, value: m.value, unit: m.unit, sav: m.sav, hatar: m.hatar,
      kontextus: m.kontextus, verification: m.verification, korhazi: m.korhazi, fazis: m.fazis, miert: m.miert,
    })),
  };
}

export interface WriteRequest {
  id: string;
  value: unknown;
  provenance?: string;
  /** Példányosított mezőnél: melyik példányra. */
  scope?: string | null;
  /** Mikor MÉRTÉK, ha nem most. Csak sorozatként mért mennyiségnél és a ciklusfázisnál. */
  t?: string | null;
}

/**
 * A mérés ideje egy írásnál. A jövőbeli időpont azért hiba, mert a feloldás a
 * legfrissebb értéket veszi: egy elírt évszám minden későbbi mérést elfedne.
 */
export function meresIdeje(
  reg: Registry, id: string, t: string | null | undefined, now: string,
): string | undefined {
  if (t == null) return undefined;
  const d = reg.get(reg.resolvePrimary(id));
  if (!d || !(idosoros(d) || d.id === CIKLUSFAZIS)) throw new Error(`${id}: a mérés ideje csak sorozatként mért értéknél adható meg`);
  const ms = Date.parse(t);
  if (!Number.isFinite(ms)) throw new Error(`Értelmezhetetlen mérési időpont: ${t}`);
  if (ms > Date.parse(now)) throw new Error("A mérés ideje nem lehet a jövőben.");
  if (ms < Date.parse("1900-01-01")) throw new Error("A mérés ideje 1900 előtti: valószínűleg elírás.");
  return new Date(ms).toISOString();
}

/** A belső mezőt csak a rendszer írja: a nyugtában az átvevő nevét a kiszolgáló adja. */
export function kozvetlenulIrhato(reg: Registry, id: string): void {
  if (reg.get(reg.resolvePrimary(id))?.belso) throw new Error(`${id}: belső bejegyzés, közvetlenül nem írható.`);
}

export interface WriteResponse {
  ok: boolean;
  /** Elutasításnál a felületnek MEGMUTATHATÓ ok, nem stack trace. */
  error?: string;
  state?: CaseState;
  view?: CaseView;
  /** Amit ez az írás átszámoltatott — a felület ezeket villantja fel. */
  affected?: string[];
}

/**
 * Egy érték rögzítése és az azt követő újraszámítás.
 *
 * Az elutasítás (tartományon kívüli érték, levezetett mezőre írás, ismeretlen
 * kód) NEM kivétel a hívó felé: a felületnek megjeleníthető üzenet kell,
 * nem 500-as hiba.
 */
export function write(
  reg: Registry, state: CaseState, req: WriteRequest, lang: "hu" | "en" = "hu",
): WriteResponse {
  try {
    kozvetlenulIrhato(reg, req.id);
    const affected = new DerivationGraph(reg).impactOf(reg.resolvePrimary(req.id));
    const next = recompute(reg, setValue(reg, state, req.id, req.value, {
      provenance: (req.provenance ?? "clinician") as never,
      scope: req.scope ?? null,
      t: meresIdeje(reg, req.id, req.t, state.ctx.now),
    }));
    return { ok: true, state: next, view: caseView(reg, next, lang), affected };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** A generált űrlapleírás — a felület ebből épül, nem kézzel írt mezőkből. */
export function formSpec(
  reg: Registry, lang: "hu" | "en" = "hu", cimek: ModulCimKeszlet | null = null,
  funkciok: FunkcioKeszlet | null = null,
) {
  return buildFormSpec(reg, lang, cimek, funkciok);
}

/** Egy mező teljes dokumentációja, a generált keresztfeltöltési listákkal. */
export function docFor(reg: Registry, id: string, lang: "hu" | "en" = "hu") {
  const g = new DerivationGraph(reg);
  return {
    id,
    text: fieldDoc(reg, id, lang),
    sources: g.sourcesOf(id),
    consumers: g.consumersOf(id),
    impact: g.impactOf(id),
  };
}
