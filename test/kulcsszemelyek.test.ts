/**
 * KULCSSZEMÉLYEK — a szerep adat, nem név; minden regiszterbeli aláírás-kérés
 * ismert szerephez tartozik; a területek és a szerepek egymásra mutatnak.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { loadKulcsszemelyek, merleg, szerepOf, validateKulcsszemelyek } from "../core/iranyitas/kulcsszemelyek.ts";
import type { KulcsszemelyKeszlet } from "../core/iranyitas/kulcsszemelyek.ts";
import { regiszterSzerepek } from "../tools/gen-alairasi-rend.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const K = loadKulcsszemelyek(join(ROOT, "registry", "iranyitas", "kulcsszemelyek.json"));

test("a kulcsszemély-regiszter hibátlan, és minden regiszterbeli szerepkulcsot ismer", () => {
  const rs = regiszterSzerepek();
  assert.ok(rs.length >= 10, "kevés regiszterfájl szereptérképpel");
  const hibak = validateKulcsszemelyek(K, rs).filter((i) => i.severity === "error");
  assert.deepEqual(hibak, []);
});

test("álnév: a „szuleszet” és a „laborvezeto” kulcs ismert szerepre mutat", () => {
  assert.equal(szerepOf(K, "szuleszet")?.id, "osztalyvezeto");
  assert.equal(szerepOf(K, "laborvezeto")?.id, "labor");
  assert.equal(szerepOf(K, "nincsilyen"), null);
});

test("minden terület legalább egy szerepet kér, és minden szerep valahol aláír", () => {
  const m = merleg(K);
  assert.ok(m.terulet >= 15 && m.szerep >= 20);
  const figy = validateKulcsszemelyek(K, []).filter((i) => i.severity === "warning");
  assert.deepEqual(figy, [], "cél nélküli szerep");
});

test("a hibás készlet megnevezett hibát ad: ismeretlen szerep, idegen kérés, önkijelölés", () => {
  const rossz: KulcsszemelyKeszlet = {
    megnevezes: "t", eljaras: { cim: "", lepesek: [] },
    szerepek: [{ id: "a", cim: "A", mit: "", kijelolo: "A" }],
    teruletek: [{ id: "t", cim: "T", mit: "", szerepek: ["b"], forras: "", hatas: "", munkalap: "", szamlalo: "x" }],
  };
  const h = validateKulcsszemelyek(rossz, [{ fajl: "x.json", kulcsok: ["c"] }]).map((i) => i.message);
  assert.ok(h.some((m) => /Ismeretlen szerep a területen/.test(m)));
  assert.ok(h.some((m) => /senki nem adhat meg/.test(m)));
  assert.ok(h.some((m) => /saját magát jelölné ki/.test(m)));
});
