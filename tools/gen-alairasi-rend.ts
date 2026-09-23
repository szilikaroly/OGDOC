/**
 * ALÁÍRÁSI REND ÉS KULCSSZEMÉLYEK — generált dokumentum (`npm run docs`).
 *
 * Minden szám a regiszterből jön: a területek listája és a szerepek a
 * `registry/iranyitas/kulcsszemelyek.json`-ból, a „hol tartunk” oszlop
 * ugyanazokból a mérlegfüggvényekből, amiket a validátor használ. Egy kézzel
 * írt aláírási rend két hét alatt elszakadna attól, amit a rendszer tud.
 *
 *   node tools/gen-alairasi-rend.ts          → Markdown (docs/fejlesztes/38-alairasi-rend.md)
 *   node tools/gen-alairasi-rend.ts --json   → ugyanez adatként (a Word/PDF-kiadványhoz)
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { loadRegistry } from "../core/load.ts";
import { loadDocuments } from "../core/docs/registry.ts";
import { loadNormograms } from "../core/us/normogram.ts";
import { CALCULATORS } from "../core/calc/defs.ts";
import { loadKulcsszemelyek, merleg as kszMerleg, szerepOf } from "../core/iranyitas/kulcsszemelyek.ts";
import { loadDontesek, loadSzabalyok } from "../core/ui/dontes.ts";
import { loadKalkHitelesitesek, loadOrokolt, orokoltAllas } from "../core/calc/hitelesites.ts";
import { hitelesitesAllapot, loadHitelesitesek, merleg as refMerleg } from "../core/lab/hitelesites.ts";
import { loadNormogramHitelesitesek, ngAllapot } from "../core/us/hitelesites.ts";
import { loadProtocol } from "../core/szepszis/screen.ts";
import { loadKuszobDontes, loadKuszobHitelesitesek, merleg as sepMerleg } from "../core/szepszis/kuszob.ts";
import { loadKuszobok, loadOsszerendeles, merleg as gyMerleg } from "../core/gyermek/perinatalis.ts";
import { loadMegorzesHitelesitesek, merleg as megMerleg } from "../core/docs/megorzes.ts";
import { loadRend, merleg as riasztMerleg } from "../core/riasztas/eszkalacio.ts";
import { loadMwho, loadJelek, merleg as kardioMerleg } from "../core/belgyogyaszat/kardio.ts";
import { loadPalliativ, merleg as pallMerleg } from "../core/belgyogyaszat/palliativ.ts";
import { loadBtk } from "../core/gyermek/jelzes.ts";
import { loadFigo } from "../core/ctg/figo.ts";
import { loadMutok } from "../core/op/muto.ts";
import { loadInstruments } from "../core/kerdoiv/registry.ts";
import { loadLicencek, merleg as licMerleg } from "../core/kerdoiv/licenc.ts";
import { loadAllapot as loadMirAllapot, loadFa, loadMatrix, merleg as mirMerleg } from "../core/mir/fa.ts";
import { loadAudiogram } from "../core/vedono/hallas.ts";
import { loadOltasok } from "../core/vedono/oltas.ts";
import { loadDrugs } from "../core/rx/registry.ts";
import { merleg as rxMerleg } from "../core/rx/kiallitas.ts";
import { loadMdr, merleg as mdrMerleg } from "../core/mdr/besorolas.ts";

const MA = new Date().toISOString().slice(0, 10);
const reg = loadRegistry("registry/variables");
const K = loadKulcsszemelyek("registry/iranyitas/kulcsszemelyek.json");

export interface Allas { kesz: number; osszes: number; megjegyzes?: string }

/** A „hol tartunk” oszlop — területenként, a validátorral azonos forrásból. */
const SZAMLALO: Record<string, () => Allas> = {
  felulet: () => {
    const kat = loadSzabalyok("registry/felulet/dontes-szabalyok.json");
    const d = loadDontesek("registry/felulet/dontesek.json");
    return { kesz: d.filter((x) => !x.field).length, osszes: kat.szabalyok.length, megjegyzes: "szabály (326 mező mögött)" };
  },
  kalkulator: () => {
    const o = orokoltAllas(CALCULATORS, loadKalkHitelesitesek("registry/kalkulatorok/hitelesitesek.json"),
      loadOrokolt("registry/kalkulatorok/orokolt.json"));
    return { kesz: o.alairt, osszes: o.kapuMogott, megjegyzes: `kalkulátor kapu mögött, ${o.orokolt} öröklött` };
  },
  labref: () => {
    const m = refMerleg(hitelesitesAllapot(reg, loadHitelesitesek("registry/labor/referencia-hitelesitesek.json")));
    return { kesz: m.hitelesitve, osszes: m.osszes, megjegyzes: "referencia (130 sáv)" };
  },
  normogram: () => {
    const ng = loadNormograms("registry/normogramok").all();
    const a = ngAllapot(ng, loadNormogramHitelesitesek("registry/normogramok/hitelesitesek.json"));
    return { kesz: a.filter((x) => x.allapot === "hitelesitve").length, osszes: ng.length, megjegyzes: "betöltött normogram" };
  },
  szepszis: () => {
    const m = sepMerleg(loadProtocol("registry/szepszis/cmqcc-ob-szepszis.json"), CALCULATORS,
      loadKuszobHitelesitesek("registry/szepszis/kuszob-hitelesitesek.json"), loadKuszobDontes("registry/szepszis/kuszob-dontes.json"));
    return { kesz: m.alairt, osszes: m.kuszobok, megjegyzes: `küszöb; ${m.eltero} eltérő küszöb ${m.dontve ? "eldöntve" : "döntés nélkül"}; riasztás ${m.riaszt ? "engedve" : "zárva"}` };
  },
  perinatalis: () => {
    const m = gyMerleg(loadKuszobok("registry/gyermek/kuszobok.json"), loadOsszerendeles("registry/gyermek/osszerendeles.json"));
    return { kesz: m.alairt, osszes: m.kuszob, megjegyzes: `küszöb; összerendelés ${m.osszerendelheto ? "lehetséges" : "zárva"}` };
  },
  megorzes: () => {
    const m = megMerleg(loadDocuments("registry/documents/core.json").all(), loadMegorzesHitelesitesek("registry/documents/megorzes-hitelesitesek.json"));
    return { kesz: m.alairt, osszes: m.osszes, megjegyzes: "dokumentumtípus" };
  },
  riasztas: () => {
    const m = riasztMerleg(loadRend("registry/riasztas/eszkalacio.json"));
    return { kesz: m.kiadhato, osszes: m.tipus, megjegyzes: `riasztástípus kiadható; ${m.cimzettNelkul} címzett nélkül` };
  },
  mwho: () => {
    const m = kardioMerleg(loadMwho("registry/belgyogyaszat/mwho.json"), loadJelek("registry/belgyogyaszat/kardio-jelek.json"));
    return { kesz: m.mwhoAlairt ? 1 : 0, osszes: 1, megjegyzes: `${m.allapot} állapot, ${m.jel} jel` };
  },
  palliativ: () => {
    const m = pallMerleg(loadPalliativ("registry/belgyogyaszat/palliativ.json"));
    return { kesz: m.alairt ? 1 : 0, osszes: 1, megjegyzes: `${m.cel} ellátási cél, ${m.jogiFeltetel} jogi feltétel` };
  },
  btk: () => ({ kesz: loadBtk("registry/gyermek/beleegyezes-btk.json").alairas ? 1 : 0, osszes: 1, megjegyzes: "tábla" }),
  ctg: () => { const f = loadFigo("registry/ctg/figo2015.json"); return { kesz: f.hitelesitesek.length ? 1 : 0, osszes: 1, megjegyzes: `${f.besorolasok.length} besorolási szabály` }; },
  muto: () => { const m = loadMutok("registry/muto/mutok.json"); return { kesz: m.hitelesitesek.length ? 1 : 0, osszes: 1, megjegyzes: `tartalék: ${m.surgossegiTartalek} műtő` }; },
  licenc: () => {
    const m = licMerleg(loadInstruments("registry/kerdoivek").all(), loadLicencek("registry/kerdoivek/licencek.json"), MA);
    return { kesz: m.rendezett, osszes: m.osszes, megjegyzes: `mérőeszköz rendezett (${m.felveheto} felvehető)` };
  },
  mir: () => {
    const m = mirMerleg(loadFa("registry/mir/dokumentumfa.json"), loadMatrix("registry/mir/iso20387.json"), loadMirAllapot("registry/mir/allapot.json"), MA);
    return { kesz: m.hatalyos, osszes: m.dokumentum, megjegyzes: "dokumentum hatályban" };
  },
  vedono: () => {
    const a = loadAudiogram("registry/vedono/audiogram.json").hitelesitesek.length ? 1 : 0;
    const o = loadOltasok("registry/vedono/oltasok.json").hitelesitesek.length ? 1 : 0;
    return { kesz: a + o, osszes: 2, megjegyzes: "audiogram-sávok, oltási naptár" };
  },
  rx: () => { const m = rxMerleg(loadDrugs("registry/gyogyszerek").all()); return { kesz: m.terhessegiBesorolassal, osszes: m.hatoanyag, megjegyzes: "hatóanyag" }; },
  mdr: () => { const m = mdrMerleg(loadMdr("registry/mdr/besorolas.json")); return { kesz: m.megvalaszolt, osszes: m.kerdes, megjegyzes: `besorolási kérdés; műszaki tétel ${m.dokKesz}/${m.dokTetel}` }; },
};

