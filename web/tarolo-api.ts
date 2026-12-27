/**
 * A WEBES RÉTEG ÉS A TÁROLÓ ÖSSZEKÖTÉSE.
 *
 * Eddig a csontváz EGY esetet tartott a memóriában, jogosultság és napló
 * nélkül. Ez a modul cseréli ki alatta a talajt:
 *
 *   · PERZISZTENCIA — az eset a `SecureCaseStore`-ban él, titkosítva, és
 *     túléli az újraindítást;
 *   · JOGOSULTSÁG — minden olvasás és írás a három rétegen (szerepkör →
 *     ellátási kapcsolat → időablak) megy át;
 *   · AUDITNAPLÓ — a napló ELŐBB íródik, mint ahogy az adat kimegy, és ha a
 *     naplózás elbukik, a művelet is;
 *   · TÖBBFELHASZNÁLÓS ELKÜLÖNÍTÉS — esetenként külön lánc, külön kulcs.
 *
 * A HITELESÍTÉS a `core/auth/` alatt van, és a `web/auth-api.ts` köti be.
 *
 * A KUDARC MEGNEVEZETT MARAD. A tároló háromféle bukást különböztet meg, és a
 * teendő mind a háromnál más — ezért nem szabad őket egyetlen 500-asba
 * mosni. A HTTP-státusz ezt viszi tovább:
 *
 *   denied      → 403  jogosultsági kérdés, emberi döntés kell hozzá
 *   corrupt     → 409  a lánc sérült, mentésből kell visszaállítani
 *   unreadable  → 410  a kulcs megsemmisült — a törlés így néz ki
 */
import type { Registry } from "../core/registry.ts";
import type { CaseState, Lang } from "../core/types.ts";
import type { Bejegyzes, ReadResult, SecureCaseStore, Who } from "../core/store/biztonsagos.ts";
import { recompute, setValue, suggestPrefills } from "../core/derive/engine.ts";
import { DerivationGraph } from "../core/derive/graph.ts";
import { caseView, kozvetlenulIrhato, meresIdeje } from "./api.ts";
import type { CaseView, PanaszKeszlet } from "./api.ts";
import { NYUGTA } from "../core/munkalista/munkalista.ts";
import { BETEG_MEZOK } from "../core/nyilvantartas/nyilvantartas.ts";
import type { DocumentRegistry } from "../core/docs/registry.ts";
import {
  ertekelTorles, tanusitvany, visszavonasHatasa,
} from "../core/store/torles.ts";
import type {
  TorlesErtekeles, TorlesiRendelkezes, TorlesiTanusitvany, VisszavonasEredmeny,
} from "../core/store/torles.ts";

/** A tároló bukásfajtáiból HTTP-státusz — a teendő mindháromnál más. */
export const STATUS_BY_KIND: Record<"denied" | "corrupt" | "unreadable", number> = {
  denied: 403, corrupt: 409, unreadable: 410,
};

export interface StoreOk<T> { ok: true; status: 200; body: T }
export interface StoreErr {
  ok: false; status: number; kind: "denied" | "corrupt" | "unreadable";
  error: string;
}
export type StoreReply<T> = StoreOk<T> | StoreErr;

function hiba(kind: "denied" | "corrupt" | "unreadable", why: string): StoreErr {
  return { ok: false, status: STATUS_BY_KIND[kind], kind, error: why };
}

export interface CaseEnvelope extends CaseView {
  caseId: string;
  /** Hány naplóbejegyzésből áll az eset — a felület ezt mutatja. */
  entries: number;
  /** Mi alapján kapott jogot — a RÉTEG állítja elő, nem a hívó. */
  basis: string;
  /** Törésüveg-hozzáférés volt-e. A felületen ez nem apróbetűs. */
  breakGlass: boolean;
  /** Ahol visszavont bejegyzés van: az előzmény akkor is elérhető, ha érték már nincs. */
  visszavont: string[];
}

