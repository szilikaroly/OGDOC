/**
 * A TERHESSÉGI KOR FORRÁSA ÉS A DATÁLÁSI KÉRDÉSEK.
 *
 * A sorrend számítása aláírásra vár. Az éles viselkedést zárt kapuval nézzük;
 * azt, amit az aláírás bekapcsol, ideiglenesen kinyitott kapuval.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadRegistry } from "../core/load.ts";
import { recompute, setValue, usable } from "../core/derive/engine.ts";
import { CALC_BY_ID } from "../core/calc/defs.ts";
import { runCalc } from "../core/calc/run.ts";
import { recommendations } from "../core/ui/output.ts";
import { datalasKerdesek, loadDatalasSzabalyok, validateDatalasSzabalyok } from "../core/datalas/kerdesek.ts";
import type { CaseState } from "../core/types.ts";

const GYOKER = join(dirname(fileURLToPath(import.meta.url)), "..", "registry");
const REG = loadRegistry(join(GYOKER, "variables"));
const SZ = loadDatalasSzabalyok(join(GYOKER, "datalas", "szabalyok.json"));
const MOST = "2026-09-10T08:00:00.000Z";

type Adat = [string, unknown, string?];
function eset(...adatok: Adat[]): CaseState {
  let s: CaseState = { ctx: { now: MOST, encounter: "ambulatory" }, values: {} } as CaseState;
  for (const [id, v, t] of adatok) s = setValue(REG, s, id, v as never, t ? { t } : undefined);
  return recompute(REG, s);
}
const TERHES: Adat = ["ctx.pregnant", "pos"];
const kerdesek = (s: CaseState) => datalasKerdesek(REG, SZ, s).map((k) => k.id.slice("datalas:".length));

/** Úgy futtat, mintha a megnevezett kalkulátorokat aláírták volna. */
function alairva<T>(ids: string[], f: () => T): T {
  const cs = ids.map((id) => CALC_BY_ID.get(id)! as { verified: boolean });
  const elotte = cs.map((c) => c.verified);
  cs.forEach((c) => { c.verified = true; });
  try { return f(); } finally { cs.forEach((c, i) => { c.verified = elotte[i]; }); }
}
const SORREND = ["calc.datalas.forras", "calc.datalas.kezdet", "calc.ga.crl.ig21"];

const LMP: Adat = ["ctx.lmp", "2026-06-04"];                       // 14 hét 0 nap
const IVF: Adat[] = [["ctx.ivfTransferDate", "2026-06-20"], ["ctx.ivfEmbryoAge", 5]];
const CRL: Adat[] = [["us.crl.first", 45], ["us.crl.first.date", "2026-08-20"]];

/* ── ZÁRT KAPU: a mai viselkedés ─────────────────────────────────────── */

test("aláírásig a kor az utolsó menstruációból jön, és ezt a rendszer ki is mondja", () => {
  const s = eset(TERHES, LMP, ...IVF, ...CRL);
  assert.equal(usable(REG, s, "ctx.gaStart"), "2026-06-04");
  assert.equal(usable(REG, s, "ctx.gaSource"), null, "jóvá nem hagyott számítás nem nevez meg forrást");
  assert.equal(usable(REG, s, "ctx.edd"), "2027-03-11");
  assert.ok(kerdesek(s).includes("sorrend-zarva"));
});

test("a sorrend és a CRL-képlet aláírás nélkül nem ad eredményt", () => {
  const s = eset(TERHES, LMP, ...IVF, ...CRL);
  for (const id of SORREND) assert.equal(runCalc(REG, s, id).status, "insufficient", id);
});

/* ── ALÁÍRÁS UTÁN: a sorrend ─────────────────────────────────────────── */

const forrasa = (...a: Adat[]) => alairva(SORREND, () => {
  const s = eset(TERHES, ...a);
  return [usable(REG, s, "ctx.gaSource"), usable(REG, s, "ctx.gaStart"), usable(REG, s, "ctx.edd")];
});

test("IVF-transzfer → korai CRL → utolsó menstruáció", () => {
  assert.equal(forrasa(LMP, ...CRL, ...IVF)[0], "ivf.transfer");
  assert.equal(forrasa(LMP, ...CRL)[0], "crl");
  assert.equal(forrasa(LMP)[0], "lmp");
  assert.deepEqual(forrasa(), [null, null, null]);
});

