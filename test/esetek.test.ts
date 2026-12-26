/**
 * BETEGEK ÉS ESETEK. A valódi tárolón és a valódi hely- és csoportregiszteren:
 * ki mit lát, hová vehet fel, és mi történik, ha a beteg már szerepel.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { loadRegistry } from "../core/load.ts";
import { loadComplaints } from "../core/complaints/registry.ts";
import { loadPanaszSzabalyok } from "../core/complaints/jelzesek.ts";
import { loadDeltaKeszlet } from "../core/idosor/delta.ts";
import { loadHelyek } from "../core/fekvo/hely.ts";
import { beosztasbolKapcsolat, hatalyos, loadCsoportok, type Megbizas } from "../core/auth/csoport.ts";
import { MemoryArchive, SecureCaseStore, type Who } from "../core/store/biztonsagos.ts";
import { memorySink, type AuditEvent } from "../core/log/types.ts";
import { Nyilvantartas, tajSzam, type NyilvantartasAllapot } from "../core/nyilvantartas/nyilvantartas.ts";
import {
  betegTorles, esetIr, esetLista, esetOlvas, FajlNyilvantartas, felvetel, helyLista, mozgat,
  type EsetKornyezet, type ListaSor,
} from "../web/esetek-api.ts";
import type { AuthAllapot, Azonositott } from "../web/auth-api.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "registry");
const reg = loadRegistry(join(ROOT, "variables"));
const helyek = loadHelyek(join(ROOT, "fekvo/helyek.json"));
const csoportok = loadCsoportok(join(ROOT, "auth/csoportok.json"));
const panasz = {
  dict: loadComplaints(join(ROOT, "complaints")),
  szabalyok: loadPanaszSzabalyok(join(ROOT, "panaszjelzes/szabalyok.json")),
  delta: loadDeltaKeszlet(join(ROOT, "labor/delta-check.json")),
};
const T0 = Date.parse("2026-12-25T10:00:00.000Z");
const TAJ = "111111110", TAJ2 = "123456788";

/** Két osztályos orvos, egy lejárt ápoló, egy auditor; léptethető óra. */
function vilag() {
  let ora = T0;
  const most = () => new Date(ora).toISOString();
  const megb = (felhasznalo: string, csoport: string, hatokor: string, ig: string | null = null): Megbizas => ({
    id: `m.${felhasznalo}`, felhasznalo, csoport, hatokor, tol: "2026-12-01T00:00:00.000Z", ig,
    forras: "kezi", adta: "teszt", miert: "teszt" });
  const megbizasok = [
    megb("anna", "csoport.osztalyos-orvos", "hely.osztaly.szuloszoba"),
    megb("imre", "csoport.osztalyos-orvos", "hely.osztaly.nogyogyaszat"),
    megb("nora", "csoport.auditor", "hely.klinika"),
    megb("dora", "csoport.dpo", "hely.klinika"),
  ];
  let mentett: NyilvantartasAllapot | null = null;
  const nyil = new Nyilvantartas({ load: () => mentett, save: (a) => { mentett = structuredClone(a); } },
    helyek, Buffer.alloc(32, 7));
  const auth = { csoportok, helyek, megbizasok, fekvesek: () => nyil.fekvesek() } as unknown as AuthAllapot;
  const kapcsolatok = () => ["anna", "imre", "nora", "dora"].flatMap((n) =>
    beosztasbolKapcsolat(helyek, csoportok, megbizasok, nyil.fekvesek(), n, n));
  const sink = memorySink();
  const archive = new MemoryArchive();
  const deks = new Map<string, Buffer | null>();
  const store = new SecureCaseStore({ archive, sink, relations: kapcsolatok, now: most, keys: {
    dek: (id) => {
      if (!deks.has(id)) deks.set(id, Buffer.alloc(32, deks.size + 1));
      return { dek: deks.get(id)!, key: { keyId: id, kekId: "k", state: "active", createdAt: most() } };
    },
    destroy: (id) => { deks.set(id, null); },
  } });
  const k: EsetKornyezet = { reg, store, nyil, auth, sink, panasz, kapcsolatok };
  const ki = (nev: string) => {
    const szerepek = hatalyos(csoportok, megbizasok, nev, most()).szerepek;
    return { z: { felhasznalo: { id: nev, nev }, szerepek } as unknown as Azonositott,
      who: { actor: nev, roles: szerepek } as Who };
  };
  return {
    k, nyil, archive, deks, sink, megbizasok, most, ki,
    leptet: (perc: number) => { ora += perc * 60_000; },
    felvesz: (nev: string, b: Record<string, unknown>) => felvetel(k, ki(nev).z, ki(nev).who, b, most()),
    lista: async (nev: string) => (await esetLista(k, ki(nev).z, ki(nev).who, "hu", most())).body as unknown as {
      esetek: ListaSor[]; munka: Record<string, Array<{ eset: string; mezo: string }>> },
    ir: (nev: string, eset: string, id: string, value: unknown, t?: string) =>
      esetIr(k, eset, ki(nev).who, { id, value, t }, "hu", most()),
    olvas: (nev: string, eset: string) => esetOlvas(k, eset, ki(nev).who, "hu", most()),
    mozgat: (nev: string, tipus: "A02" | "A03", b: Record<string, unknown>) =>
      mozgat(k, ki(nev).who, tipus, { elrendelte: "dr. Teszt", ...b }, most()),
  };
}
const ALAP = { nev: "Teszt Elek", szuletes: "1990-05-05", taj: TAJ, hely: "hely.agy.szsz1" };

