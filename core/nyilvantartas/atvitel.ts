/**
 * ÁTVITEL A BETEG KORÁBBI ESETEIBŐL.
 *
 * A vércsoport, az allergia és a kórelőzmény átkerül az új esetbe (tulajdonosi
 * döntés, 2026-12-27). Három szabály tartja biztonságosan:
 *
 *   1. AZ EREDETI DÁTUM ÉS A FORRÁS VELE MEGY. Az átvett érték nem látszhat
 *      mai adatnak; bármely új bejegyzés megelőzi.
 *   2. A „NEM VOLT” NEM ÖRÖKÖLHETŐ. Ami megtörtént, az megtörtént marad, de a
 *      „nincs” és a darabszám a korábbi eset óta (sőt épp az alatt) változhatott:
 *      nulla korábbi császármetszés egy császármetszéses eset után hamis. Az
 *      ilyen adat javaslat, elfogadásig nem számít.
 *   3. ELLENTMONDÓ VÉRCSOPORTNÁL MINDEN EREDMÉNY JÖN, hogy a jelzés
 *      megszólaljon; az utolsó kiválasztása elrejtené.
 */
import { readFileSync } from "node:fs";
import type { CaseState, Value, VariableDef } from "../types.ts";
import type { Registry, RegistryIssue } from "../registry.ts";
import { resolve } from "../derive/resolve.ts";

/** Itt várnak a rákérdezendő korábbi adatok (belső mező). */
export const ATVITEL_JAVASLAT = "atvitel.javaslat";
const FORRAS = "elozoEset:";

interface Indokolt { minta: string; miert: string }
export interface AtvitelKeszlet {
  id: string;
  alairas: null;
  atjon: string[];
  rakerdez: Indokolt[];
  nemJonAt: Indokolt[];
}

export const loadAtvitel = (path: string): AtvitelKeszlet => JSON.parse(readFileSync(path, "utf8"));

/** Korábbi esetből vett, ebben az esetben még meg nem erősített érték. */
export const atvett = (v: { sourceRef?: string | null }): boolean => Boolean(v.sourceRef?.startsWith(FORRAS));

export type Sors = "atjon" | "rakerdez" | "nemJonAt";

const illik = (minta: string, id: string) =>
  minta.endsWith(".*") ? id.startsWith(minta.slice(0, -1)) : id === minta;

/** A leghosszabb illő minta dönt. `null`: a mező nem tartozik az átvitelhez. */
export function sorsa(k: AtvitelKeszlet, id: string): Sors | null {
  let hossz = -1, sors: Sors | null = null;
  for (const [s, mintak] of [["atjon", k.atjon], ["rakerdez", k.rakerdez.map((x) => x.minta)],
    ["nemJonAt", k.nemJonAt.map((x) => x.minta)]] as Array<[Sors, string[]]>) {
    for (const m of mintak) if (illik(m, id) && m.length > hossz) { hossz = m.length; sors = s; }
  }
  return sors;
}

/** Tagadó érték: arról szól, hogy valami AKKOR nem állt fenn. */
function tagado(v: unknown): boolean {
  if (Array.isArray(v)) return v.every((x) => x === "none");
  return v === "neg" || v === false || v === 0 || v === "none" || v === "never";
}

export interface Tetel { variableId: string; value: Value }

