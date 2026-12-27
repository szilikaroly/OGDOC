import { test } from "node:test";
import assert from "node:assert/strict";
import { loadRegistry } from "../core/load.ts";
import { recompute, resolve, setValue } from "../core/derive/engine.ts";
import type { CaseState, Provenance } from "../core/types.ts";
import { idosorok, idosoros } from "../core/idosor/idosor.ts";
import {
  ellentmondoEredmenyek, loadDeltaKeszlet, validateDeltaKeszlet,
} from "../core/idosor/delta.ts";
import { meresiGyanuk } from "../core/idosor/gyanu.ts";
import { meresIdeje, write } from "../web/api.ts";

const reg = loadRegistry("registry/variables");
const delta = loadDeltaKeszlet("registry/labor/delta-check.json");
const MOST = "2026-06-30T12:00:00.000Z";
const ures = (): CaseState => ({
  ctx: { encounter: "ambulatory", now: MOST }, values: {}, errors: [],
} as CaseState);
type Iras = [id: string, value: unknown, t?: string, provenance?: Provenance];
const eset = (...irasok: Iras[]) => recompute(reg, irasok.reduce(
  (s, [id, v, t, provenance]) => setValue(reg, s, id, v, { t, provenance }), ures()));
const sor = (s: CaseState, id: string) => idosorok(reg, s, delta).find((x) => x.id === id);

test("egyetlen mérésből nincs idősor", () => {
  assert.equal(sor(eset(["lab.hgb", 120, "2026-06-01T08:00:00Z"]), "lab.hgb"), undefined);
});

test("a pontok a mérés ideje szerint állnak, nem a rögzítés sorrendjében", () => {
  const s = sor(eset(["lab.hgb", 110, "2026-06-03T08:00:00Z"], ["lab.hgb", 120, "2026-06-01T08:00:00Z"]), "lab.hgb");
  assert.deepEqual(s!.pontok.map((p) => p.value), [120, 110]);
});

test("azonos időpontra írt érték javít, és a beteg értéke nem írja felül a klinikusét", () => {
  const t = "2026-06-02T08:00:00Z";
  const s = sor(eset(["vitals.pulse", 80, "2026-06-01T08:00:00Z"], ["vitals.pulse", 180, t],
    ["vitals.pulse", 88, t]), "vitals.pulse");
  assert.deepEqual(s!.pontok.map((p) => p.value), [80, 88]);
  const k = eset(["vitals.pulse", 80, "2026-06-01T08:00:00Z"], ["vitals.pulse", 88, t], ["vitals.pulse", 99, t, "patient"]);
  assert.deepEqual(sor(k, "vitals.pulse")!.pontok.map((p) => p.value), [80, 88]);
});

test("a harmadik egymást követő emelkedő érték már pálya, a második még nem", () => {
  const bp = (...x: number[]) => sor(eset(...x.map((v, i): Iras =>
    ["vitals.bp.systolic", v, `2026-06-0${i + 1}T08:00:00Z`])), "vitals.bp.systolic")!.palya;
  assert.equal(bp(130, 140), null);
  assert.deepEqual(bp(130, 140, 150), { irany: "emelkedo", db: 3 });
  assert.deepEqual(bp(150, 130, 140, 150), { irany: "emelkedo", db: 3 });
  assert.equal(bp(130, 140, 140), null);
  assert.deepEqual(bp(150, 140, 130), { irany: "csokkeno", db: 3 });
});

test("a sáv a mérés idejének trimeszteréé, nem a mostanié", () => {
  const s = sor(eset(["ctx.pregnant", "pos"], ["ctx.lmp", "2025-11-15"],
    ["lab.hgb", 120, "2026-01-20T08:00:00Z"], ["lab.hgb", 110, "2026-06-25T08:00:00Z"]), "lab.hgb");
  assert.deepEqual(s!.pontok.map((p) => p.sav?.kontextus), ["pregnancy.t1", "pregnancy.t3"]);
});

