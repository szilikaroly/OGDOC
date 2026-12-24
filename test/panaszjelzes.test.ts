/**
 * Panaszpárok, időablakok, tagadott panasz — és az EESZT-rizikókód javaslata.
 *
 * A közös állítás: a HIÁNYZÓ ADAT NEM „NEM”. Ami nem dönthető el, az
 * eldönthetetlenként látszik, és ami nem áll fenn, attól az egyedi vörös
 * zászló még megmarad.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import { loadRegistry } from "../core/load.ts";
import { loadComplaints } from "../core/complaints/registry.ts";
import {
  loadPanaszSzabalyok, panaszAllapot, panaszJelzesek, validatePanaszSzabalyok,
} from "../core/complaints/jelzesek.ts";
import { recompute, setValue, suggestPrefills } from "../core/derive/engine.ts";
import { buildFormSpec } from "../core/ui/formspec.ts";
import { caseView, write } from "../web/api.ts";
import type { CaseState } from "../core/types.ts";

const GYOKER = join(dirname(fileURLToPath(import.meta.url)), "..", "registry");
const REG = loadRegistry(join(GYOKER, "variables"));
const DICT = loadComplaints(join(GYOKER, "complaints"));
const SZ = loadPanaszSzabalyok(join(GYOKER, "panaszjelzes", "szabalyok.json"));

const MOST = "2026-09-01T12:00:00Z";
const oraja = (h: number) => new Date(Date.parse(MOST) - h * 3_600_000).toISOString();

function eset(ertekek: Record<string, unknown>, kezdet: Record<string, string> = {}): CaseState {
  let st: CaseState = { ctx: { encounter: "ambulatory", now: MOST }, values: {}, errors: [] };
  for (const [id, v] of Object.entries(ertekek)) st = setValue(REG, st, id, v);
  for (const [scope, v] of Object.entries(kezdet)) {
    st = setValue(REG, st, "compl.q.onset", v, { scope });
  }
  return recompute(REG, st);
}
const jelzes = (st: CaseState, id: string) =>
  panaszJelzesek(REG, DICT, SZ, st).find((j) => j.id === id);

/** 30. hét körül. */
const TERHES = { "ctx.pregnant": "pos", "ctx.lmp": "2026-02-03" };
const FEJ = "compl.gen.headache", LATAS = "compl.gen.visualDisturbance";
const EPI = "compl.pain.epigastric", MELLKAS = "compl.gen.chestPain";

/* ── 1. Panaszpárok ──────────────────────────────────────────────────── */

test("fejfájás ÉS látászavar terhesben: a pár fennáll", () => {
  const j = jelzes(eset({ ...TERHES, "compl.active": [FEJ, LATAS] }), "par.praeeclampsia");
  assert.equal(j?.allapot, "fennall");
  assert.equal(j?.alairatlan, true, "az aláíratlan szabály jelölve jön");
});

test("az összevont „fejfájás látászavarral” tétel önmagában is a pár", () => {
  const j = jelzes(eset({ ...TERHES, "compl.active": ["compl.neuro.headache.visual"] }),
    "par.praeeclampsia");
  assert.equal(j?.allapot, "fennall");
});

test("a pár gyermekágyban is szól, nem terhes betegnél nem", () => {
  const ketto = { "compl.active": [FEJ, LATAS], "ctx.pregnant": "neg" };
  assert.equal(jelzes(eset({ ...ketto, "ctx.pathway": "postpartum" }), "par.praeeclampsia")?.allapot,
    "fennall");
  assert.equal(jelzes(eset({ ...ketto, "ctx.pathway": "gynecology" }), "par.praeeclampsia"), undefined);
});

test("HIÁNYZÓ GESZTÁCIÓS KORNÁL a pár eldönthetetlen, nem csendes", () => {
  const j = jelzes(eset({ "ctx.pregnant": "pos", "ctx.pathway": "prenatal", "compl.active": [FEJ, LATAS] }),
    "par.praeeclampsia");
  assert.equal(j?.allapot, "nemEldontheto");
  assert.match(j!.miert, /Gesztációs kor/);
});

/* ── 2. Tagadott vagy nem kérdezett ──────────────────────────────────── */

test("a tagadott és a nem kérdezett panasz KÉT KÜLÖN állapot", () => {
  const st = eset({ "compl.active": [FEJ], "compl.denied": [LATAS] });
  assert.equal(panaszAllapot(REG, st, FEJ), "fennall");
  assert.equal(panaszAllapot(REG, st, LATAS), "tagadott");
  assert.equal(panaszAllapot(REG, st, EPI), "nemKerdezett");
});

