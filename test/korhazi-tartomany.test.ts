/**
 * KÓRHÁZI LABORTARTOMÁNY: melyik reagens tartománya érvényes egy mérésre, mi
 * történik, ha nem dönthető el, és mit utasít el a rögzítés.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { loadRegistry } from "../core/load.ts";
import { loadDeltaKeszlet } from "../core/idosor/delta.ts";
import { loadHelyek } from "../core/fekvo/hely.ts";
import { idosorok } from "../core/idosor/idosor.ts";
import { buildEpicrisis } from "../core/epikrizis/build.ts";
import { recompute, setValue } from "../core/derive/engine.ts";
import { ertekelMeres, meresek } from "../core/ui/meres.ts";
import { helyiTartomanyok, type KorhaziSav, type Tartomany } from "../core/lab/korhazi.ts";
import type { CaseState } from "../core/types.ts";
import { meresIdeje } from "../web/api.ts";
import type { Azonositott } from "../web/auth-api.ts";
import {
  tartomanyJovahagy, tartomanyLista, tartomanyUj, tartomanyVisszavon, type TartomanyKornyezet,
} from "../web/tartomany-api.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "registry");
const reg = loadRegistry(join(ROOT, "variables"));
const helyek = loadHelyek(join(ROOT, "fekvo/helyek.json"));
const delta = loadDeltaKeszlet(join(ROOT, "labor/delta-check.json"));
const MOST = "2026-12-27T10:00:00.000Z", FELVETEL = "2026-12-01T00:00:00.000Z";
const FO = "hely.telephely.fo", AGY = "hely.agy.szsz1";
const nt = (low: number | null, high: number | null, tobbi: Partial<KorhaziSav> = {}): KorhaziSav =>
  ({ kontextus: "nonpregnant", low, high, ...tobbi });

let n = 0;
const tart = (x: Partial<Tartomany>): Tartomany => ({
  id: `t${++n}`, valtozo: "lab.amh", hely: FO, reagens: "A reagens", keszulek: "", forras: "teszt", egyseg: "pmol/L",
  savok: [nt(5, 30)], ervenyesTol: "2026-01-01T00:00:00.000Z", rogzitette: { nev: "Admin", mikor: MOST },
  jovahagyta: null, visszavonva: null, ...x });
const helyi = (...t: Tartomany[]) =>
  helyiTartomanyok(t, helyek, [{ caseId: "e", hely: AGY, tol: FELVETEL, ig: null }]);

type Iras = [string, unknown, string?];
function eset(...irasok: Iras[]): CaseState {
  let s: CaseState = { ctx: { now: MOST }, values: {}, errors: [] };
  for (const [id, v, t] of irasok) s = setValue(reg, s, id, v as never, { provenance: "clinician", t: t ?? MOST });
  return recompute(reg, s);
}
const NEM_TERHES: Iras = ["ctx.pregnant", "neg", "2026-11-01T00:00:00.000Z"];
const amh = (s: CaseState, h: ReturnType<typeof helyi> | null) => ertekelMeres(reg, s, "lab.amh", "hu", h);

test("a kórház tartománya ad olvasatot ott is, ahol irodalmi nincs", () => {
  const s = eset(NEM_TERHES, ["lab.amh", 3]);
  assert.equal(meresek(reg, s).find((m) => m.id === "lab.amh")!.allapot, "nincsKuszob");
  const m = meresek(reg, s, "hu", helyi(tart({}))).find((x) => x.id === "lab.amh")!;
  assert.equal(m.allapot, "referencianKivul");
  assert.deepEqual(m.sav, { low: 5, high: 30, fajta: "referencia" });
  assert.deepEqual(m.korhazi, { korhaz: "Központi telephely", reagens: "A reagens", jovahagyva: false });
  assert.match(m.miert, /jóváhagyás nincs rögzítve/);
});

test("megadva az irodalmi helyett érvényes, de a kritikus küszöböt nem írja felül", () => {
  const h = helyi(tart({ valtozo: "lab.tsh", savok: [nt(0.3, 5)] }), tart({ valtozo: "lab.ft4", savok: [nt(10, 30)] }));
  const s = eset(NEM_TERHES, ["lab.tsh", 4.6], ["lab.ft4", 25]);
  assert.equal(ertekelMeres(reg, s, "lab.tsh").allapot, "referencianKivul");
  assert.equal(ertekelMeres(reg, s, "lab.tsh", "hu", h).allapot, "savban");
  assert.equal(ertekelMeres(reg, s, "lab.ft4", "hu", h).allapot, "kritikus");
});

test("ahol a kórház nem adott sávot a helyzetre, az irodalmi marad, és ez ki van mondva", () => {
  const h = helyi(tart({ valtozo: "lab.tsh", savok: [{ ...nt(0.3, 5), kontextus: "pregnancy.t1" }] }));
  const m = ertekelMeres(reg, eset(NEM_TERHES, ["lab.tsh", 4.6]), "lab.tsh", "hu", h);
  assert.equal(m.allapot, "referencianKivul");
  assert.equal(m.korhazi, null);
  assert.match(m.miert, /erre a helyzetre vagy életkorra nincs megadva/);
});

test("ismeretlen terhességi állapotnál a nem terhes sáv nem alapértelmezés", () => {
  const m = amh(eset(["lab.amh", 3]), helyi(tart({})));
  assert.equal(m.allapot, "nemErtekelheto");
  assert.equal(m.sav, null);
});

test("ciklusfázis: egyező olvasatnál van válasz, eltérőnél nincs, de a sávok látszanak", () => {
  const h = helyi(tart({ valtozo: "lab.fsh", savok: [
    nt(3.5, 12.5, { fazis: "follicularis" }), nt(1.7, 7.7, { fazis: "lutealis" })] }));
  const fsh = (v: number) => ertekelMeres(reg, eset(NEM_TERHES, ["lab.fsh", v]), "lab.fsh", "hu", h);
  assert.equal(fsh(5).allapot, "savban");
  assert.equal(fsh(40).allapot, "referencianKivul");
  assert.equal(fsh(10).allapot, "nemErtekelheto");
  assert.match(fsh(10).hatar!, /follicularis fázis: 3.5–12.5 · lutealis fázis: 1.7–7.7/);
});

test("életkor szerinti sáv: a beteg kora választ, ismeretlen kornál minden sáv szóba jön", () => {
  const h = helyi(tart({ savok: [nt(10, 60, { korIg: 34 }), nt(1, 20, { korTol: 35 })] }));
  const kor = (d: string) => amh(eset(NEM_TERHES, ["patient.birthDate", d], ["lab.amh", 5]), h).allapot;
  assert.equal(kor("1996-05-05"), "referencianKivul");
  assert.equal(kor("1991-12-20"), "savban");
  assert.equal(amh(eset(NEM_TERHES, ["lab.amh", 5]), h).allapot, "nemErtekelheto");
});

test("reagensváltás: a régi mérés a régi tartományon marad, és a trend jelzi a váltást", () => {
  const h = helyi(tart({}), tart({ reagens: "B reagens", savok: [nt(8, 40)], ervenyesTol: "2026-12-20T00:00:00.000Z" }));
  const s = eset(NEM_TERHES, ["lab.amh", 6, "2026-12-10T08:00:00.000Z"], ["lab.amh", 7, "2026-12-26T08:00:00.000Z"]);
  const sor = idosorok(reg, s, null, "hu", h).find((x) => x.id === "lab.amh")!;
  assert.deepEqual(sor.pontok.map((p) => [p.korhazi?.reagens, p.sav?.low]), [["A reagens", 5], ["B reagens", 8]]);
  assert.equal(sor.reagensValtas, true);
  assert.equal(sor.verification, null);
  assert.equal(amh(s, h).allapot, "referencianKivul");
  assert.equal(idosorok(reg, s, null).find((x) => x.id === "lab.amh")!.reagensValtas, false);
});

test("a visszavont bejegyzés helyett újra az előző érvényes", () => {
  const uj = tart({ reagens: "B reagens", ervenyesTol: "2026-12-20T00:00:00.000Z",
    visszavonva: { nev: "Admin", mikor: MOST, miert: "elírás" } });
  assert.equal(amh(eset(NEM_TERHES, ["lab.amh", 6]), helyi(tart({}), uj)).korhazi!.reagens, "A reagens");
});

test("a felvétel előtti mérés laborja ismeretlen, arra a kórház tartománya nem alkalmazható", () => {
  const m = amh(eset(NEM_TERHES, ["lab.amh", 3, "2026-11-20T08:00:00.000Z"]), helyi(tart({})));
  assert.equal(m.korhazi, null);
  assert.match(m.miert, /felvétel előtti/);
});

test("a legközelebbi szint nyer, más kórház tartománya nem látszik", () => {
  const kl = tart({ hely: "hely.klinika", reagens: "Klinikai" });
  const s = eset(NEM_TERHES, ["lab.amh", 6]);
  assert.equal(amh(s, helyi(kl)).korhazi!.reagens, "Klinikai");
  assert.equal(amh(s, helyi(kl, tart({}))).korhazi!.reagens, "A reagens");
  assert.equal(helyi(tart({ hely: "hely.mashol" }))("lab.amh", MOST), null);
});

test("az epikrízis ugyanazt a tartományt használja, mint a felület", () => {
  const szoveg = (h: ReturnType<typeof helyi> | null, v: number) =>
    JSON.stringify(buildEpicrisis(reg, eset(NEM_TERHES, ["lab.tsh", v]), { helyi: h }));
  const h = helyi(tart({ valtozo: "lab.tsh", savok: [nt(0.3, 5)] }));
  assert.match(szoveg(null, 4.6), /TSH[^"]*a referencia felett/);
  assert.doesNotMatch(szoveg(h, 4.6), /TSH[^"]*felett/);
  assert.match(szoveg(h, 6), /TSH[^"]*a kórház tartománya felett \(A reagens: 0.3–5\)/);
});

/* ── CIKLUSFÁZIS ─────────────────────────────────────────────────────── */

