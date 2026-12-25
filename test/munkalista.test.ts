import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { loadRegistry } from "../core/load.ts";
import { loadComplaints } from "../core/complaints/registry.ts";
import { loadPanaszSzabalyok } from "../core/complaints/jelzesek.ts";
import { loadDeltaKeszlet } from "../core/idosor/delta.ts";
import { recompute, setValue } from "../core/derive/engine.ts";
import { ProposalStore } from "../core/import/proposals.ts";
import { munkalista, NYUGTA, RENDELT, validateMunkalista } from "../core/munkalista/munkalista.ts";
import { memorySink } from "../core/log/types.ts";
import { MemoryArchive, SecureCaseStore, type Who } from "../core/store/biztonsagos.ts";
import { buildFormSpec } from "../core/ui/formspec.ts";
import type { CaseState, Provenance } from "../core/types.ts";
import { caseView, write } from "../web/api.ts";
import { nyugtaz, readCase, writeValue } from "../web/tarolo-api.ts";

const reg = loadRegistry("registry/variables");
const PANASZ = {
  dict: loadComplaints("registry/complaints"),
  szabalyok: loadPanaszSzabalyok("registry/panaszjelzes/szabalyok.json"),
  delta: loadDeltaKeszlet("registry/labor/delta-check.json"),
};
const MOST = "2026-06-30T12:00:00.000Z";
type Iras = [id: string, value: unknown, t?: string, provenance?: Provenance];
const eset = (...irasok: Iras[]): CaseState => recompute(reg, irasok.reduce(
  (s, [id, v, t, provenance]) => setValue(reg, s, id, v, { t, provenance }),
  { ctx: { encounter: "ambulatory", now: MOST }, values: {}, errors: [] } as CaseState));
const lista = (...i: Iras[]) => caseView(reg, eset(...i), "hu", PANASZ).munkalista;
const N = (nap: number, ora = 8) => `2026-06-${String(nap).padStart(2, "0")}T${String(ora).padStart(2, "0")}:00:00.000Z`;

test("üres esetben üres a munkalista", () => {
  assert.deepEqual(lista(), { nyugtazatlan: [], kintlevo: [], atnezendo: [], nyugtazott: [] });
});

test("a kritikus érték akkor is nyugtára vár, ha az ismételt mérés már rendben van", () => {
  const m = lista(["lab.k", 6.8, N(28)], ["lab.k", 4.5, N(29)]);
  assert.deepEqual(m.nyugtazatlan.map((x) => [x.mezo, x.ertek, x.ota]), [["lab.k", "6,8 mmol/L (> 6)", N(28)]]);
});

test("ugyanarra az időpontra írt javítás után az elírt érték nem vár nyugtára", () => {
  assert.equal(lista(["lab.k", 6.8, N(28)], ["lab.k", 4.8, N(28)]).nyugtazatlan.length, 0);
});

test("a határ pontosan rajta még nem kritikus", () => {
  assert.equal(lista(["lab.k", 6, N(28)], ["lab.k", 3, N(29)]).nyugtazatlan.length, 0);
});

test("a kontextusfüggő határ a mérés idejének helyzetéhez tartozik", () => {
  // 5,8 mmol/L terhesen a határ fölött van, terhességen kívül nem.
  const m = lista(["ctx.pregnant", "neg", N(1)], ["lab.glucose.fasting", 5.8, N(2)],
    ["ctx.pregnant", "pos", N(20)], ["ctx.lmp", "2026-05-05", N(20)], ["lab.glucose.fasting", 5.8, N(25)]);
  assert.deepEqual(m.nyugtazatlan.map((x) => x.ota), [N(25)]);
});