test("TAJ: kilenc számjegy, helyes ellenőrző számjeggyel; a csupa nulla nem azonosító", () => {
  assert.equal(tajSzam("111 111-110"), TAJ);
  assert.equal(tajSzam(TAJ2), TAJ2);
  for (const rossz of ["111111111", "12345678", "00000000a", "000000000"]) assert.throws(() => tajSzam(rossz), /TAJ/);
});

test("felvétel: a név és a kor a listán van, az ellátás típusa az esetben", async () => {
  const v = vilag();
  const r = await v.felvesz("anna", { ...ALAP, ellatas: "labour" });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const [s] = (await v.lista("anna")).esetek;
  assert.deepEqual([s.mezok!["patient.name"], s.mezok!["patient.age"], s.mezok!["ctx.encounter"]], ["Teszt Elek", 36, "labour"]);
  assert.equal(s.hely, "Szülőszoba › Szülőszoba 1 › Szülőágy 1");
});

test("a lista csak a megnyitható eseteket tartalmazza, és minden sora auditsor", async () => {
  const v = vilag();
  await v.felvesz("anna", ALAP);
  await v.felvesz("imre", { nev: "Másik Mária", hely: "hely.agy.nog.1" });
  assert.deepEqual((await v.lista("anna")).esetek.map((x) => x.mezok!["patient.name"]), ["Teszt Elek"]);
  assert.deepEqual((await v.lista("imre")).esetek.map((x) => x.mezok!["patient.name"]), ["Másik Mária"]);
  const eset = (await v.lista("anna")).esetek[0].eset;
  const olvasas = (v.sink.events as AuditEvent[]).filter((e) => e.kind === "audit" && e.action === "read" && e.caseId === eset);
  assert.equal(olvasas.length, 2);
  assert.equal((await v.olvas("imre", eset)).ok, false);
});

test("a megbízás lejártával a lista is kiürül", async () => {
  const v = vilag();
  await v.felvesz("anna", ALAP);
  v.megbizasok[0].ig = new Date(T0 + 60_000).toISOString();
  const { z, who } = v.ki("anna");
  v.leptet(2);
  assert.deepEqual((await esetLista(v.k, z, who, "hu", v.most())).body.esetek, []);
});