const FSH = () => helyi(tart({ valtozo: "lab.fsh", savok: [
  nt(3.5, 12.5, { fazis: "follicularis" }), nt(1.7, 7.7, { fazis: "lutealis" }), nt(25, 130, { fazis: "postmenopauza" })] }));
const fshNal = (...irasok: Iras[]) => ertekelMeres(reg, eset(NEM_TERHES, ...irasok), "lab.fsh", "hu", FSH());
const D10 = "2026-12-10T08:00:00.000Z", D26 = "2026-12-26T08:00:00.000Z";

test("a mintavétel napjára rögzített fázis kiválasztja a sávot", () => {
  const ezzel = (kod: string) => fshNal(["lab.fsh", 10, D26], ["ctx.cyclePhase", kod, "2026-12-26T15:00:00.000Z"]);
  assert.equal(ezzel("follicularis").allapot, "savban");
  assert.deepEqual(ezzel("lutealis").sav, { low: 1.7, high: 7.7, fajta: "referencia" });
  assert.equal(ezzel("lutealis").allapot, "referencianKivul");
  for (const kod of ["unk", "indeterminate"]) assert.equal(ezzel(kod).allapot, "nemErtekelheto");
  assert.match(ezzel("indeterminate").miert, /nem besorolható/);
  assert.match(ezzel("ovulacios").miert, /erre a ciklusfázisra \(ovuláció\) nincs megadva/);
  assert.equal(ezzel("ovulacios").fazis!.kod, "ovulacios");
});

