/**
 * MÉRÉSI HIBA GYANÚJA — a vezető érték ellenőrizendő.
 *
 * A legfrissebb mérés a vezető adat, akkor is, ha hibás. Ezért kell mellette
 * látszania, ha van ok a megismétlésére.
 *
 * A JELZÉS NEM VON VISSZA SEMMIT. A gyanús érték marad a vezető, a riasztás és
 * a pontszám rá épül: egy valódi 80%-os SpO₂-t hibának nézni rosszabb, mint
 * egy hibásat megismételni.
 *
 * Új klinikai határ itt nincs. Három ok, mindhárom meglévő adatból:
 *
 *   · szokatlan   a regiszter `plausible` sávján kívül: „visszakérdezés”;
 *   · ugras       a delta-check (ALÁÍRATLAN) határán kívüli változás;
 *   · azonosIdo   ugyanarra az időpontra más forrás más értéket ad, és a
 *                 később érkezett nem váltotta a korábbit.
 *
 * AMIT EZ NEM FOG MEG: a vitális értékek hirtelen ugrását. Arra nincs felvett
 * határ, és azt klinikus dönti el.
 */
import type { CaseState } from "../types.ts";
import type { Registry } from "../registry.ts";
import { resolve } from "../derive/resolve.ts";
import { idosoros, type Idosor } from "./idosor.ts";

export type GyanuOk =
  | { ok: "szokatlan"; sav: [number | null, number | null] }
  | { ok: "ugras"; valtozas: number }
  | { ok: "azonosIdo"; masik: number };

export interface MeresiGyanu { id: string; t: string; okok: GyanuOk[] }

export function meresiGyanuk(reg: Registry, state: CaseState, sorok: Idosor[]): MeresiGyanu[] {
  const out: MeresiGyanu[] = [];
  for (const d of reg.all()) {
    if (!idosoros(d)) continue;
    const r = resolve(reg, state, d.id);
    if (r.state === "missing" || typeof r.value !== "number" || !r.t) continue;
    const okok: GyanuOk[] = [];

    const p = d.domain?.plausible;
    if (p && ((p[0] != null && r.value < p[0]) || (p[1] != null && r.value > p[1]))) {
      okok.push({ ok: "szokatlan", sav: p });
    }
    const delta = sorok.find((s) => s.id === d.id)?.delta;
    if (delta?.allapot === "kivul" && delta.mostani === r.value) {
      okok.push({ ok: "ugras", valtozas: delta.valtozas! });
    }
    // A KÉSŐBB rögzített, de nem érvényesülő érték ellentmond. Fordítva a
    // vezető érték javította a korábbit, és az nem gyanús.
    const egyidejuk = (state.values[d.id] ?? [])
      .filter((v) => Date.parse(v.t) === Date.parse(r.t!) && v.unit === (d.unit ?? null));
    const utolso = egyidejuk.at(-1);
    if (utolso && typeof utolso.value === "number" && utolso.value !== r.value) {
      okok.push({ ok: "azonosIdo", masik: utolso.value });
    }
    if (okok.length) out.push({ id: d.id, t: r.t, okok });
  }
  return out;
}