test("felvenni csak a saját hatókörbe, szabad ágyra, valódi ellátóhelyre lehet", async () => {
  const v = vilag();
  assert.equal((await v.felvesz("anna", { ...ALAP, hely: "hely.agy.nog.1" })).status, 403);
  assert.equal((await v.felvesz("nora", ALAP)).status, 403);
  assert.equal((await v.felvesz("anna", ALAP)).status, 200);
  assert.equal((await v.felvesz("anna", { nev: "Második", hely: ALAP.hely })).status, 409);
  assert.ok(v.nyil.helyGond("hely.reszleg.szuleszet"));
  const h = helyLista(v.k, v.ki("anna").z, v.most()).body.helyek as Array<{ id: string; felveheto: boolean }>;
  assert.ok(!h.some((x) => x.id === ALAP.hely), "a foglalt ágy felkínálva");
  assert.equal(h.find((x) => x.id === "hely.agy.nog.1")!.felveheto, false);
});

test("érvénytelen adatból nem lesz eset", async () => {
  const v = vilag();
  for (const b of [{ nev: "  " }, { taj: "111111111" }, { szuletes: "2030-01-01" }, { ellatas: "nincsIlyen" }]) {
    assert.equal((await v.felvesz("anna", { ...ALAP, ...b })).status, 400, JSON.stringify(b));
  }
  assert.deepEqual(v.nyil.esetek(), []);
});

test("egyező TAJ: kérdez, a talált beteg adatait nem árulja el, és ugyanahhoz a beteghez köt", async () => {
  const v = vilag();
  await v.felvesz("imre", { ...ALAP, hely: "hely.agy.nog.1" });
  const r = await v.felvesz("anna", { ...ALAP, nev: "Teszt Eleonóra" });
  assert.equal(r.status, 409);
  assert.deepEqual(r.body.dontesek, ["ugyanaz"]);
  assert.match(String(r.body.error), /név ELTÉR/);
  assert.ok(!JSON.stringify(r.body).includes("Teszt Elek"));
  assert.equal((await v.felvesz("anna", { ...ALAP, dontes: "masik" })).status, 409, "egy TAJ nem lehet két emberé");
  assert.equal((await v.felvesz("anna", { ...ALAP, dontes: "ugyanaz" })).status, 200);
  const [s] = (await v.lista("anna")).esetek;
  assert.equal(s.mezok!["patient.name"], "Teszt Elek");
  assert.equal(s.tobbNyitott, true);
  assert.equal(new Set(v.nyil.esetek().map((e) => e.beteg)).size, 1);
});

test("egyező TAJ más születési dátummal: elírás, nem vehető fel", async () => {
  const v = vilag();
  await v.felvesz("anna", ALAP);
  const r = await v.felvesz("anna", { ...ALAP, szuletes: "1991-05-05", hely: "hely.agy.szsz2", dontes: "ugyanaz" });
  assert.equal(r.status, 409);
  assert.equal(r.body.dontesek, undefined);
});

test("névrokon: a felvevő dönt; két különböző TAJ kérdés nélkül két ember", async () => {
  const v = vilag();
  await v.felvesz("anna", { ...ALAP, taj: "" });
  const nevrokon = { ...ALAP, nev: "dr. teszt  élek", hely: "hely.agy.szsz2" };
  assert.deepEqual((await v.felvesz("anna", nevrokon)).body.dontesek, ["ugyanaz", "masik"]);
  assert.equal((await v.felvesz("anna", { ...nevrokon, dontes: "ugyanaz" })).status, 200);
  const l = (await v.lista("anna")).esetek;
  assert.deepEqual(l.map((x) => x.mezok!["patient.taj"]), [TAJ, TAJ], "a hiányzó TAJ nem pótlódott");
  assert.equal((await v.felvesz("anna", { ...ALAP, taj: TAJ2, hely: "hely.agy.szsz3" })).status, 200);
  assert.equal(new Set(v.nyil.esetek().map((e) => e.beteg)).size, 2);
});

test("két egyidejű felvétel ugyanazzal a TAJ-jal: csak az egyik sikerül", async () => {
  const v = vilag();
  const r = await Promise.all([v.felvesz("anna", ALAP), v.felvesz("anna", { ...ALAP, hely: "hely.agy.szsz2" })]);
  assert.deepEqual(r.map((x) => x.status).sort(), [200, 409]);
});

