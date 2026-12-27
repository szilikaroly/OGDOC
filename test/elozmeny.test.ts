/**
 * EESZT-ELŐZMÉNYEK: összefűzés, eltérések, hiányok, és hogy ki, mikor, mit kérdezhet le.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { loadRegistry } from "../core/load.ts";
import { loadComplaints } from "../core/complaints/registry.ts";
import { loadPanaszSzabalyok } from "../core/complaints/jelzesek.ts";
import { loadDeltaKeszlet } from "../core/idosor/delta.ts";
import { setValue } from "../core/derive/engine.ts";
import type { CaseState } from "../core/types.ts";
import { memorySink, type AuditEvent } from "../core/log/types.ts";
import { MemoryArchive, SecureCaseStore, type Who } from "../core/store/biztonsagos.ts";
import type { Csatlakozhatosag } from "../core/eeszt/csatlakozas.ts";
import {
  ablakAllapot, loadElozmenySzabalyok, loadMintak, MintaForras, osszegez, validateElozmeny,
  type Alap, type Lekerdezes, type Rekord, type Tetel,
} from "../core/eeszt/elozmeny.ts";
import { elozmenyAllapot, elozmenyAtvetel, elozmenyLekerdezes, type ElozmenyKornyezet } from "../web/elozmeny-api.ts";
import type { EsetKornyezet } from "../web/esetek-api.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "registry");
const reg = loadRegistry(join(ROOT, "variables"));
const sz = loadElozmenySzabalyok(join(ROOT, "eeszt/elozmeny-szabalyok.json"));
const mintak = loadMintak(join(ROOT, "eeszt/elozmeny-mintak.json"));
const panasz = {
  dict: loadComplaints(join(ROOT, "complaints")),
  szabalyok: loadPanaszSzabalyok(join(ROOT, "panaszjelzes/szabalyok.json")),
  delta: loadDeltaKeszlet(join(ROOT, "labor/delta-check.json")),
};
const NOW = "2026-12-27T09:00:00.000Z";
const napja = (n: number) => new Date(Date.parse(NOW) - n * 86_400_000).toISOString();

const eset = (...irasok: Array<[string, unknown, string?]>): CaseState => irasok.reduce(
  (s, [id, v, p]) => setValue(reg, s, id, v, { provenance: (p ?? "clinician") as never }),
  { ctx: { encounter: "", now: NOW }, values: {}, errors: [] } as CaseState);
let sorszam = 0;
const irat = (n: number, tetelek: Tetel[], t: Partial<Rekord> = {}): Rekord => ({ id: `r${++sorszam}`, modul: "dokumentum",
  fajta: "lap", mikor: napja(n), intezmeny: "Minta", szerzo: "dr. A", cim: "Lap", tetelek, ...t });
const valasz = (rekordok: Rekord[], t: Partial<Lekerdezes> = {}): Lekerdezes => ({ rekordok, zarolt: 0,
  szemely: { taj: "222222220", nev: "X", szuletes: "1990-01-01" },
  modulok: ["eprofil", "esemeny", "dokumentum", "recept"].map((id) => ({ id, allapot: "ok" }) as never), ...t });
const futtat = (st: CaseState, rekordok: Rekord[], t: Partial<Lekerdezes> = {}) => osszegez(reg, st, sz, valasz(rekordok, t));
const dg = (kod: string, allapot?: "gyanu"): Tetel => ({ tipus: "diagnozis", kod, nev: kod, ...(allapot ? { allapot } : {}) });
const cs = (n: number): Tetel => ({ tipus: "beavatkozas", fajta: "cs", nev: "Császármetszés", mikor: napja(n) });
const minta = async (id: string, alap: Alap, st = eset()) =>
  osszegez(reg, st, sz, (await new MintaForras(mintak).lekerdez({ taj: mintak.find((m) => m.id === id)!.taj, alap, most: NOW }))!);

/* ── ÖSSZEFŰZÉS ──────────────────────────────────────────────────────── */

test("a szabályok és a minták a valódi BNO-törzsre és mezőkre mutatnak", () => {
  const bno = Object.keys(JSON.parse(readFileSync(join(ROOT, "kodok/tablak/tbl-bno.json"), "utf8")).rows);
  assert.deepEqual(validateElozmeny(sz, mintak, reg, bno).filter((i) => i.severity === "error"), []);
  const rossz = { ...sz, bno: [...sz.bno, { bno: "XX", valtozo: "hx.sys.dm2", ertek: "talan", ellentmond: [] }] };
  assert.equal(validateElozmeny(rossz, mintak, reg, bno).filter((i) => i.severity === "error").length, 2);
});