/** A korábbi esetek állapotából az új eset induló bejegyzései. */
export function atvitel(
  reg: Registry, k: AtvitelKeszlet, korabbi: Array<{ eset: string; state: CaseState }>, now: string,
): Tetel[] {
  const out: Tetel[] = [];
  const honnan = new Map<Value, string>();
  for (const { eset, state } of korabbi) {
    for (const vs of Object.values(state.values)) {
      for (const v of vs) honnan.set(v, atvett(v) ? v.sourceRef! : FORRAS + eset);
    }
  }
  const mind = (id: string): Value[] => korabbi.flatMap(({ state }) => state.values[id] ?? []);
  const egyutt: CaseState = { ctx: { encounter: "", now }, errors: [],
    values: Object.fromEntries(reg.all().map((d) => [d.id, mind(d.id)])) };
  const uj = (v: Value): Value => ({ ...v, recordedAt: now, sourceRef: honnan.get(v)!,
    // A beteg saját közlése a beteg közlése marad: arra megerősítésig döntés nem épülhet.
    provenance: v.provenance === "patient" ? "patient" : "prefilled" });
  /** Az érvényes érték bejegyzése, a feloldás saját szabályával. */
  const ervenyes = (d: VariableDef, scope: string | null): Value | null => {
    const r = resolve(reg, egyutt, d.id, scope);
    return r.state === "missing" ? null
      : mind(d.id).findLast((v) => v.t === r.t && v.value === r.value && v.provenance === r.provenance
        && (v.scope ?? null) === scope) ?? null;
  };

  for (const d of reg.all()) {
    const sors = d.aliasOf || d.belso || d.status !== "active" ? null : sorsa(k, d.id);
    if (!sors || sors === "nemJonAt") continue;
    if (d.scopedBy) {
      // A részlet csak a névsorával együtt jöhet át.
      const n = reg.get(d.scopedBy.roster)!;
      const nevsor = ervenyes(n, null)?.value;
      for (const s of Array.isArray(nevsor) ? nevsor as string[] : []) {
        const v = ervenyes(d, s);
        if (v) out.push({ variableId: d.id, value: uj(v) });
      }
      continue;
    }
    if (d.cardinality === "event" || d.module === "lab") {
      const latott = new Set<string>();
      for (const v of mind(d.id)) {
        const kulcs = `${v.t} ${JSON.stringify(v.value)}`;
        if (v.value === "unk" || latott.has(kulcs)) continue;
        latott.add(kulcs);
        out.push({ variableId: d.id, value: uj(v) });
      }
      continue;
    }
    const v = ervenyes(d, null);
    if (!v || v.value === "unk" || v.value === null || v.value === "") continue;
    if (sors === "atjon" && !tagado(v.value)) out.push({ variableId: d.id, value: uj(v) });
    else out.push({ variableId: ATVITEL_JAVASLAT, value: { value: JSON.stringify({ id: d.id, value: v.value }),
      unit: null, t: v.t, recordedAt: now, provenance: "prefilled", sourceRef: honnan.get(v)!, scope: null } });
  }
  return out;
}

export interface KorabbiJavaslat { id: string; value: unknown; t: string; recordedAt: string; sourceRef: string }

/** A rákérdezendők közül azok, amelyekre ebben az esetben még nincs válasz. */
export function nyitottJavaslatok(reg: Registry, state: CaseState): KorabbiJavaslat[] {
  return (state.values[ATVITEL_JAVASLAT] ?? []).map((v) => ({
    ...JSON.parse(String(v.value)) as { id: string; value: unknown },
    t: v.t, recordedAt: v.recordedAt ?? v.t, sourceRef: v.sourceRef ?? "",
  })).filter((j) => reg.get(j.id) && resolve(reg, state, j.id).state === "missing");
}

export function validateAtvitel(k: AtvitelKeszlet, reg: Registry): RegistryIssue[] {
  const out: RegistryIssue[] = [];
  const hiba = (id: string, message: string) => out.push({ severity: "error", id, message });
  if (!reg.get(ATVITEL_JAVASLAT)?.belso) hiba(ATVITEL_JAVASLAT, "a javaslatok mezője hiányzik, vagy nem belső");
  if (k.alairas !== null) hiba(k.id, "aláírás kézzel nem írható be");
  const idk = reg.all().filter((d) => !d.aliasOf).map((d) => d.id);
  for (const m of [...k.atjon, ...[...k.rakerdez, ...k.nemJonAt].map((x) => x.minta)]) {
    if (!idk.some((id) => illik(m, id))) hiba(m, "az átviteli minta egyetlen változóra sem illik");
  }
  for (const x of [...k.rakerdez, ...k.nemJonAt]) if (!x.miert?.trim()) hiba(x.minta, "indoklás nélküli átviteli kivétel");
  for (const d of reg.all()) {
    if (d.scopedBy && sorsa(k, d.id) === "atjon" && sorsa(k, d.scopedBy.roster) !== "atjon") {
      hiba(d.id, `átjönne, de a névsora (${d.scopedBy.roster}) nem`);
    }
  }
  return out;
}