test("ha a beteg adatai nem mentődnek, a felvétel sem marad ott", async () => {
  const v = vilag();
  v.archive.append = async () => { throw new Error("tele a lemez"); };
  await assert.rejects(v.felvesz("anna", ALAP), /tele a lemez/);
  assert.deepEqual(v.nyil.esetek(), []);
  assert.equal(v.nyil.egyezes({ taj: TAJ }).fajta, "nincs");
});

test("a javított születési dátum a beteg MINDEN esetében látszik; a klinikai adat nem megy át", async () => {
  const v = vilag();
  const a = (await v.felvesz("anna", ALAP)).body.eset as string;
  const b = (await v.felvesz("anna", { ...ALAP, hely: "hely.agy.szsz2", dontes: "ugyanaz" })).body.eset as string;
  v.leptet(1);
  assert.equal((await v.ir("anna", a, "patient.birthDate", "1989-05-05")).ok, true);
  await v.ir("anna", a, "vitals.pulse", 88);
  const r = await v.olvas("anna", b);
  assert.ok(r.ok);
  const ertek = (id: string) => r.body.values.find((x) => x.id === id)?.value;
  assert.deepEqual([ertek("patient.birthDate"), ertek("patient.age"), ertek("vitals.pulse")], ["1989-05-05", 37, undefined]);
  assert.equal(v.nyil.egyezes({ taj: TAJ, szuletes: "1989-05-05" }).fajta, "taj", "a lenyomat nem követte a javítást");
});

test("más beteg TAJ-száma javításként sem írható be", async () => {
  const v = vilag();
  await v.felvesz("anna", ALAP);
  const b = (await v.felvesz("anna", { nev: "Másik", hely: "hely.agy.szsz2" })).body.eset as string;
  assert.equal((await v.ir("anna", b, "patient.taj", TAJ)).ok, false);
  assert.equal((await v.ir("anna", b, "patient.taj", "123")).ok, false);
  assert.equal((await v.ir("anna", b, "patient.taj", TAJ2)).ok, true);
  const idegen = await v.ir("imre", b, "patient.taj", TAJ);
  assert.equal(idegen.status, 403, "jog nélkül a válasz nem árulhatja el, hogy létezik-e a TAJ");
});

test("esetek közötti munkalista: a legrégebben váró van elöl, a trend is jön, a nyitott tétel esetéhez vezet", async () => {
  const v = vilag();
  const a = (await v.felvesz("anna", ALAP)).body.eset as string;
  const b = (await v.felvesz("anna", { nev: "Másik", hely: "hely.agy.szsz2" })).body.eset as string;
  const t = (ora: number) => new Date(T0 - ora * 3_600_000).toISOString();
  await v.ir("anna", a, "lab.k", 4.4, t(9));
  await v.ir("anna", a, "lab.k", 6.8, t(1));
  await v.ir("anna", b, "vitals.bp.systolic", 172, t(3));
  const l = await v.lista("anna");
  assert.deepEqual(l.munka.nyugtazatlan.map((x) => [x.eset, x.mezo]), [[b, "vitals.bp.systolic"], [a, "lab.k"]]);
  const sor = l.esetek.find((x) => x.eset === a)!;
  assert.deepEqual(sor.idosorok!.map((x) => [x.id, x.pontok.length]), [["lab.k", 2]]);
});

test("az olvashatatlan eset HIBASOR, nem hiányzó sor, és a többit nem viszi magával", async () => {
  const v = vilag();
  const a = (await v.felvesz("anna", ALAP)).body.eset as string;
  await v.felvesz("anna", { nev: "Másik", hely: "hely.agy.szsz2" });
  await v.ir("anna", a, "vitals.pulse", 80);
  v.deks.set(a, null);
  const l = (await v.lista("anna")).esetek;
  assert.equal(l.length, 2);
  assert.ok(l.find((x) => x.eset === a)!.hiba);
  assert.equal(l.find((x) => x.eset !== a)!.hiba, undefined);
});

