/**
 * HÁNY JELZÉST AD A DELTA-CHECK? — szimuláció, betegadat nélkül.
 *
 *   node tools/delta-szimulacio.ts
 *
 * Két kérdés, közölt szórásokból húzott szintetikus értékpárokon, a valódi
 * `deltaCheck` függvénnyel:
 *
 *   · VÁLTOZATLAN állapotú betegnél hány pár jelez (ez mind téves);
 *   · FEKVŐBETEGNÉL hány pár jelezne (valódi és téves együtt).
 *
 * A normális, illetve lognormális eloszlás feltevés. A párok függetlenek.
 */
import { loadRegistry } from "../core/load.ts";
import { deltaCheck, loadDeltaKeszlet } from "../core/idosor/delta.ts";
import type { CaseState } from "../core/types.ts";

const N = 20_000;
const reg = loadRegistry("registry/variables");
const keszlet = loadDeltaKeszlet("registry/labor/delta-check.json");
const ures: CaseState = { ctx: { phase: "antenatal", now: "2026-06-30T12:00:00Z" }, values: {} };

// Rögzített magú generátor (mulberry32), hogy a számok ismételhetők legyenek.
let mag = 20261225;
const veletlen = () => {
  mag = (mag + 0x6D2B79F5) | 0;
  let t = Math.imul(mag ^ (mag >>> 15), 1 | mag);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
};
const normal = () => Math.sqrt(-2 * Math.log(1 - veletlen())) * Math.cos(2 * Math.PI * veletlen());
const jelez = (id: string, a: number, b: number) => deltaCheck(reg, ures, keszlet, id, [
  { t: "2026-06-29T08:00:00Z", value: a }, { t: "2026-06-30T08:00:00Z", value: b }])!.allapot === "kivul";
const arany = (par: () => [string, number, number]) => {
  let db = 0;
  for (let i = 0; i < N; i++) if (jelez(...par())) db++;
  return `${Math.round((db / N) * 100)}%`;
};
const kerek = (x: number, t: number) => Number(x.toFixed(t));

/* Két megfigyelő UGYANANNÁL a betegnél, egymástól függetlenül: a különbség
   95%-os tartománya. Edmonds, Ann Emerg Med 2002;39:233-7, PMID 11867974. */
const VITALIS: Array<[string, number, number]> = [
  ["vitals.pulse", 78.5, 10.6], ["vitals.rr", 17.5, 6.2],
  ["vitals.bp.systolic", 127.1, 24.2], ["vitals.bp.diastolic", 77.4, 19.9]];
const vitPar = ([id, atlag, era]: [string, number, number]): [string, number, number] => {
  const sd = era / 1.96 / Math.SQRT2;
  return [id, kerek(atlag + sd * normal(), 0), kerek(atlag + sd * normal(), 0)];
};
console.log("Változatlan állapot — vitális értékek, két megfigyelő ugyanannál a betegnél");
for (const v of VITALIS) console.log(`  ${v[0].padEnd(22)} ${arany(() => vitPar(v))}`);
let sorozat = 0;
for (let i = 0; i < N; i++) if (VITALIS.filter((v) => jelez(...vitPar(v))).length) sorozat++;
console.log(`  a négyből legalább egy ${Math.round((sorozat / N) * 100)}%`);

/* Személyen belüli biológiai szórás (CV%), egészséges nők: Coşkun, Clin Chem
   Lab Med 2018, doi:10.1515/cclm-2017-1155; kreatinin: PMC9583397. */
const LABOR: Array<[string, number, number, number]> = [
  ["lab.hgb", 125, 2.74, 0], ["lab.htc", 38, 2.82, 1], ["lab.mcv", 90, 0.72, 1],
  ["lab.plt", 250, 7.22, 0], ["lab.wbc", 8, 12.82, 1], ["lab.wbc.diff.neut", 60, 20.09, 0],
  ["lab.cr", 60, 5.0, 0]];
console.log("Változatlan állapot — labor, személyen belüli biológiai szórás (mérési hiba nélkül)");
for (const [id, atlag, cv, t] of LABOR) {
  const e = () => kerek(atlag * (1 + (cv / 100) * normal()), t);
  console.log(`  ${id.padEnd(22)} ${arany(() => [id, e(), e()])}`);
}

/* Fekvőbetegek: a közölt 5. és 95. percentilisre illesztett lognormális
   változás. A percentilisek forrása a határkészletben. */
console.log("Fekvőbetegek — a közölt percentilisekből becsülve");
for (const h of keszlet.hatarok) {
  if (!h.kozolt) continue;
  const [a, f] = h.kozolt.map((x) => Math.log(1 + x / 100));
  console.log(`  ${h.valtozo.padEnd(22)} ${arany(() =>
    [h.valtozo, 100, 100 * Math.exp((a + f) / 2 + ((f - a) / 2 / 1.645) * normal())])}`);
}