/** A regiszterfájlok `szerepek` kulcsai — a validátor ugyanezt gyűjti. */
export function regiszterSzerepek(): Array<{ fajl: string; kulcsok: string[] }> {
  const out: Array<{ fajl: string; kulcsok: string[] }> = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) { if (!/helyi|variables|kodok/.test(e.name)) walk(p); continue; }
      if (!e.name.endsWith(".json")) continue;
      try {
        const d = JSON.parse(readFileSync(p, "utf8"));
        if (d && typeof d === "object" && !Array.isArray(d) && d.szerepek && !Array.isArray(d.szerepek)) {
          out.push({ fajl: p, kulcsok: Object.keys(d.szerepek) });
        }
      } catch { /* nem regiszter */ }
    }
  };
  walk("registry");
  return out.sort((a, b) => a.fajl.localeCompare(b.fajl));
}

export function adat() {
  const teruletek = K.teruletek.map((t) => {
    let allas: Allas;
    try { allas = SZAMLALO[t.szamlalo]?.() ?? { kesz: 0, osszes: 0, megjegyzes: "nincs számláló" }; }
    catch (e) { allas = { kesz: 0, osszes: 0, megjegyzes: "számláló hiba: " + (e instanceof Error ? e.message : String(e)) }; }
    return { ...t, szerepCimek: t.szerepek.map((s) => szerepOf(K, s)?.cim ?? s), allas };
  });
  const szerepek = K.szerepek.map((s) => ({
    ...s,
    teruletek: teruletek.filter((t) => t.szerepek.some((x) => szerepOf(K, x)?.id === s.id)).map((t) => ({ id: t.id, cim: t.cim, allas: t.allas })),
  }));
  const m = kszMerleg(K);
  const nyitott = teruletek.filter((t) => t.allas.kesz < t.allas.osszes).length;
  return { datum: MA, megnevezes: K.megnevezes, note: K.note, eljaras: K.eljaras, szerepek, teruletek,
    merleg: { ...m, nyitottTerulet: nyitott, regiszterFajl: regiszterSzerepek().length } };
}

