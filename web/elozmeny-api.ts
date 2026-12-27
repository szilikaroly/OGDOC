/**
 * AZ EESZT-ELŐZMÉNYEK ABLAKA — állapot, lekérdezés, átvétel.
 *
 * AZ EREDMÉNYT NEM TÁROLJUK. A beteg rendelkezhet arról, ki mit láthat; ha egy
 * lekérdezés eredménye nálunk maradna, a későbbi tiltás hatástalan volna. Ezért
 * az átvétel is ÚJRA lekérdez, és az értéket a kiszolgáló veszi az EESZT-ből,
 * nem a böngésző kérése mondja meg.
 *
 * MINDEN LEKÉRDEZÉS KÜLÖN AUDITSOR, az eset olvasásán felül. A sürgősségi
 * lekérdezés a zárolt iratokat is hozza, ezért indok nélkül nem indul.
 */
import type { CaseState, Lang } from "../core/types.ts";
import type { Who } from "../core/store/biztonsagos.ts";
import { recompute, setValue } from "../core/derive/engine.ts";
import type { Csatlakozhatosag, KapuAllas } from "../core/eeszt/csatlakozas.ts";
import {
  ablakAllapot, osszegez,
  type AblakAllapot, type Alap, type ElozmenyForras, type ElozmenySzabalyok, type MintaForras, type Osszegzes,
} from "../core/eeszt/elozmeny.ts";
import type { EsetKornyezet, Valasz } from "./esetek-api.ts";
import { esetOlvas } from "./esetek-api.ts";
import { olvas, STATUS_BY_KIND } from "./tarolo-api.ts";

export interface ElozmenyKornyezet {
  szabalyok: ElozmenySzabalyok;
  kapuk: KapuAllas[];
  csatlakozhato: Csatlakozhatosag;
  szintetikusUzem: boolean;
  minta: MintaForras | null;
  /** A valódi EESZT-kapcsolat. Ma nincs; a csatlakozáskor ide kerül. */
  eles: ElozmenyForras | null;
}

const nem = (status: number, error: string, kind?: string): Valasz =>
  ({ status, body: { ok: false, error, ...(kind ? { kind } : {}) } });

const allapotOf = (e: ElozmenyKornyezet): AblakAllapot =>
  ablakAllapot(e.csatlakozhato, { eles: Boolean(e.eles), minta: Boolean(e.minta) }, e.szintetikusUzem);

/** Mi hiányzik a valódi lekérdezéshez, és mi próbálható ki addig. Nem betegadat. */
export function elozmenyAllapot(e: ElozmenyKornyezet, lang: Lang): Valasz {
  const allapot = allapotOf(e);
  return { status: 200, body: {
    ok: true, allapot,
    feltetelek: [
      // A szintetikus kapu fordítva olvasandó: amíg áll, éles lekérdezés nincs.
      ...e.kapuk.map((k) => k.id === "eeszt.kapu.szintetikus"
        ? { id: "elesUzem", kesz: !e.szintetikusUzem && !k.all }
        : { id: k.id, nev: k.megnevezes, kesz: k.all }),
      { id: "kapcsolat", kesz: Boolean(e.eles) },
    ],
    mintak: allapot === "proba" ? e.minta!.mintak.map((m) => ({
      id: m.id, taj: m.taj, nev: m.nev, szuletes: m.szuletes,
      cim: m.cim[lang] ?? m.cim.hu, leiras: m.leiras[lang] ?? m.leiras.hu })) : [],
  } };
}

interface Kert { osszegzes: Osszegzes; state: CaseState; sajat: boolean; allapot: AblakAllapot }

