/**
 * BETEGEK ÉS ESETEK — felvétel, lista, áthelyezés, elbocsátás.
 *
 * Három szabály, amin ez a réteg áll:
 *
 *   1. A LISTA IS OLVASÁS. Csak az az eset kerül rá, amit a kérő meg is
 *      nyithat, és minden sora a tárolón át, auditsorral készül. Amihez nincs
 *      joga, annak a létezését sem jelezzük.
 *   2. A KETTŐS FELVÉTELT KÉRDÉS ÁLLÍTJA MEG, NEM TALÁLGATÁS. Egyező TAJ vagy
 *      egyező név és születési dátum esetén a felvevő dönt; a talált beteg
 *      adataiból a döntés előtt semmi nem megy ki.
 *   3. A HIBÁS ESET LÁTSZIK. Egy sérült lánc a listán hibasor, nem hiányzó
 *      sor: a csendben eltűnt beteget senki nem keresi.
 */
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { Registry } from "../core/registry.ts";
import type { CaseState, Lang } from "../core/types.ts";
import type { SecureCaseStore, Who } from "../core/store/biztonsagos.ts";
import type { Sink } from "../core/log/types.ts";
import { hatalyos, hatokorbeEsik } from "../core/auth/csoport.ts";
import { ujAzonosito } from "../core/auth/felhasznalo.ts";
import { FAJTA_SORREND, lanc } from "../core/fekvo/hely.ts";
import { decide, ROLE_ACTIONS, type CareRelation } from "../core/store/hozzaferes.ts";
import { recompute, resolve, setValue } from "../core/derive/engine.ts";
import { helyiTartomanyok, type Tartomany } from "../core/lab/korhazi.ts";
import type { Idosor } from "../core/idosor/idosor.ts";
import type { MeresiGyanu } from "../core/idosor/gyanu.ts";
import type { Munkalista, MunkaTetel } from "../core/munkalista/munkalista.ts";
import {
  BETEG_MEZOK, Nyilvantartas, tajSzam,
  type Azonositok, type Eset, type NyilvantartasAllapot, type NyilvantartasTar,
} from "../core/nyilvantartas/nyilvantartas.ts";
import { atvitel, type AtvitelKeszlet, type Tetel } from "../core/nyilvantartas/atvitel.ts";
import type { AuthAllapot, Azonositott } from "./auth-api.ts";
import { esetMunka, type PanaszKeszlet } from "./api.ts";
import { bejegyzesek, olvas, readCase, visszavon, writeValue } from "./tarolo-api.ts";

export interface EsetKornyezet {
  reg: Registry;
  store: SecureCaseStore;
  nyil: Nyilvantartas;
  auth: AuthAllapot;
  sink: Sink;
  panasz: PanaszKeszlet;
  atvitel: AtvitelKeszlet;
  kapcsolatok: () => CareRelation[];
  /** A kórházak saját labortartományai, a reagens szerint. */
  tartomanyok: () => Tartomany[];
}

/** A közös készlet, az esethez illő kórházi tartományokkal: ahol a beteg a mérés idején feküdt. */
export function esetKeszlet(k: EsetKornyezet, eset: string): PanaszKeszlet {
  return { ...k.panasz, helyi: helyiTartomanyok(k.tartomanyok(), k.auth.helyek, k.nyil.eset(eset)?.fekvesek ?? []) };
}

export interface Valasz { status: number; body: Record<string, unknown> }

const nem = (status: number, error: string, tobbi: Record<string, unknown> = {}): Valasz =>
  ({ status, body: { ok: false, error, ...tobbi } });

/* ── A NYILVÁNTARTÁS FÁJLJA ──────────────────────────────────────────── */

/**
 * Egészben íródik, átnevezéssel: vagy a régi, vagy az új állapot van a
 * lemezen. Az olvashatatlan fájl DOB: üresnek venni annyi volna, mint minden
 * beteget elveszettnek mutatni, és a következő mentéssel el is veszíteni.
 */
export class EgeszFajl<T> {
  private path: string;
  constructor(path: string) { this.path = path; }

  load(): T | null {
    return existsSync(this.path) ? JSON.parse(readFileSync(this.path, "utf8")) : null;
  }

  save(a: T): void {
    mkdirSync(dirname(this.path), { recursive: true });
    const uj = `${this.path}.uj`;
    writeFileSync(uj, JSON.stringify(a), { mode: 0o600, flush: true });
    renameSync(uj, this.path);
    const konyvtar = openSync(dirname(this.path), "r");
    try { fsyncSync(konyvtar); } finally { closeSync(konyvtar); }
  }
}