test("ugyanaz a betegség több iratból egy sor, minden forrásával", () => {
  const o = futtat(eset(), [irat(10, [dg("E1190")]), irat(500, [dg("E1190")])]);
  assert.equal(o.sorok.length, 1);
  assert.equal(o.sorok[0].forrasok.length, 2);
  assert.deepEqual([o.sorok[0].elso, o.sorok[0].utolso], [napja(500), napja(10)]);
});

test("a kétszer megérkezett irat és a két iratban szereplő műtét egyszer számít", () => {
  const a = irat(1000, [cs(1005)]);
  const o = futtat(eset(), [a, a, irat(1005, [cs(1005)]), irat(400, [cs(402)])]);
  assert.equal(o.rekordok.length, 3);
  assert.deepEqual(o.sorok.filter((s) => s.irasok).map((s) => s.irasok), [[{ id: "hx.repro.prevBirth.cs", value: 2 }]]);
});

test("a gyanú nem betegség: látszik, de nem vehető át és nem eltérés", () => {
  const o = futtat(eset(["hx.sys.dm2", "neg"]), [irat(10, [dg("E1190", "gyanu")])]);
  assert.equal(o.sorok[0].allapot, "gyanu");
  assert.equal(o.sorok[0].irasok, undefined);
  assert.deepEqual(o.elteresek, []);
});

test("a mostani terhesség szövődménye nem „korábbi”", () => {
  assert.equal(futtat(eset(), [irat(60, [dg("O2440")])]).sorok[0].irasok, undefined);
  assert.deepEqual(futtat(eset(), [irat(900, [dg("O2440")])]).sorok[0].irasok, [{ id: "hx.repro.gdm", value: "pos" }]);
});

/* ── ELTÉRÉSEK ───────────────────────────────────────────────────────── */

test("eltérés csak a tagadásból lesz, a hiányból nem", () => {
  const r = [irat(10, [dg("G4030")])];
  assert.deepEqual(futtat(eset(), r).elteresek, []);
  assert.deepEqual(futtat(eset(["hx.sys.epilepsy", "unk"]), r).elteresek, []);
  const [e] = futtat(eset(["hx.sys.epilepsy", "neg", "patient"]), r).elteresek;
  assert.deepEqual([e.fajta, e.mezo, e.felvett, e.eredet], ["anamnezis", "hx.sys.epilepsy", "neg", "patient"]);
  assert.equal(futtat(eset(["hx.sys.epilepsy", "pos"]), r).sorok[0].esetben, "megvan");
});

test("a kevesebbnek mondott császármetszés eltérés, a több nem", () => {
  const r = [irat(900, [cs(900)]), irat(400, [cs(400)])];
  assert.equal(futtat(eset(["hx.repro.prevBirth.cs", 0]), r).elteresek[0].felvett, 0);
  assert.deepEqual(futtat(eset(["hx.repro.prevBirth.cs", 3]), r).elteresek, []);
});

test("allergia: megkérdezték és nem említette; a cáfolt ellentmond; a megerősítetlen lista nem írható felül", () => {
  const al = (allapot: "ismert" | "cafolt"): Tetel => ({ tipus: "allergia", allergen: "allergen.penicillin", nev: "Penicillin", allapot });
  assert.equal(futtat(eset(["allergy.asked", "pos"]), [irat(10, [al("ismert")])]).elteresek.length, 1);
  const v = futtat(eset(), [irat(10, [al("cafolt")]), irat(300, [al("ismert")])]);
  assert.equal(v.sorok[0].allapot, "ellentmondo");
  assert.equal(v.elteresek[0].fajta, "forrasok");
  assert.equal(v.sorok[0].irasok, undefined);
  const latex = (p: string) => futtat(eset(["allergy.list", ["allergen.latex"], p]), [irat(10, [al("ismert")])]).sorok[0];
  assert.deepEqual(latex("clinician").irasok, [{ id: "allergy.list", value: ["allergen.latex", "allergen.penicillin"] }]);
  assert.equal(latex("patient").esetben, "lista");
  assert.equal(latex("patient").irasok, undefined);
});