async function keres(
  k: EsetKornyezet, e: ElozmenyKornyezet, who: Who, b: Record<string, unknown>, lang: Lang, now: string,
): Promise<{ hiba: Valasz } | Kert> {
  const allapot = allapotOf(e);
  const forras = allapot === "eles" ? e.eles : allapot === "proba" ? e.minta : null;
  if (!forras) return { hiba: nem(409, "Az EESZT-kapcsolat még nem él, előzmény nem kérdezhető le.", "inaktiv") };

  const eset = String(b.eset ?? "");
  const beteg = k.nyil.eset(eset)?.beteg ?? null;
  const naplo = (action: "read" | "denied", basis: string, denyReason?: string) => k.sink.audit({
    kind: "audit", at: now, actor: who.actor, action, caseId: eset || "(nincs)", basis,
    ...(denyReason ? { denyReason } : {}), traceId: who.traceId });

  // Az esethez való jog dönt először, a tároló szabálya szerint.
  const r = await olvas(k.store, eset, who, beteg);
  if (!r.ok) return { hiba: nem(STATUS_BY_KIND[r.kind], r.why, r.kind) };
  if (!who.roles.includes("clinician")) {
    const why = "EESZT-előzményt csak kezelőorvosi (klinikusi) megbízással lehet lekérdezni.";
    naplo("denied", "elutasított EESZT-lekérdezés", why);
    return { hiba: nem(403, why, "denied") };
  }

  const alap: Alap = b.alap === "surgos" ? "surgos" : "kezeles";
  const indok = typeof b.indok === "string" ? b.indok.trim().replace(/\s+/g, " ").slice(0, 300) : "";
  if (alap === "surgos" && indok.length < 10) {
    return { hiba: nem(400, "A sürgősségi lekérdezéshez írja le röviden, miért van rá szükség (legalább 10 karakter).") };
  }

  const state = recompute(k.reg, { ...r.state, ctx: { ...r.state.ctx, now } });
  const adat = (id: string) => { const v = state.values[id]?.at(-1)?.value; return typeof v === "string" ? v : null; };
  const sajatTaj = adat("patient.taj");
  const minta = allapot === "proba" ? e.minta!.mintak.find((m) => m.id === b.minta) : undefined;
  const taj = minta?.taj ?? sajatTaj;
  if (!taj) return { hiba: nem(409, "A betegnek nincs rögzített TAJ-száma, enélkül az EESZT-ben nem azonosítható.", "nincsTaj") };

  // AUDIT ELŐBB: naplózhatatlan lekérdezés nem indul el.
  naplo("read", `${allapot === "proba" ? "EESZT-próba kitalált adaton" : "EESZT-lekérdezés"}: ` +
    (alap === "surgos" ? `SÜRGŐSSÉGI, zárolt iratokkal együtt (${indok})` : "kezelés, a beteg rendelkezése szerint"));

  const l = await forras.lekerdez({ taj, alap, indok, cselekvo: who.actor, most: now });
  if (!l) return { hiba: nem(404, "Ehhez a TAJ-számhoz az EESZT nem adott vissza beteget.", "nincsBeteg") };
  const sajat = taj === sajatTaj;
  const szuletes = adat("patient.birthDate");
  if (sajat && szuletes && szuletes.slice(0, 10) !== l.szemely.szuletes) {
    return { hiba: nem(409, "A TAJ-számhoz az EESZT-ben más születési dátum tartozik. " +
      "Lehet, hogy ez egy másik beteg: ellenőrizze az azonosítókat, mielőtt bármit felhasznál.", "masBeteg") };
  }
  return { osszegzes: osszegez(k.reg, state, e.szabalyok, l, lang), state, sajat, allapot };
}

export async function elozmenyLekerdezes(
  k: EsetKornyezet, e: ElozmenyKornyezet, who: Who, b: Record<string, unknown>, lang: Lang, now: string,
): Promise<Valasz> {
  const r = await keres(k, e, who, b, lang, now);
  if ("hiba" in r) return r.hiba;
  return { status: 200, body: { ok: true, allapot: r.allapot, sajat: r.sajat, ...r.osszegzes } };
}

/** Egy sor átvétele: innentől az orvos saját bejegyzése, az irat azonosítójával. */
export async function elozmenyAtvetel(
  k: EsetKornyezet, e: ElozmenyKornyezet, who: Who, b: Record<string, unknown>, lang: Lang, now: string,
): Promise<Valasz> {
  const r = await keres(k, e, who, b, lang, now);
  if ("hiba" in r) return r.hiba;
  if (!r.sajat) return nem(409, "Ez a minta nem ehhez a beteghez tartozik, ezért az esetbe nem vehető át.", "idegen");
  const sor = r.osszegzes.sorok.find((s) => s.kulcs === b.kulcs);
  if (!sor?.irasok) return nem(409, "Ez a tétel már nem vehető át: közben rögzítették, vagy megváltozott. Kérdezze le újra.", "elavult");

  let s = r.state;
  const eset = String(b.eset);
  const tetelek = [];
  try {
    for (const i of sor.irasok) {
      s = setValue(k.reg, s, i.id, i.value, { provenance: "clinician", confidence: "reported",
        scope: i.scope ?? null, sourceRef: `eeszt:${sor.forrasok[0]}` });
      const id = k.reg.resolvePrimary(i.id);
      tetelek.push({ op: "write" as const, at: now, variableId: id, value: s.values[id].at(-1)! });
    }
  } catch (err) {
    return nem(400, err instanceof Error ? err.message : String(err));
  }
  // Egy írásban: allergia reakció nélkül, vagy fordítva, ne maradhasson félbe.
  const w = await k.store.write(eset, who, tetelek);
  if (!w.ok) return nem(STATUS_BY_KIND[w.kind], w.why, w.kind);
  const nezet = await esetOlvas(k, eset, who, lang, now);
  if (!nezet.ok) return nem(nezet.status, nezet.error, nezet.kind);
  return { status: 200, body: { ok: true, ...nezet.body, affected: tetelek.map((t) => t.variableId) } };
}