test("a fogantatás előtti és az ismeretlen helyzetű mérés mögött nincs sáv", () => {
  const s = sor(eset(["ctx.pregnant", "pos"], ["ctx.lmp", "2026-05-01"],
    ["lab.hgb", 130, "2026-01-20T08:00:00Z"], ["lab.hgb", 125, "2026-06-25T08:00:00Z"]), "lab.hgb");
  assert.equal(s!.pontok[0].sav, null);
  assert.equal(s!.pontok[1].sav?.kontextus, "pregnancy.t1");
  const nem = sor(eset(["lab.hgb", 130, "2026-06-20T08:00:00Z"], ["lab.hgb", 125, "2026-06-25T08:00:00Z"]), "lab.hgb");
  assert.ok(nem!.pontok.every((p) => p.sav === null));
});

test("a szülés utáni „nem terhes” nem írja át a szülés előtti lelet sávját", () => {
  const s = sor(eset(["ctx.pregnant", "pos", "2026-01-10T08:00:00Z"], ["ctx.lmp", "2025-09-20", "2026-01-10T08:00:00Z"],
    ["ctx.pregnant", "neg", "2026-06-28T08:00:00Z"], ["nb.birth.at", "2026-06-27T08:00:00Z", "2026-06-28T08:00:00Z"],
    ["lab.hgb", 118, "2026-06-20T08:00:00Z"], ["lab.hgb", 116, "2026-06-28T09:00:00Z"]), "lab.hgb");
  assert.equal(s!.pontok[0].sav?.kontextus, "pregnancy.t3");
  assert.notEqual(s!.pontok[1].sav?.kontextus, "nonpregnant");
  assert.equal(s!.delta?.allapot, "nemHasonlithato");
  const csakNeg = sor(eset(["ctx.pregnant", "neg", "2026-06-28T08:00:00Z"],
    ["lab.hgb", 118, "2026-06-20T08:00:00Z"], ["lab.hgb", 116, "2026-06-28T09:00:00Z"]), "lab.hgb");
  assert.deepEqual(csakNeg!.pontok.map((p) => p.sav?.kontextus ?? null), [null, "nonpregnant"]);
});

test("delta-check: a határon belül, pontosan rajta és kívül", () => {
  const d = (a: number, b: number, t = "2026-06-29T08:00:00Z") =>
    sor(eset(["lab.hgb", a, "2026-06-28T08:00:00Z"], ["lab.hgb", b, t]), "lab.hgb")!.delta!;
  assert.equal(d(100, 90).allapot, "belul");
  assert.equal(d(100, 89).allapot, "kivul");
  assert.equal(d(100, 110).allapot, "belul");
  assert.equal(d(100, 111).allapot, "kivul");
  assert.equal(d(100, 81).alairatlan, true);
});