if (process.argv.includes("--json")) {
  console.log(JSON.stringify(adat(), null, 1));
} else {
  const A = adat();
  const P = (...s: string[]) => console.log(s.join(""));
  const pct = (a: Allas) => a.osszes ? `${a.kesz}/${a.osszes}` : "—";
  P("# 38 — Aláírási rend és kulcsszemélyek: ki mit ír alá, ki jelöli ki, mi történik addig\n");
  P("*Generált dokumentum: `npm run docs`. Minden szám a regiszterből — a szerepek és a területek a `registry/iranyitas/kulcsszemelyek.json`-ból, a „hol tartunk” oszlop a validátor mérlegfüggvényeiből. A Word- és PDF-kiadvány: `npm run kiadvany`.*\n");
  P("---\n\n## A mérleg\n\n| | |\n|---|---:|");
  P(`| szerep | **${A.merleg.szerep}** |\n| ebből helyettessel | **${A.merleg.helyettesKotelezo}** |\n| aláírásra váró terület | **${A.merleg.terulet}** |\n| ebből több szerep aláírását kéri | **${A.merleg.tobbSzemes}** |\n| ma nyitott terület | **${A.merleg.nyitottTerulet}** |\n| regiszterfájl saját szereptérképpel | **${A.merleg.regiszterFajl}** |\n`);
  P("## 1. Mi az aláírás ebben a rendszerben\n");
  P(String(A.note).split("\n\n").map((b) => b).join("\n\n") + "\n");
  P("## 2. A kijelölés eljárása\n");
  for (const l of A.eljaras.lepesek) P(`${l.n}. **${l.cim}.** ${l.szoveg}`);
  P("\n## 3. Kulcsszemélyek — szerepenként\n");
  P("| Szerep | Mit ír alá | Kijelöli | Helyettes | Összeférhetetlenség | Területek |\n|---|---|---|---|---|---|");
  for (const s of A.szerepek) {
    P(`| **${s.cim}**<br>\`${s.id}\`${s.alnevek?.length ? ` (álnév: ${s.alnevek.map((a) => "`" + a + "`").join(", ")})` : ""} | ${s.mit} | ${s.kijelolo_maga ? "—" : s.kijelolo} | ${s.beosztas ? "beosztás" : s.helyettes ? "kötelező" : "nem kell"} | ${s.osszeferhetetlenseg ?? "—"} | ${s.teruletek.map((t) => `${t.cim} (${pct(t.allas)})`).join("; ") || "—"} |`);
  }
  P("\n## 4. Aláírásra váró területek — a döntési regiszter\n");
  P("A „ma” oszlop a kész/összes arány: ahol nulla, ott a rendszer a jelzett módon viselkedik, amíg az aláírás meg nem születik. Egy terület akkor kerül le a listáról, ha minden „kell hozzá” szerep aláírt.\n");
  P("| ☐ | Terület | Mit írnak alá | Kell hozzá | Amíg nincs aláírás | Ma | Forrás · munkalap |\n|---|---|---|---|---|---:|---|");
  for (const t of A.teruletek) {
    P(`| ${t.allas.kesz >= t.allas.osszes && t.allas.osszes ? "☑" : "☐"} | **${t.cim}** | ${t.mit} | ${t.szerepCimek.join("<br>")} | ${t.hatas} | **${pct(t.allas)}**<br>${t.allas.megjegyzes ?? ""} | \`${t.forras}\`${t.munkalap !== "—" ? `<br>${t.munkalap}` : ""} |`);
  }
  P("\n## 5. Az aláírás rekordja\n");
  P("Minden területen ugyanaz a három elem, a terület saját regiszterfájljában:\n");
  P("```json\n{ \"nev\": \"…\", \"szerep\": \"labor\", \"datum\": \"2026-09-23\", \"lenyomat\": \"a1b2c3d4e5f60718\", \"indoklas\": \"…\" }\n```\n");
  P("- **nev, szerep** — a szerep ebből a regiszterből; a név a helyi kijelölési nyilvántartásban élő kijelöléshez tartozik.\n- **datum** — ISO nap.\n- **lenyomat** — a normatív mag sha256-lenyomatának első 16 hex jegye (`npm run dontes` írja ki). Ha a szöveg változik, az aláírás elavul.\n- **indoklas** — egy mondat. Aláírás indoklás nélkül nem döntés.\n- Tételes területeken (kalkulátor, szepszis) az aláírás felsorolja, **melyik** konstanst vagy küszöböt vetették össze; ami kimarad, arra nem terjed ki.\n");
  P("## 6. Minták\n");
  P("### Kijelölő és elfogadó nyilatkozat\n");
  P("| | |\n|---|---|\n| Szerep (regiszterkulcs) | |\n| Kijelölt személy neve, beosztása | |\n| Helyettes neve, beosztása | |\n| Hatókör (területek) | |\n| Kezdő nap · felülvizsgálat napja | |\n| Kijelölő neve, beosztása, aláírása, dátum | |\n| Kijelölt elfogadó aláírása, dátum | |\n| Összeférhetetlenségi nyilatkozat | *„A hatókörbe tartozó területeken nem vagyok fejlesztő, és a hitelesítendő forrásokkal nem állok szerzői vagy pénzügyi érdekeltségben.”* |\n");
  P("### Aláírási jegyzőkönyv (ülés)\n");
  P("| | |\n|---|---|\n| Terület · tétel | |\n| A normatív mag lenyomata | |\n| Döntés (átvesszük · átalakítva · nem vesszük át) | |\n| Indoklás (egy mondat) | |\n| Aláírók (név, szerep, dátum) | |\n| Dokumentum-hivatkozás (jegyzőkönyv száma) | |\n| Rögzítés a regiszterben (fájl, commit) | |\n");
}