test("vörös zászló: a korát az első megszakítás nélküli említés adja; aláíratlan pár nincs köztük", () => {
  const m = lista(["ctx.pregnant", "pos", N(1)], ["ctx.lmp", "2025-12-01", N(1)],
    ["compl.active", ["compl.gen.visualDisturbance"], N(20)], ["compl.active", [], N(21)],
    ["compl.active", ["compl.gen.visualDisturbance"], N(22)],
    ["compl.active", ["compl.gen.visualDisturbance", "compl.gen.headache"], N(23)]);
  assert.ok(m.nyugtazatlan.every((x) => x.fajta === "vorosZaszlo"));
  assert.equal(m.nyugtazatlan.find((x) => x.kulcs.includes("visualDisturbance"))!.ota, N(22));
});

test("ellentmondó vércsoport nyugtára vár", () => {
  const m = lista(["lab.bloodGroup.abo", "A", N(1)], ["lab.bloodGroup.abo", "0", N(2)]);
  assert.deepEqual(m.nyugtazatlan.map((x) => [x.fajta, x.ertek]), [["ellentmondas", "A → 0"]]);
});

test("a megrendelt vizsgálat a rendelés utáni eredménnyel kerül le", () => {
  const r: Iras = [RENDELT, ["lab.hgb", "histology"], N(20)];
  assert.deepEqual(lista(r).kintlevo.map((x) => x.cim).sort(), ["Hemoglobin", "Szövettan"]);
  assert.equal(lista(r, ["lab.hgb", 120, N(10)]).kintlevo.length, 2, "régi lelet utólagos beírása nem zárja le");
  assert.deepEqual(lista(r, ["lab.hgb", 120, N(21)]).kintlevo.map((x) => x.cim), ["Szövettan"]);
});

test("a kintlévőség kora az első rendeléstől számít, és az újrarendelés új tétel", () => {
  const m = lista([RENDELT, ["lab.hgb"], N(20)], [RENDELT, ["lab.hgb", "lab.plt"], N(22)]);
  assert.deepEqual(m.kintlevo.map((x) => [x.cim, x.ota]), [["Hemoglobin", N(20)], ["Thrombocytaszám", N(22)]]);
  const uj = lista([RENDELT, ["lab.hgb"], N(10)], ["lab.hgb", 120, N(11)], [RENDELT, [], N(12)], [RENDELT, ["lab.hgb"], N(20)]);
  assert.deepEqual(uj.kintlevo.map((x) => x.ota), [N(20)]);
});

test("a „folyamatban” válasz kintlévő, a végleges eredmény lezárja", () => {
  assert.deepEqual(lista(["lab.gbs", "pending", N(20)], ["lab.gbs", "pending", N(22)]).kintlevo.map((x) => x.ota), [N(20)]);
  assert.equal(lista(["lab.gbs", "pending", N(20)], ["lab.gbs", "neg", N(22)]).kintlevo.length, 0);
});

test("a betegtől kapott, meg nem erősített adat átnézendő", () => {
  const m = lista(["vitals.pulse", 80, N(20), "patient"]);
  assert.deepEqual(m.atnezendo.map((x) => [x.fajta, x.mezo]), [["beteg", "vitals.pulse"]]);
  assert.equal(lista(["vitals.pulse", 80, N(20), "patient"], ["vitals.pulse", 80, N(21)]).atnezendo.length, 0);
});

test("a dokumentumból kiolvasott javaslat döntésig a listán van, a legrégebbi elöl", () => {
  const p = new ProposalStore();
  const dok = (id: string, receivedAt: string) => p.addDocument(
    { id, kind: "labReport", title: `Lelet ${id}`, receivedAt, sha256: "x", ocr: true });
  const jav = (id: string, document: string, variable: string) => p.add({ id, document, variable, value: 90, status: "pending",
    span: { from: 0, to: 2, text: "90" }, extractor: { name: "t", version: "1" } });
  dok("uj", N(25)); dok("regi", N(5));
  jav("p1", "uj", "lab.hgb"); jav("p2", "regi", "lab.plt");
  const m = () => munkalista(reg, eset(), { jelzesek: [], ellentmondok: [], importok: p }).atnezendo;
  assert.deepEqual(m().map((x) => x.kulcs), ["import:p2", "import:p1"]);
  p.confirm("p2", "dr. X", MOST);
  assert.deepEqual(m().map((x) => x.kulcs), ["import:p1"]);
});