test("delta-határ csoportonként: rutin 10%, speciális 20%, a vitálisoké egyedi, a szűkebb közölt marad", () => {
  const d = (id: string, a: number, b: number) => sor(eset([id, a, "2026-06-28T08:00:00Z"],
    [id, b, "2026-06-29T08:00:00Z"]), id)!.delta!;
  // [mező, előző, pontosan a határon, épp azon túl]
  for (const [id, elozo, hataron, tul] of [["vitals.pulse", 100, 114, 115], ["vitals.pulse", 100, 86, 85],
    ["vitals.bp.systolic", 100, 119, 120], ["vitals.bp.diastolic", 100, 126, 127],
    ["vitals.rr", 25, 34, 35]] as const) {
    assert.equal(d(id, elozo, hataron).allapot, "belul", id);
    assert.equal(d(id, elozo, tul).allapot, "kivul", id);
  }
  // Fix lépés: a határ elérése már jelez.
  for (const [id, elozo, alatta, eleri] of [["vitals.temp", 37, 37.9, 38], ["vitals.temp", 38.1, 37.2, 37.1],
    ["vitals.spo2", 98, 96, 95], ["vitals.spo2", 92, 94, 95]] as const) {
    assert.equal(d(id, elozo, alatta).allapot, "belul", id);
    assert.equal(d(id, elozo, eleri).allapot, "kivul", id);
  }
  assert.equal(d("vitals.temp", 37, 38.2).egyseg, "Cel");
  assert.equal(d("vitals.temp", 37, 38.2).valtozas!.toFixed(1), "1.2");
  assert.equal(d("lab.k", 4, 4.4).allapot, "belul", "pontosan 10%, kerekítési hibával együtt is");
  assert.equal(d("lab.ferritin", 50, 60).allapot, "belul");
  assert.equal(d("lab.ferritin", 50, 61).allapot, "kivul");
  // A 10% a nátriumnál lazítás volna: a 140 → 133 korábban is jelzett.
  assert.deepEqual(d("lab.na", 140, 133).hatar, [-4, 4]);
  assert.equal(d("lab.na", 140, 133).allapot, "kivul");
  assert.ok(d("lab.na", 140, 133).forras);
  assert.equal(d("lab.k", 4, 5).forras, null);
});

test("hét napnál régebbi előzményhez nem hasonlít, és ezt kimondja", () => {
  const s = eset(["lab.hgb", 130, "2026-06-01T08:00:00Z"], ["lab.hgb", 70, "2026-06-20T08:00:00Z"]);
  assert.equal(sor(s, "lab.hgb")!.delta!.allapot, "nemHasonlithato");
});

test("a két mérés közti szülés megjelenik a jelzésen", () => {
  const s = eset(["nb.birth.at", "2026-06-28T20:00:00Z"],
    ["lab.hgb", 120, "2026-06-28T08:00:00Z"], ["lab.hgb", 85, "2026-06-29T08:00:00Z"]);
  const d = sor(s, "lab.hgb")!.delta!;
  assert.equal(d.allapot, "kivul");
  assert.equal(d.szulesKozben, true);
});

test("határ nélküli mérésnél nincs delta, és a delta-jelzéses sor kerül előre", () => {
  const s = eset(["vitals.pain", 2, "2026-06-28T08:00:00Z"], ["vitals.pain", 5, "2026-06-29T08:00:00Z"],
    ["lab.k", 4, "2026-06-28T08:00:00Z"], ["lab.k", 6, "2026-06-29T08:00:00Z"]);
  assert.equal(sor(s, "vitals.pain")!.delta, null);
  assert.equal(idosorok(reg, s, delta)[0].id, "lab.k");
});

test("eltérő mértékegységű érték kimarad, és a kihagyás látszik", () => {
  const s = eset(["lab.hgb", 120, "2026-06-27T08:00:00Z"], ["lab.hgb", 118, "2026-06-28T08:00:00Z"]);
  s.values["lab.hgb"].push({ ...s.values["lab.hgb"][0], value: 12, unit: "g/dL", t: "2026-06-29T08:00:00Z" });
  assert.equal(sor(s, "lab.hgb")!.kihagyva, 1);
  assert.equal(sor(s, "lab.hgb")!.pontok.length, 2);
});

test("két különböző vércsoport ellentmondás; ugyanarra az időpontra írt javítás nem", () => {
  const id = "lab.bloodGroup.abo", t1 = "2026-06-01T08:00:00Z", t2 = "2026-06-02T08:00:00Z";
  const e = ellentmondoEredmenyek(reg, eset([id, "A", t1], [id, "0", t2]), delta);
  assert.deepEqual(e[0].eredmenyek.map((x) => x.ertek), ["A", "0"]);
  assert.equal(ellentmondoEredmenyek(reg, eset([id, "A", t1], [id, "A", t2]), delta).length, 0);
  assert.equal(ellentmondoEredmenyek(reg, eset([id, "A", t1], [id, "0", t1]), delta).length, 0);
});