test("az ACOG 700 IVF-példái: 5 napos embrió +261, 3 napos +263 nap", () => {
  const edd = (kor: number) => (Date.parse(String(forrasa(["ctx.ivfTransferDate", "2026-06-20"], ["ctx.ivfEmbryoAge", kor])[2]))
    - Date.parse("2026-06-20")) / 86_400_000;
  assert.equal(edd(5), 261);
  assert.equal(edd(3), 263);
});

test("a CRL a vizsgálat NAPJÁN érvényes kort adja, és onnan telik az idő", () => {
  // 45 mm = 78 nap; 2026-08-20 mínusz 78 nap.
  assert.equal(forrasa(LMP, ...CRL)[1], "2026-06-03");
});

test("hiányos vagy tartományon kívüli forrás nem datál, a következő jön", () => {
  assert.equal(forrasa(LMP, ["us.crl.first", 45])[0], "lmp", "nap nélkül");
  assert.equal(forrasa(LMP, ["us.crl.first", 86], ["us.crl.first.date", "2026-08-20"])[0], "lmp", "84 mm fölött");
  assert.equal(forrasa(LMP, ["us.crl.first", 10], ["us.crl.first.date", "2026-08-20"])[0], "lmp", "15 mm alatt");
  assert.equal(forrasa(LMP, ["ctx.ivfTransferDate", "2026-06-20"])[0], "lmp", "embriókor nélkül");
});

test("a forrás felirata az értékkészletből jön, nem a kód vagy a sorszám", () => {
  const r = alairva(SORREND, () => runCalc(REG, eset(LMP), "calc.datalas.forras"));
  assert.equal(r.status === "ok" && r.display, "Utolsó menstruáció");
  assert.equal(r.status === "ok" && r.stored, "lmp");
});

/* ── A KÉRDÉSEK ──────────────────────────────────────────────────────── */

test("44 hétnél régebbi utolsó menstruációra terhesnél rákérdez, túlhordásnál nem", () => {
  assert.deepEqual(kerdesek(eset(TERHES, ["ctx.lmp", "1950-01-01"])), ["regi-menstruacio"]);
  assert.deepEqual(kerdesek(eset(TERHES, ["ctx.lmp", "2025-11-06"])), [], "pontosan 44 hét");
  assert.deepEqual(kerdesek(eset(TERHES, ["ctx.lmp", "2025-11-05"])), ["regi-menstruacio"]);
  assert.deepEqual(kerdesek(eset(["ctx.pregnant", "neg"], ["ctx.lmp", "1950-01-01"])), []);
});

test("hiányos pontosabb forrásra rákérdez", () => {
  assert.deepEqual(kerdesek(eset(TERHES, LMP, ["ctx.conception", "ivf"])), ["transzfer"]);
  assert.deepEqual(kerdesek(eset(TERHES, LMP, ["ctx.ivfEmbryoAge", 5])), ["transzfer"]);
  assert.deepEqual(kerdesek(eset(TERHES, LMP, ["us.crl.first", 45])), ["crl-napja"]);
});

/** 45 mm = 78 nap a CRL napján; a menstruációs kor akkor `kor` nap. */
const crlEltres = (kor: number) => alairva(SORREND, () => {
  const lmp = new Date(Date.parse("2026-08-20") - kor * 86_400_000).toISOString().slice(0, 10);
  return datalasKerdesek(REG, SZ, eset(TERHES, ["ctx.lmp", lmp], ...CRL));
});

test("a CRL és az utolsó menstruáció eltérése 7 napig nem kérdés, 8-nál igen", () => {
  assert.deepEqual(crlEltres(78 + 7), []);
  assert.deepEqual(crlEltres(78 - 7), []);
  const [k] = crlEltres(78 + 8);
  assert.equal(k.id, "datalas:crl-elteres");
  assert.match(k.miert, /11 hét 1 nap.*12 hét 2 nap.*8 nap/);
  assert.equal(k.alairatlan, true, "a küszöb aláíratlan javaslat");
});

test("8 hét 6 napig a szigorúbb, 5 napos határ él", () => {
  // 20 mm = 62 nap.
  const f = (kor: number) => alairva(SORREND, () => {
    const lmp = new Date(Date.parse("2026-08-20") - kor * 86_400_000).toISOString().slice(0, 10);
    return kerdesek(eset(TERHES, ["ctx.lmp", lmp], ["us.crl.first", 20], ["us.crl.first.date", "2026-08-20"]));
  });
  assert.deepEqual(f(57), []);
  assert.deepEqual(f(56), ["crl-elteres"]);
});