export class FajlNyilvantartas extends EgeszFajl<NyilvantartasAllapot> implements NyilvantartasTar {}

/* ── HELYEK ──────────────────────────────────────────────────────────── */

/** Az osztálytól lefelé: a klinika neve minden soron ugyanaz volna. */
function helyNev(k: EsetKornyezet, id: string): string {
  const osztaly = FAJTA_SORREND.indexOf("osztaly");
  const ut = lanc(k.auth.helyek, id).ut.filter((h) => FAJTA_SORREND.indexOf(h.fajta) >= osztaly);
  return ut.map((h) => h.nev).join(" › ") || id;
}

/** Hová vehet fel ez a felhasználó: ahol ÍRÁSI jogot adó megbízása él most. */
function felvehet(k: EsetKornyezet, z: Azonositott, hely: string, now: string): boolean {
  const irhat = new Set(k.auth.csoportok.csoportok
    .filter((c) => c.szerepek.some((r) => ROLE_ACTIONS[r].includes("write"))).map((c) => c.id));
  return hatalyos(k.auth.csoportok, k.auth.megbizasok, z.felhasznalo.id, now).elo
    .some((m) => irhat.has(m.csoport) && hatokorbeEsik(k.auth.helyek, m.hatokor, hely));
}

/** A szabad ellátóhelyek. A `felveheto` a kérő saját hatóköre, a többi áthelyezési cél. */
export function helyLista(k: EsetKornyezet, z: Azonositott, now: string): Valasz {
  if (!z.szerepek.some((r) => ROLE_ACTIONS[r].includes("write"))) {
    return nem(403, "A helyek listája betegfelvételhez és áthelyezéshez kell, ehhez rögzítési jog szükséges.");
  }
  return { status: 200, body: { helyek: k.auth.helyek.helyek.filter((h) => !k.nyil.helyGond(h.id))
    .map((h) => ({ id: h.id, nev: helyNev(k, h.id), felveheto: felvehet(k, z, h.id, now) })) } };
}

/* ── A LISTA ÉS AZ ESETEK KÖZÖTTI MUNKALISTA ─────────────────────────── */

const SOROK = ["nyugtazatlan", "kintlevo", "atnezendo"] as const;

export interface ListaSor {
  eset: string;
  hely: string;
  felvetel: string;
  /** Ugyanennek a betegnek van másik nyitott esete is: elmaradt elbocsátás vagy áthelyezés jele lehet. */
  tobbNyitott: boolean;
  /** Ha az eset nem olvasható: miért nem. Ilyenkor nincs többi mező. */
  hiba?: string;
  mezok?: Record<string, unknown>;
  /** A munkalistán szereplő mezők pályája és gyanúja. */
  idosorok?: Idosor[];
  gyanuk?: MeresiGyanu[];
}

const LISTA_MEZOK = [...BETEG_MEZOK, "patient.age", "ctx.pregnant", "ctx.ga", "ctx.encounter"];

export async function esetLista(
  k: EsetKornyezet, z: Azonositott, who: Who, lang: Lang, now: string,
): Promise<Valasz> {
  if (!z.szerepek.some((r) => ROLE_ACTIONS[r].includes("read"))) {
    const error = `A betegek listája lelethez kötött adat, a(z) „${z.szerepek.join(", ")}” szerepkör nem olvashatja.`;
    k.sink.audit({ kind: "audit", at: now, actor: who.actor, action: "denied", caseId: "(lista)",
      basis: "elutasított listázás", denyReason: error, traceId: who.traceId });
    return nem(403, error, { kind: "denied" });
  }
  const relations = k.kapcsolatok();
  const nyitott = k.nyil.esetek().filter((e) => !e.lezarva);
  const enyem = nyitott.filter((e) =>
    decide({ actor: who.actor, roles: who.roles, action: "read", caseId: e.id, now, relations }).ok);

  const munka: Record<typeof SOROK[number], Array<MunkaTetel & { eset: string }>> =
    { nyugtazatlan: [], kintlevo: [], atnezendo: [] };
  const sorok: ListaSor[] = [];
  for (const e of enyem) {
    const sor: ListaSor = { eset: e.id, hely: helyNev(k, e.hely), felvetel: e.felvetel,
      tobbNyitott: nyitott.some((m) => m.beteg === e.beteg && m.id !== e.id) };
    sorok.push(sor);
    let r;
    try { r = await olvas(k.store, e.id, who, e.beteg); }
    // A sérült FÁJL kivétel, nem eredmény; a többi beteg ettől még látszik.
    catch (err) { r = { ok: false as const, why: err instanceof Error ? err.message : String(err) }; }
    if (!r.ok) { sor.hiba = r.why; continue; }
    const state = recompute(k.reg, { ...r.state, ctx: { ...r.state.ctx, now } });
    const m = esetMunka(k.reg, state, lang, esetKeszlet(k, e.id));
    const kell = new Set<string>();
    for (const s of SOROK) for (const t of (m.munkalista as Munkalista)[s]) {
      munka[s].push({ ...t, eset: e.id });
      kell.add(t.mezo);
    }
    sor.mezok = Object.fromEntries(LISTA_MEZOK.flatMap((id) => {
      const v = resolve(k.reg, state, id);
      return v.state === "missing" ? [] : [[id, v.value]];
    }));
    sor.idosorok = m.idosorok.filter((x) => kell.has(x.id));
    sor.gyanuk = m.gyanuk.filter((x) => kell.has(x.id));
  }
  for (const s of SOROK) munka[s].sort((a, b) => Date.parse(a.ota) - Date.parse(b.ota) || a.kulcs.localeCompare(b.kulcs));
  return { status: 200, body: { ok: true, esetek: sorok, munka } };
}