test("áthelyezés: az új osztály látja, a régi már nem, az ágy felszabadul", async () => {
  const v = vilag();
  const eset = (await v.felvesz("anna", ALAP)).body.eset as string;
  v.leptet(5);
  assert.equal(v.mozgat("imre", "A02", { eset, honnan: ALAP.hely, hova: "hely.agy.nog.1" }).status, 403);
  assert.equal(v.mozgat("anna", "A02", { eset, honnan: "hely.agy.szsz3", hova: "hely.agy.nog.1" }).status, 409);
  assert.equal(v.mozgat("anna", "A02", { eset, honnan: ALAP.hely, hova: "hely.agy.nog.1", elrendelte: " " }).status, 409);
  assert.equal(v.mozgat("anna", "A02", { eset, honnan: ALAP.hely, hova: "hely.agy.nog.1" }).status, 200);
  v.leptet(5);
  assert.deepEqual((await v.lista("anna")).esetek, []);
  assert.equal((await v.olvas("imre", eset)).ok, true);
  assert.equal(v.nyil.helyGond(ALAP.hely), null);
});

test("elbocsátás: az eset lezárul, a hozzáférés megszűnik, az új felvétel ugyanahhoz a beteghez köthető", async () => {
  const v = vilag();
  const eset = (await v.felvesz("anna", ALAP)).body.eset as string;
  v.leptet(5);
  assert.equal(v.mozgat("anna", "A03", { eset, honnan: ALAP.hely }).status, 200);
  v.leptet(5);
  assert.equal((await v.olvas("anna", eset)).ok, false);
  assert.deepEqual((await v.lista("anna")).esetek, []);
  assert.equal(v.nyil.rogzit({ tipus: "A03", eset, beteg: "x", honnan: ALAP.hely, mikor: v.most(), elrendelte: "x", rogzitette: "x" }),
    "Az eset már lezárult.");
  assert.equal((await v.felvesz("anna", { ...ALAP, dontes: "ugyanaz" })).status, 200);
  assert.equal((await v.lista("anna")).esetek[0].tobbNyitott, false);
});

test("törlés: az utolsó esettel a beteg azonosítói és a lenyomata is megszűnnek, előbb nem", async () => {
  const v = vilag();
  const a = (await v.felvesz("anna", ALAP)).body.eset as string;
  const beteg = v.nyil.eset(a)!.beteg;
  await betegTorles(v.k, a, v.ki("dora").who, "teszt");
  assert.equal(v.deks.get(beteg), null);
  assert.equal(v.nyil.egyezes({ taj: TAJ }).fajta, "nincs");

  const w = vilag();
  const x = (await w.felvesz("anna", ALAP)).body.eset as string;
  await w.felvesz("anna", { ...ALAP, hely: "hely.agy.szsz2", dontes: "ugyanaz" });
  await betegTorles(w.k, x, w.ki("dora").who, "teszt");
  assert.notEqual(w.deks.get(w.nyil.eset(x)!.beteg), null);
});

test("a nyilvántartás fájlja túléli az újraindítást, sérülten viszont nem indul üresen", () => {
  const dir = mkdtempSync(join(tmpdir(), "ogdoc-nyil-"));
  try {
    const path = join(dir, "nyilvantartas.json");
    const uj = () => new Nyilvantartas(new FajlNyilvantartas(path), helyek, Buffer.alloc(32, 7));
    const n = uj();
    n.rogzit({ tipus: "A01", eset: "e", beteg: "b", hova: ALAP.hely, mikor: "2026-12-25T10:00:00.000Z", elrendelte: "x", rogzitette: "x" });
    n.azonositokRogzit("b", { nev: "Teszt Elek", taj: TAJ });
    assert.equal(uj().eset("e")!.hely, ALAP.hely);
    assert.equal(uj().egyezes({ taj: TAJ }).fajta, "taj");
    assert.ok(!readFileSync(path, "utf8").includes(TAJ));
    writeFileSync(path, "{\"format\":1,");
    assert.throws(uj);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