test("ha a párja nincs megkérdezve, a rendszer megmondja, mit kell kérdezni", () => {
  const j = jelzes(eset({ ...TERHES, "compl.active": [FEJ] }), "par.praeeclampsia");
  assert.equal(j?.allapot, "kerdezendo");
  assert.equal(j?.teendo, undefined, "kérdéshez nem jár teendő");
  assert.match(j!.miert, /látászavar, epigasztriális fájdalom: még nem kérdezték meg/);
});

test("ha minden párját tagadta, nincs több kérdés", () => {
  const st = eset({ ...TERHES, "compl.active": [FEJ], "compl.denied": [LATAS, EPI] });
  assert.equal(jelzes(st, "par.praeeclampsia"), undefined);
});

test("RÉSZLEGES tagadás nem zárja le a csoportot", () => {
  // A bal oldali fájdalom tagadása a jobb oldaliról nem mond semmit.
  const alap = { "ctx.pregnant": "pos", "ctx.lmp": "2026-07-08",
    "compl.active": ["compl.bleeding.vaginal"] };
  const syncope = ["compl.gen.syncope", "compl.obs.dizziness"];
  const resz = eset({ ...alap, "compl.denied": ["compl.pain.abdomen.llq", ...syncope] });
  assert.equal(jelzes(resz, "par.ectopia")?.allapot, "kerdezendo");
});

test("aktív ÉS tagadott: ellentmondás, és addig fennállónak számít", () => {
  const st = eset({ ...TERHES, "compl.active": [FEJ, LATAS], "compl.denied": [LATAS] });
  assert.equal(panaszAllapot(REG, st, LATAS), "ellentmondas");
  assert.ok(jelzes(st, `ellentmondas:${LATAS}`));
  assert.equal(jelzes(st, "par.praeeclampsia")?.allapot, "fennall");
});

/* ── 3. Időablak ─────────────────────────────────────────────────────── */

test("a húsz perce és a három napja tartó mellkasi fájdalom KÉT KÜLÖN sürgősség", () => {
  const friss = eset({ "compl.active": [MELLKAS] }, { [MELLKAS]: oraja(1 / 3) });
  const regi = eset({ "compl.active": [MELLKAS] }, { [MELLKAS]: oraja(72) });
  assert.equal(jelzes(friss, "ido.mellkas12")?.allapot, "fennall");
  assert.equal(jelzes(regi, "ido.mellkas12"), undefined);
  // Az ablakon kívüli kezdet NEM veszi el az egyedi vörös zászlót.
  assert.equal(jelzes(regi, `panasz:${MELLKAS}`)?.allapot, "fennall");
});

test("az ablak határai: 12 óra még belül van, 18 óra még nem elhúzódó", () => {
  const VIZ = "compl.obs.fluidLeak";
  const mellkas = (h: number) => jelzes(eset({ "compl.active": [MELLKAS] }, { [MELLKAS]: oraja(h) }), "ido.mellkas12");
  const viz = (h: number) => jelzes(eset({ ...TERHES, "compl.active": [VIZ] }, { [VIZ]: oraja(h) }), "ido.burok18");
  assert.ok(mellkas(12)); assert.equal(mellkas(12.1), undefined);
  assert.equal(viz(18), undefined); assert.ok(viz(18.1));
});

test("hiányzó vagy jövőbeli kezdetnél az ablak eldönthetetlen", () => {
  assert.equal(jelzes(eset({ "compl.active": [MELLKAS] }), "ido.mellkas12")?.allapot, "nemEldontheto");
  const jovo = eset({ "compl.active": [MELLKAS] }, { [MELLKAS]: oraja(-2) });
  assert.match(jelzes(jovo, "ido.mellkas12")!.miert, /jövőben/);
});

/* ── 4. A „nem tudom” nem „nem” ──────────────────────────────────────── */

test("„nem tudja, terhes-e”: a feltételes vörös zászló eldönthetetlen, nem elutasított", () => {
  const st = eset({ "ctx.pregnant": "unk", "compl.active": [EPI] });
  assert.equal(DICT.redflagState(REG, st, EPI).flag, "unknown");
  assert.equal(jelzes(st, `panasz:${EPI}`)?.allapot, "nemEldontheto");
});

/* ── 5. Integritás ───────────────────────────────────────────────────── */

test("a szabálykészlet hibátlan, és kimondja, hogy aláíratlan", () => {
  const i = validatePanaszSzabalyok(SZ, REG, DICT);
  assert.deepEqual(i.filter((x) => x.severity === "error"), []);
  assert.match(i[0].message, /7\/7 .* aláíratlan/);
});