/* ── EGY ESET ────────────────────────────────────────────────────────── */

const betegOf = (k: EsetKornyezet, eset: string) => k.nyil.eset(eset)?.beteg ?? null;

/** Az eset nézetéhez hozzáteszi, HOL fekszik a beteg. */
function helyzet(k: EsetKornyezet, e: Eset | null) {
  return e && !e.lezarva
    ? { hely: { id: e.hely, nev: helyNev(k, e.hely) }, felvetel: e.felvetel,
        tobbNyitott: k.nyil.esetek().some((m) => !m.lezarva && m.beteg === e.beteg && m.id !== e.id) }
    : {};
}

export async function esetOlvas(k: EsetKornyezet, eset: string, who: Who, lang: Lang, now: string) {
  const r = await readCase(k.reg, k.store, eset, who, lang, now, esetKeszlet(k, eset), betegOf(k, eset));
  return r.ok ? { ...r, body: { ...r.body, ...helyzet(k, k.nyil.eset(eset)) } } : r;
}

/** Írás; a betegazonosítóknál az ütközést is nézi, és a lenyomatot is frissíti. */
export async function esetIr(
  k: EsetKornyezet, eset: string, who: Who,
  req: { id: string; value: unknown; provenance?: string; scope?: string | null; t?: string | null },
  lang: Lang, now: string,
) {
  const beteg = betegOf(k, eset);
  const azonosito = beteg !== null && BETEG_MEZOK.includes(req.id);
  if (azonosito) {
    // A jog ELŐBB dől el, mint az ütközés: különben a válasz elárulná, hogy
    // egy TAJ-szám szerepel-e a rendszerben.
    const d = decide({ actor: who.actor, roles: who.roles, action: "write", caseId: eset, now, relations: k.kapcsolatok() });
    if (d.ok) {
      try { req = { ...req, value: azonositoAlak(req.id, req.value) }; }
      catch (e) { return { ok: false as const, status: 200 as const, error: (e as Error).message }; }
      if (req.id === "patient.taj" && k.nyil.egyezes({ taj: String(req.value) }, beteg).fajta !== "nincs") {
        return { ok: false as const, status: 200 as const, error:
          "Ezzel a TAJ-számmal már másik beteg szerepel a nyilvántartásban. Ellenőrizze a számot." };
      }
    }
  }
  const r = await writeValue(k.reg, k.store, eset, who, req, lang, now, esetKeszlet(k, eset), beteg);
  if (!r.ok) return r;
  if (azonosito) k.nyil.azonositokRogzit(beteg, azonositokBol((id) => r.body.values.find((v) => v.id === id)?.value));
  return { ...r, body: { ...r.body, ...helyzet(k, k.nyil.eset(eset)) } };
}

export const esetBejegyzesek = (k: EsetKornyezet, eset: string, who: Who, id: string) =>
  bejegyzesek(k.reg, k.store, eset, who, id, betegOf(k, eset));

/** Visszavonás; a betegazonosítónál a felismeréshez használt lenyomat is követi. */
export async function esetVisszavon(
  k: EsetKornyezet, eset: string, who: Who, req: { id: string; bejegyzes: string; indok: string },
  lang: Lang, now: string,
) {
  const beteg = betegOf(k, eset);
  const r = await visszavon(k.reg, k.store, eset, who, req, lang, now, esetKeszlet(k, eset), beteg);
  if (!r.ok) return r;
  if (beteg !== null && BETEG_MEZOK.includes(k.reg.resolvePrimary(req.id))) {
    k.nyil.azonositokRogzit(beteg, azonositokBol((id) => r.body.values.find((v) => v.id === id)?.value));
  }
  return { ...r, body: { ...r.body, ...helyzet(k, k.nyil.eset(eset)) } };
}