test("a fázis más napra nem vihető át, a postmenopauza is csak előre", () => {
  const nal = (kod: string, mikor: string) =>
    fshNal(["lab.fsh", 10, D26], ["ctx.cyclePhase", kod, mikor]).fazis!.kod;
  assert.equal(nal("follicularis", D10), null);
  assert.equal(nal("postmenopauza", D10), "postmenopauza");
  assert.equal(nal("postmenopauza", MOST), null);
  assert.equal(fshNal(["lab.fsh", 10, D26], ["ctx.cyclePhase", "postmenopauza", D10],
    ["ctx.cyclePhase", "lutealis", "2026-12-20T08:00:00.000Z"]).fazis!.kod, null);
});

test("azonos időpontra írt új fázis a régit javítja", () => {
  assert.equal(fshNal(["lab.fsh", 10, D26], ["ctx.cyclePhase", "lutealis", D26],
    ["ctx.cyclePhase", "follicularis", D26]).allapot, "savban");
  // Aznapi másik mintához írt bejegyzés nem írja felül azt, ami erre szól.
  assert.equal(fshNal(["lab.fsh", 10, D26], ["ctx.cyclePhase", "follicularis", D26],
    ["ctx.cyclePhase", "lutealis", "2026-12-26T12:00:00.000Z"]).fazis!.kod, "follicularis");
});