/**
 * AZ ESET A BETEG AZONOSÍTÓ ADATAIVAL.
 *
 * A név, a születési dátum és a TAJ a betegé, ezért a saját láncában áll, és
 * olvasáskor kerül az esethez. Így egy javított születési dátum a beteg minden
 * esetében egyszerre helyes. Két olvasás, két auditsor.
 */
export async function olvas(
  store: SecureCaseStore, caseId: string, who: Who, beteg: string | null,
): Promise<ReadResult> {
  const r = await store.read(caseId, who);
  if (!r.ok || !beteg) return r;
  const b = await store.read(beteg, who);
  if (!b.ok) return b;
  const values = { ...r.state.values };
  for (const id of BETEG_MEZOK) {
    const v = [...(values[id] ?? []), ...(b.state.values[id] ?? [])];
    if (v.length) values[id] = v;
  }
  return { ...r, visszavont: [...r.visszavont, ...b.visszavont], state: { ...r.state, values } };
}

/**
 * EGY ESET BETÖLTÉSE ÉS MEGJELENÍTÉSE.
 *
 * A `recompute` a visszajátszott állapoton fut: a levezetett mezők nem a
 * naplóból jönnek, hanem a bemeneteikből — így egy képletjavítás után a régi
 * esetek is a helyes levezetést mutatják.
 */
export async function readCase(
  reg: Registry, store: SecureCaseStore, caseId: string, who: Who,
  lang: Lang = "hu", now = new Date().toISOString(), panasz: PanaszKeszlet | null = null,
  beteg: string | null = null,
): Promise<StoreReply<CaseEnvelope>> {
  const r = await olvas(store, caseId, who, beteg);
  if (!r.ok) return hiba(r.kind, r.why);

  const state = recompute(reg, { ...r.state, ctx: { ...r.state.ctx, now } });
  return {
    ok: true, status: 200,
    body: {
      ...caseView(reg, state, lang, panasz),
      caseId, entries: r.entries, basis: r.basis, breakGlass: r.breakGlass, visszavont: r.visszavont,
    },
  };
}

export interface WriteOutcome extends CaseEnvelope {
  /** Amit ez az írás átszámoltatott. */
  affected: string[];
  seq: number;
}

/**
 * EGY ÉRTÉK RÖGZÍTÉSE — a tárolón keresztül.
 *
 * KÉT KÜLÖNBÖZŐ ELUTASÍTÁS, és nem szabad összemosni őket:
 *
 *   · a JOGOSULTSÁGI elutasítás (`denied`) a tárolóé — audit sor keletkezik
 *     róla, és a hívó 403-at kap;
 *   · az ÉRVÉNYESSÉGI elutasítás (tartományon kívüli érték, levezetett mezőre
 *     írás, ismeretlen kód) a regiszteré — ez nem jogosultsági ügy, nem is
 *     hiba a kiszolgálón, hanem a felületnek megmutatandó üzenet.
 *
 * Az érvényességi ellenőrzés ELŐBB fut, mint a tárolóba írás: érvénytelen
 * érték nem kerülhet a naplóba, mert a napló utólag nem javítható.
 */