function azonositokBol(ertek: (id: string) => unknown): Azonositok {
  const s = (id: string) => { const v = ertek(id); return typeof v === "string" ? v : null; };
  return { nev: s("patient.name"), szuletes: s("patient.birthDate"), taj: s("patient.taj") };
}

function azonositoAlak(id: string, value: unknown): unknown {
  if (id === "patient.taj") return tajSzam(String(value ?? ""));
  if (id !== "patient.name") return value;
  const nev = typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
  if (!nev) throw new Error("A név nem lehet üres. Ismeretlen betegnél írjon megkülönböztető jelölést.");
  if (nev.length > 120) throw new Error("A név legfeljebb 120 karakter.");
  return nev;
}

/* ── FELVÉTEL ────────────────────────────────────────────────────────── */

export async function felvetel(
  k: EsetKornyezet, z: Azonositott, who: Who, b: Record<string, unknown>, now: string,
): Promise<Valasz> {
  const hely = String(b.hely ?? "");
  const gond = k.nyil.helyGond(hely);
  if (!felvehet(k, z, hely, now)) {
    return nem(403, "Csak oda vehet fel beteget, ahová most élő, rögzítési jogot adó megbízása van.", { kind: "denied" });
  }
  if (gond) return nem(409, gond);

  // 1. ÉRVÉNYESSÉG, mielőtt bármi létrejön.
  const be: Array<[string, unknown]> = [];
  let proba: CaseState = { ctx: { now }, values: {}, errors: [] };
  try {
    for (const [id, nyers] of [["patient.name", b.nev], ["patient.birthDate", b.szuletes],
      ["patient.taj", b.taj], ["ctx.encounter", b.ellatas]] as const) {
      if (id !== "patient.name" && (nyers == null || nyers === "")) continue;
      const v = azonositoAlak(id, nyers);
      proba = setValue(k.reg, proba, id, v as never, { provenance: "clinician" });
      be.push([id, v]);
    }
  } catch (e) {
    return nem(400, e instanceof Error ? e.message : String(e));
  }
  const azon = azonositokBol((id) => be.find(([x]) => x === id)?.[1]);

  // 2. VAN-E MÁR ILYEN BETEG.
  const e = k.nyil.egyezes(azon);
  let beteg = ujAzonosito("beteg");
  let uj = true;
  if (e.fajta === "tajElteres") {
    return nem(409, "Ez a TAJ-szám már szerepel, de más születési dátummal. Az egyik adat elírás: ellenőrizze az okmányból.");
  }
  if (e.fajta !== "nincs") {
    const egyertelmu = e.fajta === "taj" || e.betegek.length === 1;
    if (b.dontes === "ugyanaz" && egyertelmu) {
      beteg = e.fajta === "taj" ? e.beteg : e.betegek[0];
      uj = false;
    } else if (!(b.dontes === "masik" && e.fajta === "nev")) {
      k.sink.audit({ kind: "audit", at: now, actor: who.actor, action: "denied",
        caseId: e.fajta === "taj" ? e.beteg : e.betegek[0], basis: "felvétel, azonosító egyezése",
        denyReason: "a felvevő döntésére vár: ugyanaz a beteg-e", traceId: who.traceId });
      return nem(409, e.fajta === "taj"
        ? "Ezzel a TAJ-számmal már van beteg a nyilvántartásban." +
          (e.nevElter ? " A beírt név ELTÉR a nyilvántartottól: ellenőrizze, mielőtt folytatja." : "")
        : egyertelmu
          ? "Azonos nevű és születési dátumú beteg már van a nyilvántartásban."
          : "Több azonos nevű és születési dátumú beteg is van. A TAJ-szám dönti el, melyikük az.",
      { kind: "vanMar", dontesek: [...(egyertelmu ? ["ugyanaz"] : []), ...(e.fajta === "nev" ? ["masik"] : [])] });
    }
  }

  // 3. RÖGZÍTÉS. Az esemény adja az ellátási kapcsolatot, ezért az az első; a
  //    lenyomat vele együtt kerül be, hogy két egyidejű felvétel is lássa egymást.
  const eset = ujAzonosito("eset");
  const hiba = k.nyil.rogzit({ tipus: "A01", eset, beteg, hova: hely, mikor: now,
    elrendelte: who.actor, rogzitette: who.actor });
  if (hiba) return nem(409, hiba);
  if (uj) k.nyil.azonositokRogzit(beteg, azon);
  const ment = async (hova: string, tetelek: Tetel[]) => {
    if (!tetelek.length) return;
    const w = await k.store.write(hova, who, tetelek.map((t) => ({ op: "write" as const, at: now, ...t })));
    if (!w.ok) throw new Error(w.why);
  };
  const ir = (hova: string, idk: string[]) => ment(hova, be.filter(([id]) => idk.includes(id))
    .map(([id]) => ({ variableId: id, value: proba.values[id].at(-1)! })));
  let olvashatatlan = 0;
  try {
    // Meglévő betegnél a nyilvántartott adat marad; csak a hiányzó TAJ pótlódik.
    const hianyzoTaj = e.fajta === "nev" ? ["patient.taj"] : [];
    await ir(beteg, uj ? BETEG_MEZOK : hianyzoTaj);
    await ir(eset, ["ctx.encounter"]);
    if (!uj) {
      const korabbi: Array<{ eset: string; state: CaseState }> = [];
      for (const m of k.nyil.esetek()) {
        if (m.beteg !== beteg || m.id === eset) continue;
        // Egy sérült régi eset miatt a felvétel nem állhat meg, de a felvevőnek tudnia kell róla.
        const r = await k.store.readForTransfer(m.id, eset, who)
          .catch((err) => ({ ok: false as const, kind: "corrupt" as const, why: String(err) }));
        if (r.ok) korabbi.push({ eset: m.id, state: r.state });
        else if (r.kind === "denied") throw new Error(r.why);
        else olvashatatlan++;
      }
      await ment(eset, atvitel(k.reg, k.atvitel, korabbi, now));
    }
    if (!uj && hianyzoTaj.length && azon.taj) k.nyil.azonositokRogzit(beteg, azon);
  } catch (err) {
    k.nyil.felvetelVissza(eset, uj ? beteg : null);
    throw err;
  }
  return { status: 200, body: { ok: true, eset, ...(olvashatatlan ? { figyelmeztetes:
    `A beteg ${olvashatatlan} korábbi esete nem olvasható (sérült vagy törölt), abból semmi nem jött át. ` +
    "Kérdezze meg újra az allergiát és a kórelőzményt." } : {}) } };
}