test("a nap a budapesti naptár szerinti, és a ciklusnap 1-től számol", () => {
  // 23:30 UTC télen már a következő nap Budapesten.
  const ejfelUtan = "2026-12-25T23:30:00.000Z";
  const m = fshNal(["lab.fsh", 10, ejfelUtan], ["ctx.cyclePhase", "follicularis", D26], ["ctx.lmp", "2026-12-24"]);
  assert.deepEqual(m.fazis, { t: ejfelUtan, kod: "follicularis", ciklusnap: 3 });
  assert.equal(fshNal(["lab.fsh", 10, D10], ["ctx.lmp", "2026-12-24"]).fazis!.ciklusnap, null);
});

test("fázis nélküli tartománynál és terhesnél nincs fáziskérdés", () => {
  assert.equal(amh(eset(NEM_TERHES, ["lab.amh", 6]), helyi(tart({}))).fazis, null);
  assert.equal(ertekelMeres(reg, eset(["lab.fsh", 10]), "lab.fsh", "hu", FSH()).fazis, null);
  assert.equal(fshNal(["lab.fsh", 10]).fazis!.kod, null);
});

test("trend: minden pont a saját fázisa sávján, és a fázisváltás ki van mondva", () => {
  const sor = (...f: Iras[]) => idosorok(reg, eset(NEM_TERHES, ["lab.fsh", 5, D10], ["lab.fsh", 7, D26], ...f), null, "hu", FSH())
    .find((x) => x.id === "lab.fsh")!;
  const s = sor(["ctx.cyclePhase", "follicularis", D10], ["ctx.cyclePhase", "lutealis", D26]);
  assert.deepEqual(s.pontok.map((p) => p.sav?.high), [12.5, 7.7]);
  assert.equal(s.fazisValtas, true);
  assert.equal(sor(["ctx.cyclePhase", "follicularis", D10]).fazisValtas, false);
  assert.equal(sor(["ctx.cyclePhase", "follicularis", D10], ["ctx.cyclePhase", "unk", D26]).fazisValtas, false);
});

test("a fázis a minta idejére rögzíthető, a jövőbe nem", () => {
  assert.equal(meresIdeje(reg, "ctx.cyclePhase", D10, MOST), D10);
  assert.throws(() => meresIdeje(reg, "ctx.cyclePhase", "2027-01-01T00:00:00Z", MOST), /jövőben/);
});

/* ── ADMIN VÉGPONTOK ─────────────────────────────────────────────────── */

function vilag() {
  let mentett: Tartomany[] = [];
  const k: TartomanyKornyezet = { reg, helyek, delta,
    tar: { load: () => mentett, save: (a) => { mentett = structuredClone(a); } } };
  return { k, mentett: () => mentett };
}
const ki = (...szerepek: string[]) => ({ szerepek, felhasznalo: { nev: "Admin Aladár" } }) as unknown as Azonositott;
const ADMIN = ki("admin");
const BE = { valtozo: "lab.amh", hely: FO, reagens: "A reagens", forras: "leírás, 3. kiadás", egyseg: "pmol/L",
  ervenyesTol: "2026-01-01T00:00:00.000Z", savok: [{ kontextus: "nonpregnant", low: 5, high: 30 }] };

test("tartományt csak rendszergazda láthat és rögzíthet", () => {
  const { k, mentett } = vilag();
  const orvos = ki("clinician");
  for (const v of [tartomanyLista(k, orvos, "hu", MOST), tartomanyUj(k, orvos, BE, MOST),
    tartomanyJovahagy(k, orvos, {}, MOST), tartomanyVisszavon(k, orvos, {}, MOST)]) assert.equal(v.status, 403);
  assert.equal(mentett().length, 0);
});