export async function writeValue(
  reg: Registry, store: SecureCaseStore, caseId: string, who: Who,
  req: { id: string; value: unknown; provenance?: string; scope?: string | null; t?: string | null },
  lang: Lang = "hu", now = new Date().toISOString(), panasz: PanaszKeszlet | null = null,
  beteg: string | null = null,
): Promise<StoreReply<WriteOutcome> | { ok: false; status: 200; error: string }> {
  // 1. Beolvasás — ez egyben a jogosultság ellenőrzése is.
  const before = await olvas(store, caseId, who, beteg);
  if (!before.ok) return hiba(before.kind, before.why);

  // 2. ÉRVÉNYESSÉG. A regiszter szabályai a naplózás ELŐTT futnak le.
  //    A „most” a KÉRÉS ideje. A visszajátszott állapoté az előző bejegyzésé
  //    (első írásnál üres), és az értékre az kerülne mérési időként.
  const most: CaseState = { ...before.state, ctx: { ...before.state.ctx, now } };
  let proba: CaseState;
  try {
    kozvetlenulIrhato(reg, req.id);
    // Előtöltésként csak az fogadható el, amit a rendszer MOST javasol: különben
    // a „honnan tudjuk” egy sosem létezett javaslatra mutatna.
    const javaslat = req.provenance !== "prefilled" ? null
      : suggestPrefills(reg, recompute(reg, most))
        .find((s) => s.id === reg.resolvePrimary(req.id) && JSON.stringify(s.value) === JSON.stringify(req.value));
    if (javaslat === undefined) throw new Error("Ez a javaslat már nem érvényes. Frissítse az esetet.");
    proba = setValue(reg, most, req.id, req.value as never, {
      provenance: (req.provenance ?? "clinician") as never,
      scope: req.scope ?? null,
      ...(javaslat ? { sourceRef: javaslat.sourceRef } : {}),
      t: meresIdeje(reg, req.id, req.t, now),
    });
  } catch (e) {
    return { ok: false, status: 200, error: e instanceof Error ? e.message : String(e) };
  }
  const ertek = proba.values[reg.resolvePrimary(req.id)]?.slice(-1)[0];
  if (!ertek) {
    return { ok: false, status: 200, error: `A(z) ${req.id} írása nem keletkeztetett értéket.` };
  }

  // 3. ÍRÁS a tárolóba — innen a lánc, a titkosítás és az audit a tárolóé.
  const id = reg.resolvePrimary(req.id);
  const w = await store.write(lancOf(reg, id, caseId, beteg), who, [{
    op: "write", at: now, variableId: id, value: ertek,
  }]);
  if (!w.ok) return hiba(w.kind, w.why);

  const utan = await readCase(reg, store, caseId, who, lang, now, panasz, beteg);
  if (!utan.ok) return utan;

  return {
    ok: true, status: 200,
    body: {
      ...utan.body,
      affected: new DerivationGraph(reg).impactOf(id),
      seq: w.seq,
    },
  };
}

const lancOf = (reg: Registry, id: string, caseId: string, beteg: string | null) =>
  (beteg && BETEG_MEZOK.includes(reg.resolvePrimary(id)) ? beteg : caseId);

/** Egy mező minden bejegyzése, a legújabb elöl. A visszavont is látszik. */
export async function bejegyzesek(
  reg: Registry, store: SecureCaseStore, caseId: string, who: Who, id: string, beteg: string | null = null,
): Promise<StoreReply<{ bejegyzesek: Bejegyzes[] }> | { ok: false; status: 200; error: string }> {
  const d = reg.get(reg.resolvePrimary(id));
  if (!d || d.belso) return { ok: false, status: 200, error: `Ismeretlen mező: ${id}` };
  const r = await store.history(lancOf(reg, id, caseId, beteg), who, d.id);
  return r.ok ? { ok: true, status: 200, body: { bejegyzesek: r.bejegyzesek.reverse() } } : hiba(r.kind, r.why);
}

/**
 * TÉVES BEJEGYZÉS VISSZAVONÁSA — rossz mezőbe vagy rossz beteghez írt érték.
 *
 * Nem törlés: a napló megőrzi az értéket, a visszavonót és az indokot, de a
 * számításokban és a megjelenítésben az érték többé nem vesz részt. Amit
 * javítani lehet (elírt szám), arra az új érték való, nem ez.
 */
