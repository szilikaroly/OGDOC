/**
 * IDŐSOR — a mérés pályája, nem a pillanatképe.
 *
 * A rendszer eddig is megőrzött minden értéket (a napló csak bővül), de csak a
 * legfrissebbet mutatta. Egy 150/95 önmagában mást jelent, mint a harmadik
 * egymást követő emelkedő érték.
 *
 * HÁROM SZABÁLY:
 *
 *   · A TARTOMÁNY A MÉRÉS IDEJÉHEZ TARTOZIK. A 12. heti hemoglobint nem a
 *     36. heti sávra olvassuk. Ha az akkori helyzet nem állapítható meg, a
 *     pont mögött nincs sáv, és nem a mostani kerül oda.
 *   · AZONOS IDŐPONT = JAVÍTÁS. Ugyanarra az időpontra írt újabb érték a
 *     régit váltja, nem második mérés.
 *   · A PÁLYA LEÍRÁS, NEM ÍTÉLET. A „három egymást követő emelkedő érték”
 *     megszámolható tény; hogy ez baj-e, azt nem ez a réteg mondja meg.
 */
import type { CaseState, Lang, Provenance, Value, VariableDef } from "../types.ts";
import { PROVENANCE_RANK } from "../types.ts";
import type { Registry } from "../registry.ts";
import { recompute } from "../derive/engine.ts";
import { resolve } from "../derive/resolve.ts";
import { referenciaKontextus, type ReferenciaKontextus } from "../ui/meres.ts";
import { deltaCheck, type DeltaEredmeny, type DeltaKeszlet } from "./delta.ts";

export interface IdosorPont {
  t: string;
  value: number;
  provenance: Provenance;
  /** Az AKKORI helyzethez tartozó referenciasáv. `null`: nincs vagy nem tudható. */
  sav: { low: number | null; high: number | null; kontextus: string } | null;
}

export interface Idosor {
  id: string;
  label: string;
  unit: string | null;
  /** Idő szerint növekvő. */
  pontok: IdosorPont[];
  /** Hány egymást követő érték emelkedik vagy csökken a legutolsóig, azt is beleszámolva. */
  palya: { irany: "emelkedo" | "csokkeno"; db: number } | null;
  /** A referenciasáv hitelesítési szintje, ha van sáv. */
  verification: "primary" | "secondary" | "assumed" | null;
  /** Hány értéket hagytunk ki, mert más mértékegységben áll. */
  kihagyva: number;
  delta: DeltaEredmeny | null;
}

/** Ennyi egymást követő, egy irányba mozgó értéktől nevezzük pályának. */
const PALYA_MIN = 3;

/** Sorozatként mért, nem levezetett, nem példányosított mennyiség. */
export function idosoros(d: VariableDef): boolean {
  return !d.aliasOf && d.datatype === "quantity" && d.cardinality === "series"
    && !d.scopedBy && !d.derivation;
}

/** Egy időpontra egy érték: az erősebb eredetű, azonos eredetnél a később rögzített. */
export function egyIdopontraEgy(ertekek: Value[]): Value[] {
  const legjobb = new Map<number, Value>();
  for (const v of ertekek) {
    const t = Date.parse(v.t);
    if (!Number.isFinite(t)) continue;
    const regi = legjobb.get(t);
    if (!regi || PROVENANCE_RANK[v.provenance] >= PROVENANCE_RANK[regi.provenance]) legjobb.set(t, v);
  }
  return [...legjobb].sort((a, b) => a[0] - b[0]).map(([, v]) => v);
}

const terhessegAkkor = (state: CaseState, t: string) =>
  (state.values["ctx.pregnant"] ?? []).filter((v) => Date.parse(v.t) <= Date.parse(t));

/** Az eset, ahogy egy korábbi időpontban állt: a levezetett mezők akkorra számolva. */
export function akkoriAllapot(reg: Registry, state: CaseState, t: string): CaseState {
  const ismert = terhessegAkkor(state, t);
  return recompute(reg, {
    ...state, ctx: { ...state.ctx, now: t },
    values: ismert.length ? { ...state.values, "ctx.pregnant": ismert } : state.values,
  });
}

/**
 * Melyik referenciakontextus volt érvényes egy KORÁBBI időpontban.
 *
 * A „most nem terhes” nem mond semmit a múltról: a szülés előtti leletet a nem
 * terhes sávra olvasni épp a gyermekágyas betegnél lenne rossz. Ezért az akkor
 * már ismert választ vesszük, és a nemleges csak a rögzítése idejétől érvényes.
 */
function akkoriKontextus(
  reg: Registry, state: CaseState, t: string,
): ReferenciaKontextus | null {
  const akkor = akkoriAllapot(reg, state, t);
  const k = referenciaKontextus(reg, akkor);
  if (k === "nonpregnant") return terhessegAkkor(state, t).length ? k : null;
  if (k?.startsWith("pregnancy.")) {
    const ga = resolve(reg, akkor, "ctx.ga");
    return typeof ga.value === "number" && ga.value >= 0 ? k : null;
  }
  return k;
}

function palyaja(pontok: IdosorPont[]): Idosor["palya"] {
  if (pontok.length < PALYA_MIN) return null;
  const irany = Math.sign(pontok.at(-1)!.value - pontok.at(-2)!.value);
  if (irany === 0) return null;
  let db = 1;
  for (let i = pontok.length - 1; i > 0; i--) {
    if (Math.sign(pontok[i].value - pontok[i - 1].value) !== irany) break;
    db++;
  }
  return db >= PALYA_MIN ? { irany: irany > 0 ? "emelkedo" : "csokkeno", db } : null;
}

/** Minden mérés, amiből legalább két időpont van; a delta-jelzéses előre kerül. */
export function idosorok(
  reg: Registry, state: CaseState, delta: DeltaKeszlet | null, lang: Lang = "hu",
): Idosor[] {
  const kontextusok = new Map<string, ReferenciaKontextus | null>();
  const kontextus = (t: string) => {
    if (!kontextusok.has(t)) kontextusok.set(t, akkoriKontextus(reg, state, t));
    return kontextusok.get(t)!;
  };
  const out: Idosor[] = [];
  for (const d of reg.all()) {
    if (!idosoros(d)) continue;
    const szamok = (state.values[d.id] ?? []).filter((v) => typeof v.value === "number");
    const azonosEgyseg = szamok.filter((v) => (v.unit ?? null) === (d.unit ?? null));
    const ertekek = egyIdopontraEgy(azonosEgyseg);
    if (ertekek.length < 2) continue;
    const pontok = ertekek.map((v): IdosorPont => {
      const k = d.reference ? kontextus(v.t) : null;
      const r = k ? d.reference!.ranges.find((x) => x.context === k) : undefined;
      return {
        t: v.t, value: v.value as number, provenance: v.provenance,
        sav: r ? { low: r.low ?? null, high: r.high ?? null, kontextus: r.context } : null,
      };
    });
    out.push({
      id: d.id, label: d.label[lang] ?? d.label.hu ?? d.id, unit: d.unit ?? null,
      pontok, palya: palyaja(pontok),
      verification: pontok.some((p) => p.sav) ? d.reference!.verification : null,
      kihagyva: szamok.length - azonosEgyseg.length,
      delta: delta ? deltaCheck(reg, state, delta, d.id, pontok) : null,
    });
  }
  const elore = (s: Idosor) => (s.delta?.allapot === "kivul" ? 0 : s.palya ? 1 : 2);
  return out.sort((a, b) => elore(a) - elore(b));
}