test("a hiányos vagy ellentmondó bejegyzés nem rögzül", () => {
  const { k, mentett } = vilag();
  const sav = (...savok: unknown[]) => ({ savok });
  const rossz: Array<[Record<string, unknown>, RegExp]> = [
    [{ valtozo: "lab.hgb" }, /speciális/], [{ hely: AGY }, /kórházat/], [{ reagens: " " }, /reagens/],
    [{ forras: "" }, /forrás/], [{ egyseg: "ng/mL" }, /pmol\/L/], [{ ervenyesTol: "tegnap" }, /mikortól/],
    [sav(), /Legalább egy sáv/], [sav({ kontextus: "nonpregnant" }), /legalább az egyik/],
    [sav({ kontextus: "nonpregnant", low: 30, high: 5 }), /nem kisebb/],
    [sav({ kontextus: "nonpregnant", low: "5", high: 30 }), /nem szám/],
    [sav({ kontextus: "nonpregnant", low: 5, high: 3000 }), /mértékegység/],
    [sav({ kontextus: "valami", low: 5, high: 30 }), /ismeretlen helyzet/],
    [sav({ kontextus: "pregnancy.t1", fazis: "lutealis", low: 5, high: 30 }), /csak nem terhes/],
    [sav(nt(5, 30, { korIg: 35 }), nt(1, 20, { korTol: 35 })), /átfed/],
    [sav(nt(5, 30), nt(1, 20, { fazis: "lutealis" })), /átfed/],
  ];
  for (const [b, minta] of rossz) {
    const v = tartomanyUj(k, ADMIN, { ...BE, ...b }, MOST);
    assert.equal(v.status, 400, JSON.stringify(b));
    assert.match((v.body as { error: string }).error, minta);
  }
  assert.equal(mentett().length, 0);
});

test("az irodalmitól nagyon eltérő szám csak külön megerősítéssel rögzül", () => {
  const { k, mentett } = vilag();
  const b = { ...BE, valtozo: "lab.ft4", egyseg: "pmol/L", savok: [{ kontextus: "nonpregnant", low: 1, high: 1.7 }] };
  const v = tartomanyUj(k, ADMIN, b, MOST);
  assert.deepEqual([v.status, (v.body as { kind: string }).kind], [409, "megerosites"]);
  assert.equal(mentett().length, 0);
  assert.equal(tartomanyUj(k, ADMIN, { ...b, megerositve: true }, MOST).status, 200);
});

test("rögzítés, jóváhagyás, csere, visszavonás: semmi nem íródik felül és nem törlődik", () => {
  const { k, mentett } = vilag();
  const allapot = () => (tartomanyLista(k, ADMIN, "hu", MOST).body as { tartomanyok: Array<{ allapot: string }> })
    .tartomanyok.map((x) => x.allapot);
  const egy = (tartomanyUj(k, ADMIN, BE, MOST).body as { id: string }).id;
  assert.equal(tartomanyUj(k, ADMIN, BE, MOST).status, 409);
  assert.equal(tartomanyJovahagy(k, ADMIN, { id: egy, nev: "" }, MOST).status, 400);
  assert.equal(tartomanyJovahagy(k, ADMIN, { id: egy, nev: "dr. Labor Lídia" }, MOST).status, 200);
  assert.deepEqual(mentett()[0].jovahagyta, { nev: "dr. Labor Lídia", mikor: MOST, rogzitette: "Admin Aladár" });
  assert.equal(tartomanyJovahagy(k, ADMIN, { id: egy, nev: "más" }, MOST).status, 400);

  const ketto = (tartomanyUj(k, ADMIN, { ...BE, reagens: "B", ervenyesTol: "2026-12-20T00:00:00.000Z" }, MOST).body as { id: string }).id;
  tartomanyUj(k, ADMIN, { ...BE, reagens: "C", ervenyesTol: "2027-01-10T00:00:00.000Z" }, MOST);
  assert.deepEqual(allapot(), ["jovobeli", "ervenyes", "korabbi"]);
  assert.equal(tartomanyVisszavon(k, ADMIN, { id: ketto, miert: "" }, MOST).status, 400);
  assert.equal(tartomanyVisszavon(k, ADMIN, { id: ketto, miert: "elírás" }, MOST).status, 200);
  assert.equal(tartomanyVisszavon(k, ADMIN, { id: ketto, miert: "újra" }, MOST).status, 409);
  assert.deepEqual(allapot(), ["jovobeli", "visszavont", "ervenyes"]);
  assert.equal(mentett().length, 3);
});

test("a listán minden speciális labor szerepel, rutin egy sem", () => {
  const v = (tartomanyLista(vilag().k, ADMIN, "hu", MOST).body as { vizsgalatok: Array<{ id: string; egyseg: string }> }).vizsgalatok;
  assert.equal(v.length, delta.hatarok.filter((h) => h.csoport === "specialis").length);
  assert.ok(v.every((x) => x.egyseg) && !v.some((x) => x.id === "lab.hgb"));
});