test("elgépelt panasz, értelmetlen ablak és kézzel beírt aláírás: HIBA", () => {
  const rossz = structuredClone(SZ);
  rossz.parok[0].csoportok[0].barmelyik.push("compl.nincs.ilyen");
  rossz.idoablakok[0].maxOra = null;
  (rossz.parok[1] as { alairas: unknown }).alairas = { nev: "x" };
  const hibak = validatePanaszSzabalyok(rossz, REG, DICT)
    .filter((x) => x.severity === "error").map((x) => x.message).join("\n");
  assert.match(hibak, /ismeretlen panasz/);
  assert.match(hibak, /nincs határa/);
  assert.match(hibak, /kézzel nem írható be/);
});

/* ── 6. EESZT-rizikókód: javaslat, nem adat ──────────────────────────── */

const javaslat = (st: CaseState, id: string) =>
  suggestPrefills(REG, st).find((s) => s.id === id)?.value;

test("a koraszülés egyszer beírva az EESZT-rizikókódot is javasolja — a nemlegest is", () => {
  for (const v of ["pos", "neg"]) {
    const st = eset({ "hx.repro.prevBirth.preterm": v });
    assert.equal(javaslat(st, "hx.eeszt.prevPreterm"), v);
    assert.equal(st.values["hx.eeszt.prevPreterm"], undefined, "elfogadásig nem adat");
  }
});

test("a többes terhesség és a fogamzás módja kódról kódra fordul", () => {
  assert.equal(javaslat(eset({ "ctx.multiple": "mcda" }), "hx.eeszt.multiple"), "pos");
  assert.equal(javaslat(eset({ "ctx.multiple": "no" }), "hx.eeszt.multiple"), "neg");
  assert.equal(javaslat(eset({ "ctx.conception": "icsi" }), "hx.eeszt.assisted"), "pos");
  assert.equal(javaslat(eset({ "ctx.conception": "spontaneous" }), "hx.eeszt.assisted"), "neg");
});

test("amit a forrás nem dönt el, arra NINCS javaslat", () => {
  assert.equal(javaslat(eset({ "ctx.conception": "oi" }), "hx.eeszt.assisted"), undefined);
  // A kábítószer tagadása a dohányzásról és az alkoholról nem mond semmit.
  assert.equal(javaslat(eset({ "hx.life.drugs": "neg" }), "hx.eeszt.substance"), undefined);
});

test("az elfogadott javaslat nem jön vissza, a megváltozott forrás viszont igen", () => {
  let st = eset({ "hx.repro.prevBirth.preterm": "neg" });
  st = setValue(REG, st, "hx.eeszt.prevPreterm", "neg", { provenance: "prefilled" });
  assert.equal(javaslat(st, "hx.eeszt.prevPreterm"), undefined);
  st = setValue(REG, st, "hx.repro.prevBirth.preterm", "pos");
  assert.equal(javaslat(st, "hx.eeszt.prevPreterm"), "pos");
});

test("a prefill feltételének elgépelt kódja építési hiba", () => {
  const reg = loadRegistry(join(GYOKER, "variables"));
  const d = reg.get("hx.eeszt.multiple")!.derivation as { from: Array<{ when?: { value: unknown } }> };
  d.from[0].when!.value = ["dcda", "ikrek"];
  assert.ok(reg.validate().some((i) => i.severity === "error" && /ikrek/.test(i.message)));
});

/* ── 7. A webes réteg ────────────────────────────────────────────────── */

test("a panaszonkénti mező a weben is írható és visszaolvasható", () => {
  const st = eset({ "compl.active": [MELLKAS] });
  const r = write(REG, st, { id: "compl.q.onset", value: oraja(1), scope: MELLKAS });
  assert.equal(r.ok, true, r.error);
  const v = caseView(REG, r.state!, "hu", { dict: DICT, szabalyok: SZ });
  assert.deepEqual(v.scoped, [{ id: "compl.q.onset", scope: MELLKAS, value: oraja(1) }]);
  assert.ok(v.jelzesek.some((j) => j.id === "ido.mellkas12" && j.allapot === "fennall"));
  assert.equal(write(REG, st, { id: "compl.q.onset", value: oraja(1) }).ok, false, "példány nélkül nem");
});

test("a listát váró mező listát kap a felülettől, nem egyetlen kódot", () => {
  const mezok = buildFormSpec(REG).flatMap((s) => s.fields);
  assert.equal(mezok.find((f) => f.id === "compl.denied")?.control, "multi");
  assert.equal(mezok.find((f) => f.id === "compl.q.onset")?.scopedBy?.roster, "compl.active");
});