export async function visszavon(
  reg: Registry, store: SecureCaseStore, caseId: string, who: Who,
  req: { id: string; bejegyzes: string; indok: string },
  lang: Lang = "hu", now = new Date().toISOString(), panasz: PanaszKeszlet | null = null,
  beteg: string | null = null,
): Promise<StoreReply<WriteOutcome> | { ok: false; status: 200; error: string }> {
  const nem = (error: string) => ({ ok: false as const, status: 200 as const, error });
  const indok = req.indok.trim();
  if (!indok) return nem("Írja le, miért téves a bejegyzés.");
  if (indok.length > 500) return nem("Az indoklás legfeljebb 500 karakter.");
  const e = await bejegyzesek(reg, store, caseId, who, req.id, beteg);
  if (!e.ok) return e;
  const elo = e.body.bejegyzesek.filter((b) => !b.visszavonva);
  const cel = elo.find((b) => b.entryId === req.bejegyzes);
  if (!cel) return nem("Ezt a bejegyzést már visszavonták, vagy nem ehhez a mezőhöz tartozik.");
  const id = reg.resolvePrimary(req.id);
  if (id === "patient.name" && elo.length === 1) {
    return nem("A beteg nem maradhat név nélkül. Írja be a helyes nevet.");
  }
  const w = await store.write(lancOf(reg, id, caseId, beteg), who, [{
    op: "withdraw", at: now, variableId: id, target: cel.entryId, reason: indok,
  }]);
  if (!w.ok) return hiba(w.kind, w.why);
  const utan = await readCase(reg, store, caseId, who, lang, now, panasz, beteg);
  if (!utan.ok) return utan;
  return { ok: true, status: 200, body: { ...utan.body, affected: new DerivationGraph(reg).impactOf(id), seq: w.seq } };
}

/**
 * ÁTVÉTEL — valaki látta a jelzést.
 *
 * Csak olyan tétel nyugtázható, ami ÉPP nyugtára vár: egy előre vagy találomra
 * beküldött kulcs különben elnémítana egy jelzést, mielőtt megszólalna. Az
 * átvevő nevét a kiszolgáló adja a bejelentkezésből, nem a kérés.
 */
export async function nyugtaz(
  reg: Registry, store: SecureCaseStore, caseId: string, who: Who,
  kulcs: string, nev: string,
  lang: Lang = "hu", now = new Date().toISOString(), panasz: PanaszKeszlet | null = null,
  beteg: string | null = null,
): Promise<StoreReply<CaseEnvelope> | { ok: false; status: 200; error: string }> {
  const elotte = await readCase(reg, store, caseId, who, lang, now, panasz, beteg);
  if (!elotte.ok) return elotte;
  if (!elotte.body.munkalista.nyugtazatlan.some((x) => x.kulcs === kulcs)) {
    return { ok: false, status: 200, error: "Ez a tétel már nem vár nyugtára. Frissítse az esetet." };
  }
  const w = await store.write(caseId, who, [{
    op: "write", at: now, variableId: NYUGTA,
    value: { value: kulcs, unit: null, t: now, recordedAt: now, provenance: "clinician", sourceRef: nev, scope: null },
  }]);
  if (!w.ok) return hiba(w.kind, w.why);
  return readCase(reg, store, caseId, who, lang, now, panasz, beteg);
}

/**
 * AZ EGÉSZ ARCHÍVUM ÉPSÉGE — kulcs és olvasási jog nélkül.
 *
 * Az üzemeltetőnek és a mentésellenőrzőnek nincs joga a lelethez, de KELL
 * tudnia, hogy az archívum ép. Ez a végpont ezért nem kér olvasási jogot, és
 * nem is ad vissza semmit a tartalomból.
 */
export async function archiveHealth(
  store: SecureCaseStore, lancok: string[],
): Promise<{ ok: boolean; lancok: number; entries: number; why: string }> {
  let entries = 0, horgonytalan = 0;
  const hibak: string[] = [];
  for (const id of lancok) {
    // Az olvashatatlan fájl kivételt dob; ez is épségi megállapítás.
    const r = await store.verifyArchive(id)
      .catch((e) => ({ ok: false, entries: 0, horgonyzott: true, why: e instanceof Error ? e.message : String(e) }));
    entries += r.entries;
    if (!r.horgonyzott) horgonytalan++;
    if (!r.ok) hibak.push(r.why);
  }
  return { ok: !hibak.length, lancok: lancok.length, entries, why: hibak.length
    ? hibak.join(" · ")
    : `${lancok.length} lánc, ${entries} bejegyzés: hézagmentes és változatlan, A REJTJELEZETT ALAKON ellenőrizve.` +
      (horgonytalan ? ` ${horgonytalan} láncnak nincs horgonya: ott a végéről hiányzó bejegyzés nem látszana.` : "") };
}


