/**
 * ALÁÍRÁSI REND — PDF-kiadvány Chromiummal.
 *
 * Bemenet: docs/kiadvany/alairasi-rend.json (ugyanaz, mint a Word-kiadványé).
 * Kimenet: docs/kiadvany/OGDOC-alairasi-rend.pdf (+ .html a nyomtatási forrás).
 * A PDF-et a Chromium nyomtatja (Playwright), mert a LibreOffice ebben a
 * környezetben nem tölt be fájlt; a tartalom mindkét kiadványban ugyanabból
 * a JSON-ból jön — a szám két helyen nem élhet.
 *
 *   NODE_PATH=$(npm root -g) node tools/gen-alairasi-pdf.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");

const KI = "docs/kiadvany";
const A = JSON.parse(readFileSync(`${KI}/alairasi-rend.json`, "utf8"));
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const pct = (a) => a.osszes ? `${a.kesz}/${a.osszes}` : "—";
const bek = (t) => String(t).split("\n\n").map((b) => `<p>${esc(b)}</p>`).join("");

const szerepSorok = A.szerepek.map((s) => `<tr>
  <td><b>${esc(s.cim)}</b><br><code>${esc(s.id)}</code>${s.alnevek?.length ? `<br><small>álnév: ${s.alnevek.map(esc).join(", ")}</small>` : ""}</td>
  <td>${esc(s.mit)}</td><td>${s.kijelolo_maga ? "—" : esc(s.kijelolo)}</td>
  <td>${s.beosztas ? "beosztás" : s.helyettes ? "kötelező" : "nem kell"}</td>
  <td>${esc(s.osszeferhetetlenseg ?? "—")}</td>
  <td>${s.teruletek.map((t) => `${esc(t.cim)} <b>(${pct(t.allas)})</b>`).join("; ") || "—"}</td></tr>`).join("");

const teruletSorok = A.teruletek.map((t) => {
  const kesz = t.allas.osszes && t.allas.kesz >= t.allas.osszes;
  return `<tr>
  <td class="c">${kesz ? "☑" : "☐"}</td><td><b>${esc(t.cim)}</b></td><td>${esc(t.mit)}</td>
  <td>${t.szerepCimek.map(esc).join("<br>")}</td><td>${esc(t.hatas)}</td>
  <td class="${kesz ? "ok" : "ny"}"><b>${pct(t.allas)}</b><br><small>${esc(t.allas.megjegyzes ?? "")}</small></td>
  <td><code>${esc(t.forras)}</code>${t.munkalap !== "—" ? `<br><small>${esc(t.munkalap)}</small>` : ""}</td></tr>`;
}).join("");

const urlap = (sorok) => `<table class="urlap">${sorok.map(([k, v, magas]) => `<tr><th>${esc(k)}</th><td class="${magas ? "magas" : ""}">${v ?? ""}</td></tr>`).join("")}</table>`;

const html = `<!doctype html><html lang="hu"><head><meta charset="utf-8"><title>OGDOC — Aláírási rend és kulcsszemélyek</title>
<style>
  @page { size: A4; margin: 18mm 16mm 16mm; @bottom-right { content: "OGDOC · Aláírási rend · ${esc(A.datum)} · " counter(page); font: 7.5pt "DejaVu Sans", sans-serif; color: #6E737E; } }
  body { font: 9.5pt/1.45 "DejaVu Sans", sans-serif; color: #191B20; margin: 0; }
  h1 { font-size: 20pt; margin: .1em 0 .2em; letter-spacing: -.01em; } h2 { font-size: 13pt; margin: 1.4em 0 .5em; break-after: avoid; }
  h3 { font-size: 9pt; color: #A63D52; text-transform: uppercase; letter-spacing: .08em; margin: 1.2em 0 .4em; }
  .szemcsik { font-size: 8pt; color: #A63D52; text-transform: uppercase; letter-spacing: .1em; font-weight: 700; }
  .lede { font-size: 12pt; color: #6E737E; margin: 0 0 1em; } .halk { color: #6E737E; font-size: 8.5pt; }
  table { border-collapse: collapse; width: 100%; margin: .4em 0 1em; font-size: 7.6pt; page-break-inside: auto; }
  th, td { border: 1px solid #E4DAD3; padding: 4px 5px; vertical-align: top; text-align: left; } th { background: #F6F1EC; font-weight: 700; }
  tr { break-inside: avoid; } td.c { text-align: center; font-size: 10pt; } td.ny b { color: #A63D52; } td.ok b { color: #0F47AF; }
  code { font-family: "DejaVu Sans Mono", monospace; font-size: 7pt; } small { color: #6E737E; }
  .merleg { width: 60%; font-size: 9pt; } .merleg td:last-child { text-align: right; font-weight: 700; }
  ol.lepesek li { margin: 0 0 .5em; } ol.lepesek b { }
  .urlap th { width: 34%; font-weight: 600; background: #FCFAF8; } .urlap td { min-height: 1.6em; } .urlap td.magas { height: 3.2em; }
  .lap { break-before: page; } pre { font: 8.5pt "DejaVu Sans Mono", monospace; background: #F6F1EC; padding: 6px 8px; }
  ul.rekord li { margin: 0 0 .25em; }
</style></head><body>
<div class="szemcsik">OGDOC · irányítási dokumentum · ${esc(A.datum)}</div>
<h1>Aláírási rend és kulcsszemélyek</h1>
<p class="lede">Ki mit ír alá, ki jelöli ki, és mi történik, amíg nincs aláírás</p>
<table class="merleg"><tr><td>szerep</td><td>${A.merleg.szerep}</td></tr><tr><td>ebből kötelező helyettessel</td><td>${A.merleg.helyettesKotelezo}</td></tr>
<tr><td>aláírásra váró terület</td><td>${A.merleg.terulet}</td></tr><tr><td>ebből több szerep aláírását kéri (négy szem)</td><td>${A.merleg.tobbSzemes}</td></tr>
<tr><td>ma nyitott terület</td><td style="color:#A63D52">${A.merleg.nyitottTerulet}</td></tr><tr><td>regiszterfájl saját szereptérképpel</td><td>${A.merleg.regiszterFajl}</td></tr></table>
<p class="halk"><i>Generált dokumentum: minden szám a rendszer regisztereiből jön (registry/iranyitas/kulcsszemelyek.json és a területek saját hitelesítési fájljai), ugyanazokból a függvényekből, amelyekkel a rendszer önmagát ellenőrzi. Markdown-változat: docs/fejlesztes/38-alairasi-rend.md.</i></p>
<h2>1. Mi az aláírás ebben a rendszerben</h2>${bek(A.note)}
<h2>2. ${esc(A.eljaras.cim)}</h2><ol class="lepesek">${A.eljaras.lepesek.map((l) => `<li><b>${esc(l.cim)}.</b> ${esc(l.szoveg)}</li>`).join("")}</ol>
<h2 class="lap">3. Kulcsszemélyek — szerepenként</h2>
<p class="halk">A kijelölés szerepre szól, nem személyre: a név a helyi kijelölési nyilvántartásba kerül. A „területek” oszlop mutatja, hol tart ma az aláírás (kész/összes).</p>
<table><thead><tr><th>Szerep</th><th>Mit ír alá</th><th>Kijelöli</th><th>Helyettes</th><th>Összeférhetetlenség</th><th>Területek (ma)</th></tr></thead><tbody>${szerepSorok}</tbody></table>
<h2 class="lap">4. Aláírásra váró területek — a döntési regiszter</h2>
<p class="halk">A „ma” oszlop a kész/összes arány. Ahol nulla, ott a rendszer a jelzett módon viselkedik, amíg az aláírás meg nem születik: nem dönt, de kimondja, mire vár. Egy terület akkor kerül le a listáról, ha minden „kell hozzá” szerep aláírt.</p>
<table><thead><tr><th></th><th>Terület</th><th>Mit írnak alá</th><th>Kell hozzá</th><th>Amíg nincs aláírás</th><th>Ma</th><th>Forrás · munkalap</th></tr></thead><tbody>${teruletSorok}</tbody></table>
<h2>5. Az aláírás rekordja</h2>
<p>Minden területen ugyanaz a három elem, a terület saját regiszterfájljában:</p>
<pre>{ "nev": "…", "szerep": "labor", "datum": "${esc(A.datum)}", "lenyomat": "a1b2c3d4e5f60718", "indoklas": "…" }</pre>
<ul class="rekord">
<li><b>nev, szerep</b> — a szerep ebből a regiszterből; a név a helyi kijelölési nyilvántartásban a dátumon élő kijelöléshez tartozik.</li>
<li><b>datum</b> — ISO nap.</li>
<li><b>lenyomat</b> — a normatív mag sha256-lenyomatának első 16 hex jegye (<code>npm run dontes</code> írja ki). Ha a szöveg változik, az aláírás elavul, és újra kell dönteni.</li>
<li><b>indoklas</b> — egy mondat. Aláírás indoklás nélkül nem döntés.</li>
<li>Tételes területeken (kalkulátor, szepszis) az aláírás felsorolja, <b>melyik</b> konstanst vagy küszöböt vetették össze; ami kimarad, arra nem terjed ki.</li>
<li>A kérdőív-licenc az egyetlen <b>lejáró</b> aláírás: dátumhoz kötött, a megújítás külön aláírás.</li></ul>
<h2 class="lap">6. Minták</h2>
<h3>Kijelölő és elfogadó nyilatkozat</h3>
${urlap([["Szerep (regiszterkulcs)"], ["Kijelölt személy neve, beosztása"], ["Helyettes neve, beosztása"], ["Hatókör — területek"], ["Kezdő nap · felülvizsgálat napja"],
  ["Összeférhetetlenségi nyilatkozat", "<small>„A hatókörbe tartozó területeken nem vagyok fejlesztő, és a hitelesítendő forrásokkal nem állok szerzői vagy pénzügyi érdekeltségben.”</small>"],
  ["Kijelölő neve, beosztása"], ["Kijelölő aláírása · dátum", "", true], ["Kijelölt elfogadó aláírása · dátum", "", true], ["Helyettes elfogadó aláírása · dátum", "", true]])}
<h3>Aláírási jegyzőkönyv (ülés)</h3>
${urlap([["Terület · tétel"], ["A normatív mag lenyomata"], ["Döntés (átvesszük · átalakítva · nem vesszük át)"], ["Indoklás (egy mondat)", "", true], ["Aláírók — név, szerep, dátum", "", true], ["Dokumentum-hivatkozás (jegyzőkönyv száma)"], ["Rögzítés a regiszterben (fájl, commit)"]])}
</body></html>`;

writeFileSync(`${KI}/OGDOC-alairasi-rend.html`, html);
const b = await chromium.launch({ executablePath: process.env.OGDOC_CHROMIUM ?? "/opt/pw-browsers/chromium-1194/chrome-linux/chrome" });
const p = await b.newPage();
await p.setContent(html, { waitUntil: "load" });
await p.pdf({ path: `${KI}/OGDOC-alairasi-rend.pdf`, format: "A4", printBackground: true, preferCSSPageSize: true });
if (process.argv.includes("--kep")) { await p.setViewportSize({ width: 900, height: 1200 }); await p.screenshot({ path: `${process.env.KEP_DIR ?? KI}/alairasi-rend.png`, fullPage: true }); }
await b.close();
console.log(`→ ${KI}/OGDOC-alairasi-rend.pdf`);
