/**
 * A WEBES BEVITEL ÚTJA — dátumok, mérési idő, és a kritikus mérés teendője.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

import { loadRegistry } from "../core/load.ts";
import { setValue } from "../core/derive/engine.ts";
import { memorySink } from "../core/log/types.ts";
import { MemoryArchive, SecureCaseStore, type Who } from "../core/store/biztonsagos.ts";
import type { CaseState } from "../core/types.ts";
import { caseView } from "../web/api.ts";
import { readCase, writeValue } from "../web/tarolo-api.ts";

const REG = loadRegistry("registry/variables");
const NOW = "2026-09-04T10:00:00.000Z";
const URES: CaseState = { ctx: { encounter: "ambulatory", now: NOW }, values: {} };
const be = (id: string, v: unknown) => () => setValue(REG, URES, id, v);

test("a dátummező csak LÉTEZŐ dátumot fogad el", () => {
  for (const rossz of ["kutya", "", "2026-02-30", "2026-13-01", "2026", 20260101,
    "2026-01-01T10:00"]) {
    assert.throws(be("ctx.lmp", rossz), /dátumot .* vár/, JSON.stringify(rossz));
  }
  assert.doesNotThrow(be("ctx.lmp", "2026-02-28"));
});

test("az időpontmező a böngésző és az ISO alakját is elfogadja", () => {
  for (const jo of ["2026-09-04T08:30", "2026-09-04T08:30:00.000Z", "2026-09-04T08:30+02:00"]) {
    assert.doesNotThrow(be("labour.startedAt", jo), jo);
  }
  for (const rossz of ["kutya", "2026-09-04", "2026-02-30T08:30", "2026-09-04T25:00"]) {
    assert.throws(be("labour.startedAt", rossz), /időpontot .* vár/, rossz);
  }
});

test("a megtörtént esemény dátuma nem lehet JÖVŐBELI — a tervezetté igen", () => {
  assert.throws(be("ctx.lmp", "2031-01-01"), /a jövőben van/);
  assert.throws(be("patient.birthDate", "2027-01-01"), /a jövőben van/);
  assert.doesNotThrow(be("ctx.lmp", "2026-09-05"),
    "éjfél után a helyi mai nap UTC szerint még holnapi");
  assert.doesNotThrow(be("plan.nextVisit.at", "2027-01-01"));
});

test("a webes bevitel mérési ideje a KÉRÉS ideje, nem az előző bejegyzésé", async () => {
  const anna: Who = { actor: "dr. Minta Anna", roles: ["clinician"] };
  const kulcs = { dek: randomBytes(32),
    key: { keyId: "dek.1", kekId: "kek.teszt", state: "active" as const, createdAt: NOW } };
  const store = new SecureCaseStore({
    archive: new MemoryArchive(), sink: memorySink(), now: () => NOW,
    keys: { dek: () => kulcs },
    relations: [{ actor: anna.actor, caseId: "eset-1", from: "2026-01-01T00:00:00.000Z",
      until: null, why: "teszt" }] });
  const idok = ["2026-09-04T08:00:00.000Z", "2026-09-04T09:00:00.000Z"];
  for (const [i, t] of idok.entries()) {
    const r = await writeValue(REG, store, "eset-1", anna,
      { id: "vitals.bp.systolic", value: 120 + i }, "hu", t);
    assert.equal(r.ok, true);
  }
  const nyers = await store.read("eset-1", anna);
  assert.deepEqual(nyers.ok && nyers.state.values["vitals.bp.systolic"].map((v) => v.t), idok);
  assert.equal((await readCase(REG, store, "eset-1", anna, "hu", NOW)).ok, true);
});

test("a KRITIKUS mérés a webes teendők élén áll, a nem kritikus nincs köztük", () => {
  const eset = (sys: number, dia: number) =>
    setValue(REG, setValue(REG, setValue(REG, URES, "status.cardio.auscultation", "imp"),
      "vitals.bp.systolic", sys), "vitals.bp.diastolic", dia);
  const advice = caseView(REG, eset(172, 114)).advice;
  assert.deepEqual(advice.slice(0, 2).map((a) => [a.from, a.urgency]).sort(),
    [["vitals.bp.diastolic", "urgent"], ["vitals.bp.systolic", "urgent"]]);
  assert.ok(advice.length > 2, "a leletből jövő javaslat is megmarad");
  assert.ok(!caseView(REG, eset(120, 80)).advice.some((a) => a.from.startsWith("vitals.bp")));
});