const ANNA: Who = { actor: "user.anna", roles: ["clinician"] };
function tar() {
  const dek = randomBytes(32);
  return new SecureCaseStore({
    archive: new MemoryArchive(), sink: memorySink(), now: () => MOST,
    keys: { dek: () => ({ dek, key: { keyId: "k", kekId: "kek", state: "active", createdAt: MOST } }) },
    relations: [{ actor: "user.anna", caseId: "e", from: "2026-01-01T00:00:00.000Z", until: null, why: "teszt" }],
  });
}

test("nyugta: név és idő rögzül, túléli az újraolvasást, és az új kritikus érték újra nyugtát kér", async () => {
  const s = tar();
  await writeValue(reg, s, "e", ANNA, { id: "lab.k", value: 6.8, t: N(28) }, "hu", MOST, PANASZ);
  const r = await readCase(reg, s, "e", ANNA, "hu", MOST, PANASZ);
  assert.ok(r.ok);
  const kulcs = r.body.munkalista.nyugtazatlan[0].kulcs;
  const n = await nyugtaz(reg, s, "e", ANNA, kulcs, "dr. Minta Anna", "hu", MOST, PANASZ);
  assert.ok(n.ok);
  assert.equal(n.body.munkalista.nyugtazatlan.length, 0);
  assert.deepEqual(n.body.munkalista.nyugtazott.map((x) => [x.ki, x.mikor]), [["dr. Minta Anna", MOST]]);
  assert.ok(!n.body.values.some((v) => v.id === NYUGTA), "a belső bejegyzés nem mezőérték");
  await writeValue(reg, s, "e", ANNA, { id: "lab.k", value: 6.9, t: N(29) }, "hu", MOST, PANASZ);
  const u = await readCase(reg, s, "e", ANNA, "hu", MOST, PANASZ);
  assert.ok(u.ok);
  assert.deepEqual(u.body.munkalista.nyugtazatlan.map((x) => x.ota), [N(29)]);
});

test("nem létező vagy már átvett tétel nem nyugtázható, és jogosultság nélkül sem", async () => {
  const s = tar();
  const ismeretlen = await nyugtaz(reg, s, "e", ANNA, "kritikus:lab.k@x=9", "A", "hu", MOST, PANASZ);
  assert.equal(ismeretlen.ok, false);
  await writeValue(reg, s, "e", ANNA, { id: "lab.k", value: 6.8, t: N(28) }, "hu", MOST, PANASZ);
  const kulcs = `kritikus:lab.k@${N(28)}=6.8`;
  const idegen = await nyugtaz(reg, s, "e", { actor: "user.idegen", roles: ["clinician"] }, kulcs, "I", "hu", MOST, PANASZ);
  assert.equal(idegen.ok === false && idegen.status, 403);
  assert.equal((await nyugtaz(reg, s, "e", ANNA, kulcs, "A", "hu", MOST, PANASZ)).ok, true);
  assert.equal((await nyugtaz(reg, s, "e", ANNA, kulcs, "A", "hu", MOST, PANASZ)).ok, false);
});

test("a nyugta mezője közvetlenül nem írható, és nincs az űrlapon", async () => {
  assert.equal(write(reg, eset(), { id: NYUGTA, value: "x" }).ok, false);
  assert.equal((await writeValue(reg, tar(), "e", ANNA, { id: NYUGTA, value: "x" }, "hu", MOST)).ok, false);
  assert.ok(!buildFormSpec(reg).flatMap((s) => s.fields).some((f) => f.id === NYUGTA));
});

test("minden sorozatként mért laborérték megrendelhető", () => {
  assert.deepEqual(validateMunkalista(reg), []);
});