/* ── A DPO TÖRLÉSI FELÜLETE ─────────────────────────────────────────────── */

export interface TorlesKerelem {
  rendelkezes: TorlesiRendelkezes;
  /** Meg tudja-e semmisíteni a kulcstár a kulcsot. */
  kulcsMegsemmisitheto: boolean;
}

/**
 * MI TÖRTÉNNE — végrehajtás NÉLKÜL.
 *
 * A visszafordíthatatlan műveletet előbb meg kell tudni nézni. Ez a végpont
 * ugyanazokat a kapukat futtatja le, mint a végrehajtás, de semmit nem
 * változtat: a DPO látja az akadályokat, mindegyik mellett azzal, MI hárítaná
 * el, és látja, mi maradna meg utána.
 */
export function torlesElonezet(
  docs: DocumentRegistry, kerelem: TorlesKerelem, now = new Date().toISOString(),
): TorlesErtekeles {
  return ertekelTorles(kerelem.rendelkezes, {
    docs, kulcsMegsemmisitheto: kerelem.kulcsMegsemmisitheto, now,
  });
}

export interface TorlesEredmeny {
  tanusitvany: TorlesiTanusitvany;
  ertekeles: TorlesErtekeles;
}

/**
 * A TÖRLÉS VÉGREHAJTÁSA.
 *
 * KÉT FÜGGETLEN KAPU, és mindkettőnek nyitva kell lennie:
 *
 *   · a TÖRLÉSI kapuk (megőrzési kötelezettség, második aláíró, kulcstár) —
 *     ezekről a `core/store/torles.ts` dönt;
 *   · a JOGOSULTSÁGI kapu (ki rendelheti el egyáltalán) — erről a tároló.
 *
 * A sorrend nem cserélhető fel: az elutasított törlésről nem keletkezik
 * `delete` auditsor, mert nem is történt törlési kísérlet a tárolón — a
 * rendelkezés még a tároló előtt elakadt.
 */
export async function torlesVegrehajtas(
  store: SecureCaseStore, docs: DocumentRegistry, who: Who,
  kerelem: TorlesKerelem, now = new Date().toISOString(),
): Promise<StoreReply<TorlesEredmeny> | { ok: false; status: 409; ertekeles: TorlesErtekeles }> {
  const ertekeles = torlesElonezet(docs, kerelem, now);
  if (!ertekeles.vegrehajthato) {
    // 409: a kérés önmagában érvényes, az ÁLLAPOT nem engedi. Nem 403, mert
    // nem jogosultsági kérdés — a DPO-nak van joga, csak az eset nem törölhető.
    return { ok: false, status: 409, ertekeles };
  }
  const r = await store.destroyKey(
    kerelem.rendelkezes.caseId, who,
    `${kerelem.rendelkezes.jogalap} — ${kerelem.rendelkezes.indoklas}`,
  );
  if (!r.ok) return hiba(r.kind, r.why);

  return {
    ok: true, status: 200,
    body: {
      tanusitvany: tanusitvany(kerelem.rendelkezes, r.entries, now),
      ertekeles,
    },
  };
}

/**
 * A KUTATÁSI HOZZÁJÁRULÁS VISSZAVONÁSÁNAK HATÁSA.
 *
 * Ez az, ami a beteg kérésére MOST IS teljesíthető — és amit a törlés helyett
 * fel kell ajánlani, ha az elakad a megőrzési kötelezettségen.
 */
export function visszavonasElonezet(
  docs: DocumentRegistry, caseId: string,
): VisszavonasEredmeny {
  return visszavonasHatasa(caseId, docs);
}