test("vércsoport: sosem vehető át; az ellentmondás és az esettől való eltérés látszik", () => {
  const vc = (abo: string): Tetel => ({ tipus: "vercsoport", abo, rhd: "neg" });
  assert.equal(futtat(eset(), [irat(10, [vc("A")])]).sorok[0].irasok, undefined);
  assert.equal(futtat(eset(), [irat(10, [vc("A")]), irat(20, [vc("B")])]).elteresek[0].fajta, "forrasok");
  assert.equal(futtat(eset(["lab.bloodGroup.abo", "B"]), [irat(10, [vc("A")])]).elteresek[0].mezo, "lab.bloodGroup.abo");
});

/* ── GYÓGYSZER, HIÁNY ────────────────────────────────────────────────── */

test("több felíró: személyek, nem receptek, és csak az időablakon belül", () => {
  const rx = (n: number, szerzo: string) => irat(n, [{ tipus: "gyogyszer", atc: "N02AX02", nev: "Tramadol", adagolas: "", kivaltva: null }], { szerzo });
  assert.deepEqual(futtat(eset(), [rx(5, "A"), rx(15, "A"), rx(200, "B")]).tobbFeliro, []);
  assert.equal(futtat(eset(), [rx(5, "A"), rx(15, "B")]).tobbFeliro[0].felirok, 2);
});

test("a hiány kimondva: kimaradt modul, jövőbeli dátum, üres csoport; nemleges válasz nem keletkezik", () => {
  const o = futtat(eset(), [irat(-5, [dg("E1190")]), irat(3, [], { mikor: "nem dátum" })], { modulok: [{ id: "eprofil", allapot: "ok" }] });
  assert.deepEqual(o.hianyok.modulok, ["esemeny", "dokumentum", "recept"]);
  assert.equal(o.hianyok.hibas, 2);
  assert.ok(o.hianyok.ures.includes("allergia"));
  assert.deepEqual(o.sorok, []);
});

test("minták: az eszméletlen betegnél az azonnal fontosak elöl vannak", async () => {
  const o = await minta("minta.eszmeletlen", "kezeles");
  const a = o.sorok.filter((s) => s.azonnal).map((s) => s.cim);
  for (const x of ["Penicillin", "Enoxaparin", "Lamotrigin", "A Rh(D) −"]) assert.ok(a.includes(x), x);
});

test("minták: zárolt irat kezelésnél nem jön, a letiltott jelzésű a számban sem; sürgősségben mind", async () => {
  const k = await minta("minta.ellentmondo", "kezeles");
  assert.equal(k.hianyok.zarolt, 1, "a másik zárolásáról az EESZT sem szól");
  assert.ok(!k.sorok.some((s) => s.kod?.startsWith("F")));
  const s = await minta("minta.ellentmondo", "surgos");
  assert.deepEqual(s.sorok.filter((x) => x.kod?.startsWith("F")).map((x) => x.kod).sort(), ["F1120", "F4110"]);
  assert.equal(s.hianyok.zarolt, 0);
  assert.equal(s.tobbFeliro.length, 2);
});

/* ── MIKOR ÉL, KI KÉRDEZHET ──────────────────────────────────────────── */

test("az ablak éles csak nyitott kapukkal és kapcsolattal; kitalált adat éles üzemben soha", () => {
  const cst = (csatlakozhato: boolean) => ({ csatlakozhato, zart: [], miert: "" }) as Csatlakozhatosag;
  assert.equal(ablakAllapot(cst(true), { eles: true, minta: true }, false), "eles");
  assert.equal(ablakAllapot(cst(false), { eles: true, minta: true }, false), "inaktiv");
  assert.equal(ablakAllapot(cst(true), { eles: false, minta: true }, false), "inaktiv");
  assert.equal(ablakAllapot(cst(true), { eles: true, minta: true }, true), "proba");
});