/* ── ÁTHELYEZÉS ÉS ELBOCSÁTÁS ────────────────────────────────────────── */

export function mozgat(
  k: EsetKornyezet, who: Who, tipus: "A02" | "A03", b: Record<string, unknown>, now: string,
): Valasz {
  const eset = String(b.eset ?? "");
  const d = decide({ actor: who.actor, roles: who.roles, action: "write", caseId: eset, now, relations: k.kapcsolatok() });
  if (!d.ok) {
    k.sink.audit({ kind: "audit", at: now, actor: who.actor, action: "denied", caseId: eset || "(nincs)",
      basis: "elutasított hozzáférési kísérlet", denyReason: d.why, traceId: who.traceId });
    return nem(403, d.why, { kind: "denied" });
  }
  const e = k.nyil.eset(eset)!;
  // AUDIT ELŐBB: ha a naplózás elbukik, a mozgatás sem történik meg.
  k.sink.audit({ kind: "audit", at: now, actor: who.actor, action: "write", caseId: eset,
    basis: `${d.basis}; ${tipus === "A02" ? "áthelyezés" : "elbocsátás"}`, traceId: who.traceId });
  const hiba = k.nyil.rogzit({ tipus, eset, beteg: e.beteg, honnan: String(b.honnan ?? ""),
    hova: tipus === "A02" ? String(b.hova ?? "") : null, mikor: now,
    elrendelte: String(b.elrendelte ?? ""), rogzitette: who.actor });
  return hiba ? nem(409, hiba) : { status: 200, body: { ok: true } };
}

/**
 * A törölt eset után: ha a betegnek nincs másik esete, a személyes adatai sem
 * maradhatnak olvashatók, és a lenyomata sem.
 */
export async function betegTorles(k: EsetKornyezet, eset: string, who: Who, why: string): Promise<void> {
  const beteg = betegOf(k, eset);
  if (!beteg || k.nyil.esetek().some((e) => e.beteg === beteg && e.id !== eset)) return;
  const r = await k.store.destroyKey(beteg, who, why);
  if (!r.ok) throw new Error(`Az eset törlődött, a beteg azonosító adatai NEM: ${r.why}`);
  k.nyil.azonositokTorol(beteg);
}