test("a mérés ideje: jövő, értelmezhetetlen és nem sorozatos mező elutasítva", () => {
  assert.equal(meresIdeje(reg, "lab.hgb", null, MOST), undefined);
  assert.equal(meresIdeje(reg, "lab.hgb", "2026-06-01T10:00:00+02:00", MOST), "2026-06-01T08:00:00.000Z");
  assert.throws(() => meresIdeje(reg, "lab.hgb", "2027-01-01T00:00:00Z", MOST), /jövőben/);
  assert.throws(() => meresIdeje(reg, "lab.hgb", "tegnap", MOST), /Értelmezhetetlen/);
  assert.throws(() => meresIdeje(reg, "lab.hgb", "0026-06-01T00:00:00Z", MOST), /1900/);
  assert.throws(() => meresIdeje(reg, "ctx.pregnant", "2026-06-01T00:00:00Z", MOST), /sorozat/);
});

test("a visszamenőleges érték nem írja felül a legfrissebbet", () => {
  const s = eset(["lab.hgb", 110, "2026-06-29T08:00:00Z"]);
  const r = write(reg, s, { id: "lab.hgb", value: 130, t: "2026-06-01T08:00:00Z" });
  assert.equal(r.ok, true);
  assert.equal(r.view!.values.find((v) => v.id === "lab.hgb")!.value, 110);
  assert.equal(r.view!.idosorok.find((x) => x.id === "lab.hgb")!.pontok.length, 2);
});

test("a határkészlet érvényes, aláíratlan, és kézzel nem írható alá", () => {
  const g = validateDeltaKeszlet(delta, reg);
  assert.deepEqual(g.filter((x) => x.severity === "error"), []);
  assert.equal(g.length, 1);
  assert.ok(delta.hatarok.every((h) => idosoros(reg.get(h.valtozo)!)));
  const rossz = { ...delta, alairas: "Dr. X" as never,
    hatarok: [...delta.hatarok.filter((h) => h.valtozo !== "lab.k" && h.valtozo !== "lab.mg"),
      { valtozo: "lab.nincs", csoport: "rutin" as const },
      { valtozo: "lab.k", csoport: "rutin" as const, kozolt: [5, 1] as [number, number] }] };
  assert.deepEqual(validateDeltaKeszlet(rossz, reg).filter((x) => x.severity === "error").map((x) => x.id).sort(),
    ["deltacheck", "lab.k", "lab.mg", "lab.nincs"]);
});

/* ── Mérési hiba gyanúja ─────────────────────────────────────────────── */

const gyanu = (s: CaseState, id: string) =>
  meresiGyanuk(reg, s, idosorok(reg, s, delta)).find((x) => x.id === id)?.okok.map((o) => o.ok) ?? [];

test("a hirtelen laborugrás és a szokatlan érték gyanús, de a vezető adat marad", () => {
  const s = eset(["lab.plt", 210, "2026-06-28T08:00:00Z"], ["lab.plt", 48, "2026-06-30T08:00:00Z", "imported"]);
  assert.deepEqual(gyanu(s, "lab.plt"), ["ugras"]);
  assert.equal(resolve(reg, s, "lab.plt").value, 48);
  assert.deepEqual(gyanu(eset(["vitals.spo2", 80]), "vitals.spo2"), ["szokatlan"]);
  assert.deepEqual(gyanu(eset(["vitals.spo2", 98]), "vitals.spo2"), []);
});

test("azonos időpontban az eltérő, később érkezett érték gyanú — a klinikus javítása nem", () => {
  const t = "2026-06-30T08:00:00Z";
  assert.deepEqual(gyanu(eset(["vitals.bp.systolic", 118, t], ["vitals.bp.systolic", 172, t, "device"]),
    "vitals.bp.systolic"), ["azonosIdo"]);
  assert.deepEqual(gyanu(eset(["vitals.bp.systolic", 172, t, "device"], ["vitals.bp.systolic", 118, t]),
    "vitals.bp.systolic"), []);
});