const TAJ = "222222220";
async function vilag(azonositok: Record<string, string> = { "patient.taj": TAJ, "patient.birthDate": "1994-03-12" }) {
  const sink = memorySink();
  const store = new SecureCaseStore({ archive: new MemoryArchive(), sink, now: () => NOW,
    relations: ["anna", "apolo"].map((actor) => ({ actor, caseId: "e1", from: "2026-01-01T00:00:00.000Z", until: null, why: "teszt" })),
    keys: { dek: (id) => ({ dek: Buffer.alloc(32, 1), key: { keyId: id, kekId: "k", state: "active", createdAt: NOW } }) } });
  const k = { reg, store, sink, panasz, auth: { helyek: [] }, tartomanyok: () => [], nyil: { eset: () => null, esetek: () => [] } } as unknown as EsetKornyezet;
  const e: ElozmenyKornyezet = { szabalyok: sz, kapuk: [], csatlakozhato: { csatlakozhato: false, zart: [], miert: "" },
    szintetikusUzem: true, minta: new MintaForras(mintak), eles: null };
  const anna: Who = { actor: "anna", roles: ["clinician"] };
  const st = eset(...Object.entries(azonositok) as Array<[string, string]>);
  for (const id of Object.keys(azonositok)) {
    await store.write("e1", anna, [{ op: "write", at: NOW, variableId: id, value: st.values[id][0] }]);
  }
  const kerdez = (b: Record<string, unknown> = {}, who = anna) => elozmenyLekerdezes(k, e, who, { eset: "e1", ...b }, "hu", NOW);
  const atvesz = (kulcs: string, b: Record<string, unknown> = {}) => elozmenyAtvetel(k, e, anna, { eset: "e1", kulcs, ...b }, "hu", NOW);
  const napló = () => (sink.events as AuditEvent[]).filter((x) => x.kind === "audit" && /EESZT/.test(x.basis));
  return { k, e, store, anna, kerdez, atvesz, napló };
}

test("a kapcsolat nélküli ablak nem kérdez le, és megmondja, mi hiányzik", async () => {
  const v = await vilag();
  Object.assign(v.e, { szintetikusUzem: false, minta: null });
  assert.equal((await v.kerdez()).body.kind, "inaktiv");
  const a = elozmenyAllapot(v.e, "hu").body;
  assert.equal(a.allapot, "inaktiv");
  assert.deepEqual(a.mintak, []);
  assert.ok((a.feltetelek as Array<{ id: string; kesz: boolean }>).some((f) => f.id === "kapcsolat" && !f.kesz));
});

test("a lekérdezés külön auditsor; a sürgősségi indok nélkül nem indul, indokkal a naplóban áll", async () => {
  const v = await vilag();
  assert.equal((await v.kerdez()).status, 200);
  assert.equal(v.napló().length, 1);
  assert.equal((await v.kerdez({ alap: "surgos", indok: "  kell   " })).status, 400);
  assert.equal(v.napló().length, 1);
  assert.equal((await v.kerdez({ alap: "surgos", indok: "Eszméletlen, vérzik" })).status, 200);
  assert.match(v.napló()[1].basis, /SÜRGŐSSÉGI.*Eszméletlen, vérzik/);
});

test("kapcsolat nélküli orvos és nem klinikus nem kérdezhet le", async () => {
  const v = await vilag();
  assert.equal((await v.kerdez({}, { actor: "imre", roles: ["clinician"] })).status, 403);
  assert.equal((await v.kerdez({}, { actor: "apolo", roles: ["assistant"] })).status, 403);
  assert.deepEqual(v.napló().map((x) => x.action), ["denied"]);
});

test("TAJ nélkül és eltérő születési dátummal nincs előzmény", async () => {
  assert.equal((await (await vilag({})).kerdez()).body.kind, "nincsTaj");
  const v = await (await vilag({ "patient.taj": TAJ, "patient.birthDate": "1980-01-01" })).kerdez();
  assert.equal(v.body.kind, "masBeteg");
  assert.equal(v.body.sorok, undefined);
  assert.equal((await (await vilag({ "patient.taj": "111111110" })).kerdez()).status, 404);
});

test("átvétel: egy írásban, az orvos bejegyzéseként, forrással; másodszor már nem", async () => {
  const v = await vilag();
  const r = await v.atvesz("allergia:allergen.penicillin:");
  assert.equal(r.status, 200, JSON.stringify(r.body).slice(0, 300));
  const s = await v.store.read("e1", v.anna);
  assert.ok(s.ok);
  const [lista] = s.state.values["allergy.list"];
  assert.deepEqual([lista.value, lista.provenance, lista.sourceRef], [["allergen.penicillin"], "clinician", "eeszt:esz-1"]);
  assert.equal(s.state.values["allergy.reaction"][0].scope, "allergen.penicillin");
  assert.equal((await v.atvesz("allergia:allergen.penicillin:")).body.kind, "elavult");
});

test("másik mintabeteg előzménye megnézhető, de az esetbe nem kerülhet", async () => {
  const v = await vilag();
  const r = await v.kerdez({ minta: "minta.demens" });
  assert.equal(r.body.sajat, false);
  assert.equal((await v.atvesz("bno:E1190", { minta: "minta.demens" })).body.kind, "idegen");
});