test("a késői méret eltérése kérdés, de a kort nem írja át", () => {
  const nap = "2026-09-09T08:00:00.000Z";
  const adat: Adat[] = [TERHES, ["ctx.lmp", "2026-03-01"], ["us.hc", 200, nap], ["us.fl", 35, nap]];
  assert.deepEqual(kerdesek(eset(...adat)), [], "a képlete aláírásáig hallgat");
  alairva([...SORREND, "calc.ga.hcfl.ig21"], () => {
    const s = eset(...adat);
    assert.deepEqual(kerdesek(s), ["biometria-elteres"]);
    assert.equal(usable(REG, s, "ctx.gaStart"), "2026-03-01");
  });
});

test("a küszöbök szerkezete hibátlan, és aláírást kézzel nem fogad el", () => {
  assert.deepEqual(validateDatalasSzabalyok(SZ).filter((i) => i.severity === "error"), []);
  const irt = structuredClone(SZ) as unknown as { elteres: { alairas: unknown } };
  irt.elteres.alairas = { ki: "X" };
  assert.ok(validateDatalasSzabalyok(irt as never).some((i) => i.severity === "error"));
});

/* ── MAGAS VÉRNYOMÁS FEJFÁJÁSSAL ÉS LÁTÁSZAVARRAL ────────────────────── */

const teendok = (...a: Adat[]) => recommendations(REG, eset(...a)).map((r) => `${r.urgency}: ${r.text}`);
const VERNYOMAS: Adat[] = [["vitals.bp.systolic", 158], ["vitals.bp.diastolic", 98], ["status.internal.edema", "abn"]];
const AZONNAL = "urgent: Azonnali orvosi vizsgálat: magas vérnyomás fejfájással és látászavarral";
const KESOBB = "soon: Vérnyomás-ellenőrzés 48 órán belül";

test("158/98 fejfájással és látászavarral azonnali vizsgálat, és nincs mellette 48 órás ellenőrzés", () => {
  const t = teendok(TERHES, ...VERNYOMAS, ["compl.active", ["compl.neuro.headache.visual"]]);
  assert.equal(t[0], AZONNAL);
  assert.ok(!t.includes(KESOBB));
  assert.ok(teendok(TERHES, ...VERNYOMAS, ["compl.active", ["compl.gen.headache", "compl.gen.visualDisturbance"]]).includes(AZONNAL));
  assert.ok(teendok(["ctx.pathway", "postpartum"], ...VERNYOMAS, ["compl.active", ["compl.neuro.headache.visual"]]).includes(AZONNAL));
});

test("tünet vagy magas vérnyomás nélkül marad a 48 órás ellenőrzés", () => {
  assert.ok(teendok(TERHES, ...VERNYOMAS).includes(KESOBB));
  const t = teendok(TERHES, ["vitals.bp.systolic", 118], ["vitals.bp.diastolic", 76],
    ["status.internal.edema", "abn"], ["compl.active", ["compl.neuro.headache.visual"]]);
  assert.ok(t.includes(KESOBB) && !t.includes(AZONNAL));
});

/* ── PONTSZÁMOK ──────────────────────────────────────────────────────── */

test("a terhességi DIC fibrinogénsávjai a közlemény 3. táblázata szerint", () => {
  const f = (fib: number) => CALC_BY_ID.get("calc.isth.dic.pregnancy")!.fn(200, fib, 1);
  assert.deepEqual([4.6, 4.5, 4, 3.9, 3, 2.9, 2, 1].map(f), [0, 1, 1, 6, 6, 25, 25, 25]);
});

test("a Ferriman–Gallwey tájékonként 4 pontig, összesen 36-ig ad", () => {
  const tajak = CALC_BY_ID.get("calc.ferrimanGallwey")!.inputs.map((i) => i.id);
  for (const id of tajak) assert.deepEqual(REG.get(id)!.valueSet!.map((o) => o.code), [0, 1, 2, 3, 4], id);
  const r = runCalc(REG, eset(...tajak.map((id) => [id, 4] as Adat)), "calc.ferrimanGallwey");
  assert.equal(r.status === "ok" && r.value, 36);
});
