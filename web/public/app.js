/**
 * A felület.
 *
 * A LÉNYEG VÁLTOZATLAN: ez a fájl NEM tud egyetlen mezőnevet, egységet,
 * tartományt, kódlistát — és mostantól MODULCÍMET sem. Mindent az
 * `/api/formspec` mond meg, ami a regiszterből generálódik. Új változó vagy új
 * modul felvételéhez ezt a fájlt nem kell módosítani.
 *
 * AMI ÚJ: a 46 modul csukható szakasz, bal oldalt navigátor, felül kereső.
 * A régi felület egyetlen 56 000 pixeles lap volt, navigáció nélkül — és a
 * modulok fejléce a nyers kulcs volt (`hx.repro`), mert a névnek nem volt
 * helye. Most van: a regiszterben.
 */

import { elozmenyAblak } from "/elozmeny.js";
import { laborAdmin } from "./labor-admin.js";

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

/* ── NYELV ────────────────────────────────────────────────────────────
   A felület saját szövegei lefordíthatók. A KLINIKAI TARTALOM nem: ha egy
   címkének nincs célnyelvi alakja, a forrásnyelvi jelenik meg — MEGJELÖLVE. */
let I18N = { lang: "hu", sourceLang: "hu", strings: {}, coverage: null, coverages: [] };
const T = (k, vars) => {
  const text = I18N.strings[k] ?? `⟨${k}⟩`;
  return vars ? text.replace(/\{(\w+)\}/g, (m, n) => (n in vars ? vars[n] : m)) : text;
};

function strong(text) {
  const b = document.createElement("b");
  b.textContent = String(text);
  return b;
}

/** Szótári mondat + DOM-csomópontok, innerHTML nélkül. */
function fillNodes(el, template, vars) {
  el.textContent = "";
  for (const part of template.split(/(\{\w+\})/)) {
    const key = part.startsWith("{") && part.endsWith("}") ? part.slice(1, -1) : null;
    if (key && key in vars) {
      const v = vars[key];
      el.append(v instanceof Node ? v : document.createTextNode(String(v)));
    } else if (part) {
      el.append(document.createTextNode(part));
    }
  }
}

function langOf() {
  return new URLSearchParams(location.search).get("lang")
    || tarolo("ogdoc.lang") || "hu";
}

/** localStorage — try/catch-ben, mert privát ablakban vagy tiltott tárolónál dob. */
function tarolo(k, v) {
  try {
    if (v === undefined) return localStorage.getItem(k);
    localStorage.setItem(k, v);
  } catch { return null; }
}

function srcMark() {
  const m = document.createElement("span");
  m.className = "srclang";
  m.textContent = I18N.sourceLang.toUpperCase();
  m.title = T("app.sourceExplain");
  return m;
}

function applyStaticStrings() {
  for (const el of $$("[data-i18n]")) el.textContent = T(el.dataset.i18n);
  for (const el of $$("[data-i18n-label]")) el.setAttribute("aria-label", T(el.dataset.i18nLabel));
  for (const el of $$("[data-i18n-placeholder]")) el.placeholder = T(el.dataset.i18nPlaceholder);
  for (const el of $$("[data-i18n-title]")) el.title = T(el.dataset.i18nTitle);
  document.documentElement.lang = I18N.lang;
}

/* ── A BEJELENTKEZETT FELHASZNÁLÓ — a kiszolgáló mondja meg, HttpOnly sütiből. */
let EN = null;

async function api(path, init = {}) {
  const r = await fetch(path, { ...init, credentials: "same-origin" });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) {
    const err = new Error(body.error || `${path}: ${r.status}`);
    err.status = r.status;
    err.kind = body.kind;
    err.body = body;
    throw err;
  }
  return body;
}

const postJson = (path, adat) => api(q(path), {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(adat) });

/** Melyik eset van nyitva. Az oldal életében NEM változik: másik eset másik oldalbetöltés. */
const ESET = new URLSearchParams(location.search).get("eset");
/** Minden írás kimondja, melyik esetre szól. */
const esetPost = (path, adat) => postJson(path, { eset: ESET, ...adat });
function esetUrl(eset, mezo) {
  const u = new URL("/", location.href);
  u.searchParams.set("eset", eset);
  if (mezo) u.searchParams.set("mezo", mezo);
  return u.pathname + u.search;
}

function showDenied(e) { const b = $("#denied"); if (b) { b.textContent = e.message; b.hidden = false; } }
function clearDenied() { const b = $("#denied"); if (b) b.hidden = true; }

let SPEC = [];
/** Mezőleírás azonosító szerint — a `paint()` ezt nézi, nem keres minden sornál. */
let FIELD_BY_ID = new Map();
/** Az utoljára ELFOGADOTT érték mezőnként — elutasításkor ide állunk vissza. */
const LAST = new Map();

/* ── ŰRLAP ────────────────────────────────────────────────────────────── */

function control(f) {
  if (f.control === "select" || f.control === "tristate") {
    const el = document.createElement("select");
    el.append(new Option("—", ""));
    for (const o of f.options ?? []) el.append(new Option(o.label + (o.unknown ? " ⃰" : ""), String(o.code)));
    return el;
  }
  if (f.control === "checkbox") {
    const el = document.createElement("input");
    el.type = "checkbox";
    return el;
  }
  const el = document.createElement("input");
  el.type = f.control === "number" ? "number"
    : f.control === "date" ? "date"
    : f.control === "datetime" ? "datetime-local" : "text";
  if (f.control === "readonly") { el.type = "text"; el.readOnly = true; }
  if (f.min != null) el.min = f.min;
  if (f.max != null) el.max = f.max;
  if (f.step != null) el.step = f.step;
  return el;
}

/* ── TÖBBVÁLASZTÁSOS MEZŐ — kereső és levehető címkék ───────────────────
   A regiszter `coded-multi` mezőihez. A legördülő egyetlen kódot küldött,
   amit a mag joggal utasított el: a mező LISTÁT vár. */
const opcioCim = (f, kod) => (f.options ?? []).find((o) => o.code === kod)?.label ?? String(kod);

/** Kész értéket ír ki: többválasztásosnál minden kód feliratát. */
const ertekCim = (f, v) => f ? (Array.isArray(v) ? v : [v]).map((k) => opcioCim(f, k)).join(", ") : JSON.stringify(v);

function multiMezo(f, row, ment) {
  const el = document.createElement("div");
  el.className = "multi";
  const cimkek = document.createElement("div");
  cimkek.className = "cimkek";
  const inp = document.createElement("input");
  inp.type = "search";
  inp.placeholder = T("multi.add");
  inp.setAttribute("aria-label", `${f.label}: ${T("multi.add")}`);
  const talalat = document.createElement("div");
  talalat.className = "talalat";
  talalat.hidden = true;
  let kodok = [];

  const keres = () => {
    const s = norm(inp.value.trim());
    talalat.textContent = "";
    talalat.hidden = !s;
    if (!s) return;
    const jo = (f.options ?? [])
      .filter((o) => !kodok.includes(o.code) && norm(o.label).includes(s)).slice(0, 8);
    for (const o of jo) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = o.label;
      b.addEventListener("click", () => { inp.value = ""; keres(); ment([...kodok, o.code]); inp.focus(); });
      talalat.append(b);
    }
    if (!jo.length) talalat.textContent = T("multi.noMatch");
  };
  inp.addEventListener("input", keres);
  inp.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); talalat.querySelector("button")?.click(); }
    if (e.key === "Escape") { inp.value = ""; keres(); }
  });

  el.allit = (uj) => {
    kodok = Array.isArray(uj) ? uj : [];
    cimkek.textContent = "";
    for (const k of kodok) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "cimke";
      b.textContent = `${opcioCim(f, k)} ×`;
      b.setAttribute("aria-label", `${T("multi.remove")} ${opcioCim(f, k)}`);
      b.addEventListener("click", () => ment(kodok.filter((x) => x !== k)));
      cimkek.append(b);
    }
  };
  el.append(cimkek, inp, talalat);
  return el;
}

/* ── PÉLDÁNYOSÍTOTT MEZŐ — a névsor minden elemére egy sor ──────────────── */
function scopedMezo(f, row) {
  const el = document.createElement("div");
  el.className = "peldanyok";
  let elozo = null;
  el.allit = (nevsor, ertekek) => {
    const kulcs = JSON.stringify([nevsor, [...ertekek]]);
    if (kulcs === elozo) return;
    elozo = kulcs;
    el.textContent = "";
    const forras = FIELD_BY_ID.get(f.scopedBy.roster);
    if (!nevsor.length) {
      el.textContent = `${T("scoped.empty")} ${forras?.label ?? f.scopedBy.roster}`;
      return;
    }
    for (const scope of nevsor) {
      const sor = document.createElement("div");
      sor.className = "peldany";
      const nev = document.createElement("span");
      nev.textContent = forras ? opcioCim(forras, scope) : scope;
      sor.append(nev);
      if (f.control === "multi") {
        const m = multiMezo(f, row, (v) => ment(f, v, row, scope));
        m.allit(ertekek.get(scope));
        sor.append(m);
      } else {
        const c = control(f);
        c.setAttribute("aria-label", `${f.label}: ${nev.textContent}`);
        const regi = ertekek.has(scope) ? mezoErtek(c, ertekek.get(scope)) : "";
        c.value = regi;
        c.addEventListener("change", async () => {
          const v = parseValue(f, c);
          if (v === null || !(await ment(f, v, row, scope))) c.value = regi;
        });
        sor.append(c);
      }
      el.append(sor);
    }
  };
  return el;
}

function parseValue(f, el) {
  if (f.control === "checkbox") return el.checked;
  const raw = el.value;
  if (raw === "") return null;
  if (f.control === "number") return Number(raw);
  // IDŐZÓNÁVAL küldjük: a nyers helyi időt a kiszolgáló a SAJÁT zónájában
  // olvasná, és a panasz kezdete órákat csúszna.
  if (f.control === "datetime") return new Date(raw).toISOString();
  if (f.control === "select" || f.control === "tristate") {
    const o = (f.options ?? []).find((x) => String(x.code) === raw);
    return o ? o.code : raw;
  }
  return raw;
}

function mezoSor(f) {
  const row = document.createElement("div");
  row.className = "field";
  row.dataset.id = f.id;

  const lab = document.createElement("div");
  lab.className = "label";
  const b = document.createElement("b");
  b.textContent = f.label + (f.unit ? `  [${f.unit}]` : "");
  lab.append(b);
  if (f.labelFallback) { b.append(srcMark()); row.classList.add("srcfallback"); }

  const id = document.createElement("span");
  id.className = "id";
  id.textContent = f.id;
  id.title = T("form.openDoc");
  id.addEventListener("click", () => showDoc(f.id));
  lab.append(id);

  if (f.openedBy) row.classList.add("detail");

  const tags = [];
  if (f.phi) tags.push(["phi", T("tag.phi")]);
  if (f.finding) tags.push(["finding", T("tag.finding")]);
  if (f.patientEntry) tags.push(["pat", T("tag.patientEntry")]);
  if (f.control === "readonly") tags.push(["derived", T("tag.derived")]);
  if (f.prefillable) tags.push(["", T("tag.prefillable")]);
  if (tags.length) {
    const small = document.createElement("small");
    for (const [cls, text] of tags) {
      const t = document.createElement("span");
      t.className = "tag " + cls;
      t.textContent = text;
      small.append(t);
    }
    lab.append(small);
  }
  // A SÚGÓ EGY (i) IKON MÖGÖTT: ráállva vagy fókuszálva látszik. A mérési
  // útmutató és a buktatók hosszúak; a lap átfuthatósága fontosabb, mint hogy
  // minden mező alatt ott legyen — de egy mozdulatra ott van, nem veszett el.
  if (f.hint) {
    const info = document.createElement("span");
    info.className = "info";
    info.tabIndex = 0;
    info.setAttribute("role", "note");
    info.setAttribute("aria-label", T("field.hint"));
    info.textContent = "i";
    const tip = document.createElement("span");
    tip.className = "tip";
    tip.id = "tip_" + f.id;
    tip.textContent = f.hint;
    if (f.hintFallback) tip.append(" ", srcMark());
    info.setAttribute("aria-describedby", tip.id);
    info.append(tip);
    b.append(info);
  }
  row.append(lab);

  const el = f.scopedBy ? scopedMezo(f, row)
    : f.control === "multi" ? multiMezo(f, row, (v) => ment(f, v, row))
    : control(f);
  el.id = "f_" + f.id;
  if (f.scopedBy || f.control === "multi") {
    // a saját eseményeit maga kezeli
  } else if (f.control === "readonly") {
    el.placeholder = f.computed?.inputs?.length
      ? T("calc.waitingFor") + " " + f.computed.inputs.join(", ") : "";
    el.title = f.computed?.explain ?? "";
  } else {
    el.addEventListener("change", () => send(f, el, row));
  }
  row.append(el);
  // Kereséshez: a címke és az azonosító ékezettelen, kisbetűs alakja.
  row.dataset.kereso = norm(f.label + " " + f.id);
  if (f.fn) row.dataset.fn = f.fn;
  return row;
}

/** Egy modul szakasza: fejléc (gomb) + mezők. */
function modulSzakasz(sec) {
  const s = document.createElement("section");
  s.className = "mod";
  s.dataset.modul = sec.module;
  s.id = "mod-" + sec.module.replace(/\./g, "-");

  const fej = document.createElement("button");
  fej.type = "button";
  fej.className = "mod-fej";
  fej.setAttribute("aria-expanded", "false");
  fej.setAttribute("aria-controls", s.id + "-mezok");

  const nyil = document.createElement("span");
  nyil.className = "mod-nyil";
  nyil.setAttribute("aria-hidden", "true");
  nyil.textContent = "▼";

  const cimsor = document.createElement("div");
  cimsor.className = "mod-cimsor";
  const cim = document.createElement("span");
  cim.className = "mod-cim";
  cim.textContent = sec.title;
  // A CÍM NINCS A REGISZTERBEN — a nyers kulcs látszik, JELÖLVE.
  if (sec.titleFallback) { cim.append(srcMark()); cim.title = T("mod.titleFallback"); }
  const kulcs = document.createElement("span");
  kulcs.className = "mod-kulcs";
  kulcs.textContent = sec.module;
  kulcs.title = T("mod.keyExplain");
  cimsor.append(cim, kulcs);
  if (sec.description) {
    const le = document.createElement("span");
    le.className = "mod-leiras";
    le.textContent = sec.description;
    cimsor.append(le);
  }

  const db = document.createElement("span");
  db.className = "mod-db";
  db.textContent = T("mod.fields", { m: sec.fields.length });

  fej.append(nyil, cimsor, db);
  fej.addEventListener("click", () => modulNyit(sec.module, !s.hasAttribute("open")));

  if (sec.virtual) { s.dataset.virtualis = ""; kulcs.title = T("fn.virtual"); }

  const mezok = document.createElement("div");
  mezok.className = "mezok";
  mezok.id = s.id + "-mezok";
  if (sec.functions) mezok.append(fulsor(sec), kezdolap(sec));
  const lista = document.createElement("div");
  lista.className = "mezolista";
  for (const f of sec.fields) lista.append(mezoSor(f));
  mezok.append(lista);

  s.append(fej, mezok);
  return s;
}

/* ── FŐ FUNKCIÓK — a modul kezdőlapja, aztán a fülek ────────────────────
   A funkció ADAT (registry/felulet/funkciok.json). A modul nyitáskor a fő
   funkcióit mutatja csempékként; egy csempe egy fül, és csak annak mezői
   látszanak. „Minden mező” a régi, teljes lista. Az állapot a néző
   böngészőjéé (ogdoc.funkcio), a keresés ideiglenesen mindent mutat. */
let FN_AKTIV = {};
function fnAllapotBetolt() { try { FN_AKTIV = JSON.parse(tarolo("ogdoc.funkcio") || "{}"); } catch { FN_AKTIV = {}; } }
function fnCim(fn) { return fn.title ?? T("fn.other"); }

function fulsor(sec) {
  const sor = document.createElement("div");
  sor.className = "mod-fulek";
  sor.setAttribute("role", "tablist");
  const ful = (key, cim, extra) => {
    const b = document.createElement("button");
    b.type = "button"; b.className = "ful" + (extra ? " " + extra : ""); b.dataset.fn = key;
    b.setAttribute("role", "tab");
    b.append(typeof cim === "string" ? document.createTextNode(cim) : cim);
    b.addEventListener("click", () => funkcioValaszt(sec.module, key, true));
    return b;
  };
  sor.append(ful("", "⌂ " + T("fn.start"), "ful-kezdo"));
  for (const fn of sec.functions) {
    const cim = document.createDocumentFragment();
    cim.append(fnCim(fn));
    if (fn.titleFallback) cim.append(srcMark());
    const db = document.createElement("span"); db.className = "ful-db"; db.dataset.fnDb = fn.key;
    cim.append(" ", db);
    const b = ful(fn.key, cim, fn.planned ? "tervezett" : "");
    if (fn.planned) b.title = T("fn.planned");
    sor.append(b);
  }
  sor.append(ful("*", T("fn.all"), "ful-mind"));
  return sor;
}

function kezdolap(sec) {
  const lap = document.createElement("div");
  lap.className = "mod-kezdo";
  for (const fn of sec.functions) {
    const cs = document.createElement("button");
    cs.type = "button"; cs.className = "csempe" + (fn.planned ? " tervezett" : ""); cs.dataset.fn = fn.key;
    const b = document.createElement("b"); b.textContent = fnCim(fn);
    if (fn.titleFallback) b.append(srcMark());
    const db = document.createElement("span"); db.className = "db"; db.dataset.fnDb = fn.key;
    db.textContent = fn.planned ? T("fn.planned") : T("fn.fields", { n: fn.fields.length });
    cs.append(b, db);
    if (fn.description) { const le = document.createElement("small"); le.textContent = fn.description; cs.append(le); }
    cs.addEventListener("click", () => funkcioValaszt(sec.module, fn.key, true));
    lap.append(cs);
  }
  return lap;
}

/** Melyik funkció látszik: "" kezdőlap · "*" minden mező · kulcs. */
function funkcioValaszt(modul, key, ment) {
  const s = document.querySelector(`.mod[data-modul="${CSS.escape(modul)}"]`);
  if (!s || !s.querySelector(".mod-fulek")) return;
  s.dataset.fn = key;
  for (const b of s.querySelectorAll(".ful")) b.setAttribute("aria-selected", String(b.dataset.fn === key));
  const kezdo = s.querySelector(".mod-kezdo");
  if (kezdo) kezdo.hidden = key !== "";
  for (const row of s.querySelectorAll(".mezolista .field")) {
    row.classList.toggle("fn-rejtett", key === "" || (key !== "*" && (row.dataset.fn ?? "egyeb") !== key));
  }
  for (const b of $$(`.nav-alsor[data-modul="${CSS.escape(modul)}"] .nav-al`)) {
    b.toggleAttribute("aria-current", b.dataset.fn === key);
  }
  if (ment) { FN_AKTIV[modul] = key; tarolo("ogdoc.funkcio", JSON.stringify(FN_AKTIV)); }
}
function funkcioVisszaallit() {
  for (const s of $$(".mod")) if (s.querySelector(".mod-fulek")) funkcioValaszt(s.dataset.modul, FN_AKTIV[s.dataset.modul] ?? "", false);
}
/** Kereséshez és a galériához: minden funkció minden mezője. */
function funkcioMind() {
  for (const s of $$(".mod")) if (s.querySelector(".mod-fulek")) funkcioValaszt(s.dataset.modul, "*", false);
}
window.OGDOC = { ...(window.OGDOC ?? {}), mindenMezo: funkcioMind, funkcio: funkcioValaszt };

function renderForm(spec) {
  const root = $("#sections");
  root.textContent = "";
  FIELD_BY_ID = new Map(spec.flatMap((s) => s.fields).map((f) => [f.id, f]));
  for (const sec of spec) root.append(modulSzakasz(sec));
  const mit = $("#idosorMit"), volt = mit.value;
  mit.replaceChildren(new Option("—", ""), ...[...FIELD_BY_ID.values()].filter((f) => f.idosoros)
    .map((f) => new Option(f.label + (f.unit ? ` (${f.unit})` : ""), f.id)));
  mit.value = volt;
  navigatorEpit(spec);
  nyitasVisszaallit(spec);
  fnAllapotBetolt();
  funkcioVisszaallit();
  feladatSorEpit();
  figyeloIndit();
}

/* ── FELADATPROFILOK — mi van nyitva és elöl ─────────────────────────
   A profil ADAT (registry/felulet/feladatprofilok.json). A felület csak
   annyit tud: egy profil modulkulcsok és segédpanelek sorrendje. A választás
   ezé a böngészőé (ogdoc.feladat); az alapértelmezés a bejelentkezett
   felhasználó élő megbízásának csoportjából jön, de bármikor átváltható —
   a feladat nem a munkakör, hanem az, amit épp csinál. */
let FELADATOK = { profilok: [], alap: {} };
let FELADAT = null;   // profil id, "" = betegút (minden modul), null = még nincs döntés

function feladatProfil() { return FELADATOK.profilok.find((p) => p.id === FELADAT) || null; }

function feladatSorEpit() {
  const sor = $("#feladatSor"), lista = $("#feladatLista");
  if (!sor || !FELADATOK.profilok.length) return;
  lista.textContent = "";
  const chip = (id, cim, fallback) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "chip";
    b.dataset.feladat = id;
    b.textContent = cim;
    if (fallback) b.append(srcMark());
    b.addEventListener("click", () => feladatValaszt(id, true));
    return b;
  };
  lista.append(chip("", T("feladat.all"), false));
  for (const p of FELADATOK.profilok) lista.append(chip(p.id, p.title, p.titleFallback));
  sor.hidden = false;
  feladatJelol();
}

/** Csak a jelölés: chip, navigátor, segédpanelek sorrendje. Nem nyit modult. */
function feladatJelol() {
  const p = feladatProfil();
  const modulok = new Set(p?.modulok ?? []);
  for (const b of $$(".chip[data-feladat]")) b.setAttribute("aria-pressed", String(b.dataset.feladat === (FELADAT ?? "")));
  for (const b of $$(".nav-tetel")) {
    b.classList.toggle("feladat", modulok.has(b.dataset.modul));
    b.classList.toggle("mas", Boolean(p) && !modulok.has(b.dataset.modul));
  }
  const le = $("#feladatLeiras");
  if (p?.description) { le.textContent = p.description; le.hidden = false; } else le.hidden = true;
  const db = $("#feladatDb");
  const van = SPEC.filter((s) => modulok.has(s.module)).length;
  db.textContent = p ? T("feladat.opened", { n: van }) : T("feladat.explain");
  // A segédpanelek sorrendje: a profil által elöl kértek, aztán a többi —
  // DOM-mozgatás, hogy a fókusz-sorrend is kövesse a képernyőt.
  const aside = document.querySelector("aside.seged");
  if (aside) {
    const elol = p?.seged ?? [];
    for (const id of [...elol, ...[...aside.children].map((c) => c.id).filter((id) => !elol.includes(id))]) {
      const el = document.getElementById(id);
      if (el) { aside.append(el); el.toggleAttribute("data-elol", elol.includes(id)); }
    }
  }
}

/** A választás: pontosan a profil moduljai nyílnak, a többi csukódik. */
function feladatValaszt(id, gorget) {
  FELADAT = id;
  tarolo("ogdoc.feladat", id);
  const p = feladatProfil();
  if (p) {
    const modulok = new Set(p.modulok);
    for (const s of SPEC) modulNyit(s.module, modulok.has(s.module), false);
    nyitasMent();
    if (gorget) {
      const elso = SPEC.find((s) => modulok.has(s.module));
      document.querySelector(`.mod[data-modul="${CSS.escape(elso?.module ?? "")}"]`)
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  } else {
    // Betegút: minden modul a regiszter sorrendjében, az első nyitva.
    for (const s of SPEC) modulNyit(s.module, s === SPEC[0], false);
    nyitasMent();
  }
  feladatJelol();
}

/** Az alapértelmezés a bejelentkezés UTÁN dől el — addig nincs csoport. */
function feladatAlap() {
  if (FELADAT !== null) return;
  const mentett = tarolo("ogdoc.feladat");
  if (mentett !== null && (mentett === "" || FELADATOK.profilok.some((p) => p.id === mentett))) {
    FELADAT = mentett; feladatJelol(); return;
  }
  // Az ELSŐ olyan élő megbízás dönt, amelynek csoportjához van profil — nem
  // az első megbízás. A rendszergazdai megbízás rendszerint az első a
  // listában, és annak nincs profilja: ha az döntene, a klinikai megbízás
  // mellette sosem szólalna meg.
  const alap = (EN?.elo ?? []).map((m) => FELADATOK.alap[m.csoport]).find(Boolean) ?? null;
  if (alap) feladatValaszt(alap, false); else { FELADAT = ""; feladatJelol(); }
}

/* ── NYITÁS / CSUKÁS — az állapot ezé a böngészőé, nem a rendszeré. */
function nyitottak() {
  try { return new Set(JSON.parse(tarolo("ogdoc.nyitva") || "[]")); } catch { return new Set(); }
}
function nyitasMent() {
  tarolo("ogdoc.nyitva", JSON.stringify($$(".mod[open]").map((m) => m.dataset.modul)));
}
function modulNyit(kulcs, nyit, ment = true) {
  const s = document.querySelector(`.mod[data-modul="${CSS.escape(kulcs)}"]`);
  if (!s) return;
  s.toggleAttribute("open", nyit);
  s.querySelector(".mod-fej").setAttribute("aria-expanded", String(nyit));
  const alsor = document.querySelector(`.nav-alsor[data-modul="${CSS.escape(kulcs)}"]`);
  if (alsor) alsor.hidden = !nyit;
  if (ment) nyitasMent();
}
function nyitasVisszaallit(spec) {
  const volt = nyitottak();
  const van = spec.some((s) => volt.has(s.module));
  for (const s of spec) modulNyit(s.module, van ? volt.has(s.module) : s === spec[0], false);
}
function mindNyit(nyit) {
  for (const s of SPEC) modulNyit(s.module, nyit, false);
  nyitasMent();
}

/* ── NAVIGÁTOR ────────────────────────────────────────────────────────── */
function navigatorEpit(spec) {
  const root = $("#navList");
  root.textContent = "";
  let utolsoCsoport = null, tarto = null;
  for (const sec of spec) {
    if (sec.group !== utolsoCsoport) {
      utolsoCsoport = sec.group;
      tarto = document.createElement("div");
      tarto.className = "nav-csoport";
      const h = document.createElement("div");
      h.className = "nav-csoport-cim";
      h.textContent = sec.groupTitle;
      tarto.append(h);
      root.append(tarto);
    }
    const b = document.createElement("button");
    b.type = "button";
    b.className = "nav-tetel";
    b.dataset.modul = sec.module;
    const nev = document.createElement("span");
    nev.className = "nev";
    nev.textContent = sec.title;
    const db = document.createElement("span");
    db.className = "db";
    db.textContent = String(sec.fields.length);
    b.append(nev, db);
    b.addEventListener("click", () => {
      modulNyit(sec.module, true);
      document.querySelector(`.mod[data-modul="${CSS.escape(sec.module)}"]`)
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
      if (matchMedia("(max-width: 900px)").matches) fiokNyit(false);
    });
    tarto.append(b);
    // A FA: nyitott modul alatt a fő funkciói — egy kattintás a funkcióra.
    if (sec.functions) {
      const al = document.createElement("div");
      al.className = "nav-alsor"; al.dataset.modul = sec.module; al.hidden = true;
      for (const fn of sec.functions) {
        const ab = document.createElement("button");
        ab.type = "button"; ab.className = "nav-al" + (fn.planned ? " tervezett" : ""); ab.dataset.fn = fn.key;
        const nev = document.createElement("span"); nev.className = "nev"; nev.textContent = fnCim(fn);
        const db = document.createElement("span"); db.className = "db"; db.dataset.fnDb = fn.key; db.textContent = String(fn.fields.length);
        ab.append(nev, db);
        ab.addEventListener("click", () => {
          modulNyit(sec.module, true);
          funkcioValaszt(sec.module, fn.key, true);
          document.querySelector(`.mod[data-modul="${CSS.escape(sec.module)}"]`)
            ?.scrollIntoView({ behavior: "smooth", block: "start" });
          if (matchMedia("(max-width: 900px)").matches) fiokNyit(false);
        });
        al.append(ab);
      }
      tarto.append(al);
    }
  }
}

/** Melyik modul van a képernyőn — a navigátorban ez az aktív. */
let FIGYELO = null;
function figyeloIndit() {
  FIGYELO?.disconnect();
  FIGYELO = new IntersectionObserver((entries) => {
    const lathato = entries.filter((e) => e.isIntersecting)
      .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
    if (!lathato) return;
    for (const b of $$(".nav-tetel")) {
      b.toggleAttribute("aria-current", b.dataset.modul === lathato.target.dataset.modul);
      if (b.hasAttribute("aria-current")) b.setAttribute("aria-current", "true");
    }
  }, { rootMargin: "-56px 0px -60% 0px", threshold: 0 });
  for (const m of $$(".mod")) FIGYELO.observe(m);
}

function fiokNyit(nyit) {
  const n = $("#navigator");
  n.toggleAttribute("data-nyitva", nyit);
  $("#navToggle").setAttribute("aria-expanded", String(nyit));
}

/* ── KERESÉS a 893 mező között ───────────────────────────────────────── */
const norm = (s) => String(s).toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");

function keres(q) {
  const kereses = norm(q.trim());
  const ki = $("#keresoDb");
  if (!kereses) {
    for (const r of $$(".field.talalat")) r.classList.remove("talalat");
    for (const m of $$(".mod")) delete m.dataset.talalat;
    for (const b of $$(".nav-tetel.talalat")) b.classList.remove("talalat");
    ki.value = "";
    nyitasVisszaallit(SPEC);
    funkcioVisszaallit();
    return;
  }
  funkcioMind();
  let osszes = 0, modulok = 0;
  for (const m of $$(".mod")) {
    let db = 0;
    for (const r of m.querySelectorAll(".field")) {
      const van = r.dataset.kereso.includes(kereses);
      r.classList.toggle("talalat", van);
      if (van) db++;
    }
    m.dataset.talalat = String(db);
    if (db) { modulok++; osszes += db; }
    modulNyit(m.dataset.modul, db > 0, false);
    $(`.nav-tetel[data-modul="${CSS.escape(m.dataset.modul)}"]`)?.classList.toggle("talalat", db > 0);
  }
  ki.value = osszes ? T("nav.results", { n: osszes, m: modulok }) : T("nav.noResults");
}

/* ── ÍRÁS ─────────────────────────────────────────────────────────────── */
/** Mentés. Igaz, ha a rendszer elfogadta; ha nem, az ok a mező alatt látszik. */
async function ment(f, value, row, scope = null, t = null) {
  row.querySelectorAll(".err").forEach((n) => n.remove());
  const r = await esetPost("/api/value", { id: f.id, value, ...(scope ? { scope } : {}), ...(t ? { t } : {}) });
  if (!r.ok) {
    // Az ok látszódjon, ÉS a mező ne mutasson olyan értéket, amit a rendszer
    // nem tárol: az elutasított szám a mezőben hagyva rögzültnek látszik.
    const e = document.createElement("div");
    e.className = "err";
    e.append(document.createTextNode(`⚠ ${T("form.rejected")}: `));
    const msg = document.createElement("span");
    msg.textContent = r.error;
    e.append(msg);
    if (I18N.lang !== I18N.sourceLang) e.append(" ", srcMark());
    row.append(e);
    return false;
  }
  frissit(r);
  return true;
}

async function send(f, el, row) {
  const value = parseValue(f, el);
  if (value === null) return;
  if (await ment(f, value, row)) return;
  const prev = LAST.get(f.id);
  if (f.control === "checkbox") el.checked = prev === true;
  else el.value = prev == null ? "" : mezoErtek(el, prev);
}

/**
 * A KISZOLGÁLÓ VÁLASZA LAPOSAN ADJA A NÉZETET — nincs `view` kulcs.
 *
 * Három helyen hívtunk `paint(r.view)`-t: az írásnál, a javaslat
 * elfogadásánál és a megerősítésnél. Az írásnál ez tegnap derült ki (a
 * böngésző TypeError-t dobott, az érték mentődött, a képernyő nem frissült);
 * a másik kettő UGYANAZT a hibát hordozta, csak ritkábban futott. Egy helyen
 * van, hogy ne lehessen még egyszer háromfelé elrontani.
 */
function frissit(r) {
  paint(r);
  $("#entries").textContent = String(r.entries ?? 0);
  if (r.basis) $("#basis").textContent = r.basis;
  if (r.caseId) $("#caseId").textContent = r.caseId;
  for (const id of r.affected ?? []) {
    const t = document.querySelector(`.field[data-id="${CSS.escape(id)}"]`);
    if (t) { t.classList.remove("flash"); void t.offsetWidth; t.classList.add("flash"); }
  }
}

/* ── A MÉRT ÉRTÉK A SÁVON: ⊢──·──⊣ ────────────────────────────────────
   A mező alatt egy skála: a zárójel a sáv (referencia vagy kritikus küszöb —
   a kettő más színt kap), a pont a mért érték. A tartományon kívüli érték a
   zárójelen KÍVÜL ül, nem a szélére szorítva: a „kívül” látsszon. Minden
   szám a kiszolgálótól jön (view.meresek); ez a fájl csak pozíciót számol.
   A nyitott határ (null) esetén a rajzolt hossz csak megjelenítési
   segédlet — a felirat a valódi határt mondja. */
const SKALA_BEL = 0.6;   // a zárójel a sáv szélességének ennyi részét foglalja

function skalaPozicio(v, low, high) {
  // Virtuális határok nyitott végnél — CSAK a rajzhoz.
  let lo = low, hi = high;
  if (lo == null && hi == null) return null;
  if (lo == null) lo = hi > 0 ? 0 : hi - Math.abs(hi || 1);
  if (hi == null) hi = lo > 0 ? lo * 2 : lo + Math.abs(lo || 1);
  if (hi <= lo) return null;
  const rel = (v - lo) / (hi - lo);                       // 0..1 a sávon belül
  const p = (1 - SKALA_BEL) / 2 + rel * SKALA_BEL;        // a sáv a közepén ül
  return Math.min(0.985, Math.max(0.015, p));
}

/** Melyik reagens tartománya szerint olvastuk az értéket. */
const korhaziForras = (k) => T("meres.korhazi", { r: k.reagens }) + (k.jovahagyva ? "" : ` · ${T("tart.notApproved")}`);

/**
 * A ciklusfázis ott kérdezhető, ahol az olvasat múlik rajta, és a minta idejére
 * rögzül, nem a mostanira. A `mezo` az a doboz, ahová az elutasítás oka kerül.
 */
function fazisValaszto(fazis, mezo, tablaban = false) {
  const f = FIELD_BY_ID.get("ctx.cyclePhase");
  if (!f) return null;
  const l = document.createElement("label");
  l.className = "fazis";
  const el = control(f), kerdes = T("fazis.kerdes", { t: nap(fazis.t) });
  // A táblázatban a fejléc és a sor már kimondja, miről van szó.
  if (tablaban) el.setAttribute("aria-label", kerdes);
  else l.append(kerdes + " ");
  el.value = fazis.kod ?? "";
  el.addEventListener("change", async () => {
    if (!el.value || !await ment(f, el.value, mezo, null, fazis.t)) el.value = fazis.kod ?? "";
  });
  l.append(el);
  if (fazis.ciklusnap != null) elem(l, "span", "", T("fazis.ciklusnap", { n: fazis.ciklusnap }));
  return l;
}

function skalak(view) {
  for (const el of $$(".skala, .field > .fazis")) el.remove();
  for (const m of view.meresek ?? []) {
    const row = document.querySelector(`.field[data-id="${CSS.escape(m.id)}"]`);
    if (!row || m.value == null) continue;
    const sk = document.createElement("div");
    sk.className = "skala " + m.allapot + (m.korhazi ? " korhazi" : "");
    sk.title = m.miert;
    if (m.sav) {
      const p = skalaPozicio(m.value, m.sav.low, m.sav.high);
      const sav = document.createElement("span");
      sav.className = "skala-sav " + m.sav.fajta;
      sav.style.left = ((1 - SKALA_BEL) / 2) * 100 + "%";
      sav.style.width = SKALA_BEL * 100 + "%";
      sav.classList.toggle("nyitott-bal", m.sav.low == null);
      sav.classList.toggle("nyitott-jobb", m.sav.high == null);
      sk.append(sav);
      if (p != null) {
        const pont = document.createElement("span");
        pont.className = "skala-pont";
        pont.style.left = p * 100 + "%";
        sk.append(pont);
      }
      const felirat = document.createElement("span");
      felirat.className = "skala-felirat";
      const hatar = `${m.sav.low ?? "−∞"}–${m.sav.high ?? "∞"}`;
      felirat.textContent = `${m.value}${m.unit ? " " + m.unit : ""} · ${hatar} · ` +
        (m.korhazi ? korhaziForras(m.korhazi)
          : m.sav.fajta === "referencia" ? T("meres.referencia") : T("meres.kritikusSav")) +
        (m.kontextus ? ` · ${m.kontextus}` : "") +
        (m.verification && m.verification !== "primary" ? ` · ${m.verification}` : "");
      sk.append(felirat);
    } else {
      const felirat = document.createElement("span");
      felirat.className = "skala-felirat";
      felirat.textContent = `${m.value}${m.unit ? " " + m.unit : ""} · ${T("meres." + m.allapot)}` +
        (m.korhazi ? ` · ${m.hatar} · ${korhaziForras(m.korhazi)}` : "");
      sk.append(felirat);
    }
    row.append(sk);
    if (m.fazis) row.append(fazisValaszto(m.fazis, row) ?? "");
  }
}

/* ── TREND ÉS GYANÚ az érték mellett ──────────────────────────────────
   Ahol a mérés látszik (mező, munkalista), ott a pályája és a mérési hiba
   gyanúja is. A gyanút a mag mondja ki (view.gyanuk). */
function kisTrend(s) {
  const W = 72, H = 18, M = 3;
  const idok = s.pontok.map((p) => Date.parse(p.t)), ert = s.pontok.map((p) => p.value);
  const lo = Math.min(...ert), hi = Math.max(...ert), t0 = idok[0], t1 = idok.at(-1);
  const x = (t) => M + ((t - t0) / (t1 - t0)) * (W - 2 * M);
  const y = (v) => hi === lo ? H / 2 : H - M - ((v - lo) / (hi - lo)) * (H - 2 * M);
  const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, class: "kis-trend", "aria-hidden": "true" });
  svg.append(svgEl("polyline", { points: ert.map((v, i) => `${x(idok[i])},${y(v)}`).join(" ") }),
    svgEl("circle", { cx: x(t1), cy: y(ert.at(-1)), r: 2.5 }));
  return svg;
}

/** A `t` megadásakor a gyanú csak akkor látszik, ha épp arról a mérésről szól. */
function trendSor(view, id, t = null) {
  const s = view.idosorok.find((x) => x.id === id);
  const g = view.gyanuk.find((x) => x.id === id && (t === null || x.t === t));
  if (!s && !g) return null;
  const d = document.createElement("div");
  d.className = "trend";
  if (s) {
    const e = s.pontok.at(-2);
    const elozo = document.createElement("span");
    elozo.textContent = T("trend.previous", { v: szam(e.value), t: mikor(e.t) });
    d.append(kisTrend(s), elozo);
  }
  if (g) {
    const jel = document.createElement("span");
    jel.className = "gyanu";
    jel.textContent = `${T("gyanu.jel")}: ` + g.okok.map((o) => T("gyanu." + o.ok, {
      a: o.sav?.[0] ?? "−∞", f: o.sav?.[1] ?? "∞",
      v: o.ok === "ugras" ? valtozasSzoveg(o.valtozas, o.egyseg) : szam(o.masik ?? 0),
    })).join("; ") + `. ${T("gyanu.teendo")}`;
    d.append(jel);
  }
  return d;
}

const nap = (t) => new Date(t).toLocaleDateString(I18N.lang);

/** Az átvett érték nem látszhat mai adatnak: a mező alatt ott a dátuma. */
function atvettJelek(view) {
  for (const el of $$(".field > .atvett")) el.remove();
  for (const v of view.values) {
    const sor = v.korabbi && document.querySelector(`.field[data-id="${CSS.escape(v.id)}"]`);
    if (sor) elem(sor, "div", "trend atvett", T("atvitel.jel", { t: nap(v.korabbi) }));
  }
}

/* ── EGY MEZŐ BEJEGYZÉSEI — és a téves visszavonása ──────────────────── */
/** Csak ott van gomb, ahol van mit megnézni; a levezetett mezőnek nincs bejegyzése. */
function bejegyzesGombok(view) {
  const van = new Set([...view.values, ...view.scoped].map((v) => v.id).concat(view.visszavont));
  for (const sor of $$(".field")) {
    const f = FIELD_BY_ID.get(sor.dataset.id), regi = sor.querySelector(".label > .bejegyzesGomb");
    const kell = van.has(sor.dataset.id) && f && f.control !== "readonly";
    if (!kell) regi?.remove();
    else if (!regi) {
      const b = elem(sor.querySelector(".label"), "button", "bejegyzesGomb", T("bejegyzes.open"));
      b.type = "button";
      b.setAttribute("aria-label", `${T("bejegyzes.open")}: ${f.label}`);
      b.addEventListener("click", () => {
        const nyitva = sor.querySelector(".bejegyzesek");
        if (nyitva) nyitva.remove(); else bejegyzesMutat(f, sor);
        b.setAttribute("aria-expanded", String(!nyitva));
      });
      b.setAttribute("aria-expanded", "false");
    }
  }
}

/** A mező alatt nyílik, hogy az olvasó ne veszítse el a helyét. */
async function bejegyzesMutat(f, sor) {
  const lista = sor.querySelector(".bejegyzesek") ?? elem(sor, "div", "bejegyzesek");
  lista.textContent = "";
  elem(lista, "p", "hint", T("bejegyzes.note"));
  const r = await api(q(`/api/bejegyzesek?eset=${encodeURIComponent(ESET)}&id=${encodeURIComponent(f.id)}`))
    .catch((e) => ({ ok: false, error: e.message }));
  if (!r.ok) return void elem(lista, "div", "err", r.error);
  if (!r.bejegyzesek.length) elem(lista, "div", "hint", T("bejegyzes.none"));
  for (const b of r.bejegyzesek) {
    const v = b.visszavonva;
    const d = elem(lista, "div", "adv bejegyzes" + (v ? " visszavont" : ""));
    const hol = b.value.scope ? ` (${opcioCim(FIELD_BY_ID.get(f.scopedBy?.roster) ?? {}, b.value.scope)})` : "";
    elem(d, "div", "t ertek", ertekCim(f, b.value.value) + hol);
    elem(d, "div", "src", T("bejegyzes.by", { n: b.actor, t: mikor(b.at) }) +
      (f.idosoros && b.value.t !== b.at ? ` · ${T("bejegyzes.measured", { t: mikor(b.value.t) })}` : ""));
    if (v) { elem(d, "div", "t", T("bejegyzes.withdrawn", { n: v.actor, t: mikor(v.at), r: v.reason })); continue; }
    const gomb = elem(d, "button", "apro", T("bejegyzes.withdraw"));
    gomb.type = "button";
    gomb.addEventListener("click", () => {
      gomb.hidden = true;
      const u = elem(d, "form", "visszavonas");
      const c = elem(u, "label", null, T("bejegyzes.reason") + " ");
      const be = elem(c, "input");
      be.required = true; be.maxLength = 500;
      elem(u, "button", "apro", T("bejegyzes.sure")).type = "submit";
      be.focus();
      u.addEventListener("submit", async (ev) => {
        ev.preventDefault();
        u.querySelector("button").disabled = true;
        const w = await esetPost("/api/visszavonas", { id: f.id, bejegyzes: b.entryId, indok: be.value })
          .catch((e) => ({ ok: false, error: e.message }));
        if (!w.ok) { u.querySelector("button").disabled = false; u.querySelector(".err")?.remove(); elem(u, "div", "err", w.error); return; }
        // A mezőben ne maradjon ott a visszavont érték.
        const m = document.getElementById("f_" + f.id);
        if (m && "value" in m && f.control !== "readonly") m.value = "";
        LAST.delete(f.id);
        frissit(w);
        await bejegyzesMutat(f, sor);
      });
    });
  }
}

function trendek(view) {
  for (const el of $$(".field > .trend:not(.atvett)")) el.remove();
  for (const id of new Set([...view.idosorok, ...view.gyanuk].map((x) => x.id))) {
    document.querySelector(`.field[data-id="${CSS.escape(id)}"]`)?.append(trendSor(view, id));
  }
}

/* ── MUNKALISTA — három sor, egy szerkezet; a sorrendet a mag adja ────── */
function mezohozUgrik(id) {
  const sor = document.querySelector(`.field[data-id="${CSS.escape(id)}"]`);
  if (!sor) return;
  const modul = sor.closest(".mod").dataset.modul;
  modulNyit(modul, true);
  funkcioValaszt(modul, sor.dataset.fn ?? "*", true);
  // Behozott értéknél a szülő kérdés megválaszolatlan lehet, és a sor rejtve marad: aki ide ugrik, lássa.
  sor.hidden = false;
  sor.scrollIntoView({ block: "center" });
  sor.querySelector("input, select, button")?.focus({ preventScroll: true });
}

const MUNKA_SOROK = ["nyugtazatlan", "kintlevo", "atnezendo"];

function elem(szulo, tag, cls, szoveg) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (szoveg != null) n.textContent = szoveg;
  szulo.append(n);
  return n;
}

/** Egy tétel törzse: érték, trend és mérési gyanú, kor. Az eset és a közös lista is ezt írja ki. */
function munkaTetel(d, x, forras) {
  d.dataset.kulcs = x.kulcs;
  if (x.ertek) elem(d, "div", "t", x.ertek);
  const trend = x.fajta === "kritikus" || x.fajta === "beteg" ? trendSor(forras, x.mezo, x.ota) : null;
  if (trend) d.append(trend);
  elem(d, "div", "src", `${T("munka." + x.fajta)} · ` +
    T("munka.age", { n: idokoz(Math.max(0, Date.now() - Date.parse(x.ota)) / 86_400_000) }));
}

function munkalistaKiir(view) {
  const m = view.munkalista;
  const lista = $("#munkaList");
  const nyitva = lista.querySelector("details")?.open ?? false;
  lista.textContent = "";
  const sorok = MUNKA_SOROK;
  if (sorok.every((s) => !m[s].length)) elem(lista, "p", "hint", T("munka.empty"));
  for (const s of sorok) {
    if (!m[s].length) continue;
    elem(lista, "h3", "munka-sor", `${T("munka." + s)} (${m[s].length})`);
    for (const x of m[s]) {
      const d = elem(lista, "div", "adv munka");
      const cim = elem(d, "button", "munka-cim", x.cim);
      cim.type = "button";
      cim.addEventListener("click", () => mezohozUgrik(x.mezo));
      munkaTetel(d, x, view);
      if (s !== "nyugtazatlan") continue;
      const b = elem(d, "button", "apro", T("munka.ack"));
      b.type = "button";
      b.setAttribute("aria-label", `${T("munka.ack")}: ${x.cim}`);
      b.addEventListener("click", async () => {
        b.disabled = true;
        const r = await esetPost("/api/nyugta", { kulcs: x.kulcs }).catch((e) => ({ ok: false, error: e.message }));
        if (r.ok) return frissit(r);
        b.disabled = false;
        d.querySelector(".err")?.remove();
        elem(d, "div", "err", r.error);
      });
    }
    if (s === "nyugtazatlan") elem(lista, "p", "hint", T("munka.ackNote"));
  }
  if (m.nyugtazott.length) {
    const d = elem(lista, "details", "idosor-uj");
    d.open = nyitva;
    elem(d, "summary", "", T("munka.acked", { n: m.nyugtazott.length }));
    for (const x of m.nyugtazott) {
      elem(d, "div", "src", `${x.cim}${x.ertek ? " " + x.ertek : ""} · ${x.ki} · ${mikor(x.mikor)}`);
    }
  }
}

/* ── IDŐSOR — egy mérés, egy kis ábra ────────────────────────────────────
   A pontokat, az akkori sávot, a pályát és a delta-checket a mag adja; itt
   csak rajzolunk. Minden ábrához tartozik táblázat, mert a pont helye
   önmagában nem olvasható le pontosan. */
const SVGNS = "http://www.w3.org/2000/svg";
const svgEl = (nev, attr, szoveg) => {
  const e = document.createElementNS(SVGNS, nev);
  for (const [k, v] of Object.entries(attr)) e.setAttribute(k, v);
  if (szoveg != null) e.textContent = szoveg;
  return e;
};
const szam = (n, tizedes = 2) => n.toLocaleString(I18N.lang, { maximumFractionDigits: tizedes });
const mikor = (t) => new Date(t).toLocaleString(I18N.lang, {
  year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
/** Delta-változás előjellel: százalék, vagy fix lépésnél a változó egysége. */
const valtozasSzoveg = (v, egyseg, elojel = true) => T("delta.unit." + (egyseg ?? "percent"), {
  v: (elojel ? (v > 0 ? "+" : "−") : "") + szam(Math.abs(v), egyseg ? 1 : 0) });
function idokoz(nap) {
  if (nap >= 1) return T("delta.day", { n: szam(nap, 1) });
  if (nap * 24 >= 1) return T("delta.hour", { n: szam(nap * 24, 1) });
  return T("delta.minute", { n: szam(nap * 1440, 0) });
}

function idosorAbra(s) {
  const W = 300, H = 84, X0 = 8, X1 = 292, Y0 = 10, Y1 = 64;
  const idok = s.pontok.map((p) => Date.parse(p.t));
  const t0 = idok[0], t1 = idok.at(-1);
  // A skála a MÉRT értékeké és a hozzájuk tartozó véges sávhatároké.
  const mind = s.pontok.flatMap((p) => [p.value, p.sav?.low, p.sav?.high]).filter((v) => v != null);
  let lo = Math.min(...mind), hi = Math.max(...mind);
  const raHagy = (hi - lo || Math.abs(hi) || 1) * 0.08;
  lo -= raHagy; hi += raHagy;
  const x = (t) => X0 + ((t - t0) / (t1 - t0)) * (X1 - X0);
  const y = (v) => Y1 - ((v - lo) / (hi - lo)) * (Y1 - Y0);
  const elso = s.pontok[0], utolso = s.pontok.at(-1);
  const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, class: "idosor-abra", role: "img",
    "aria-label": `${s.label}: ${szam(elso.value)} (${mikor(elso.t)}) – ${szam(utolso.value)} (${mikor(utolso.t)})` });
  s.pontok.forEach((p, i) => {
    if (!p.sav) return;
    const bal = i ? (x(idok[i - 1]) + x(idok[i])) / 2 : X0 - 6;
    const jobb = i < idok.length - 1 ? (x(idok[i]) + x(idok[i + 1])) / 2 : X1 + 6;
    const fent = p.sav.high == null ? Y0 - 6 : y(p.sav.high);
    const lent = p.sav.low == null ? Y1 + 6 : y(p.sav.low);
    svg.append(svgEl("rect", { x: bal, y: fent, width: jobb - bal, height: Math.max(0, lent - fent), class: "sav" }));
  });
  svg.append(svgEl("polyline", { class: "vonal",
    points: s.pontok.map((p, i) => `${x(idok[i])},${y(p.value)}`).join(" ") }));
  s.pontok.forEach((p, i) => {
    const kor = svgEl("circle", { cx: x(idok[i]), cy: y(p.value), r: 4, class: "pont" });
    const celpont = svgEl("circle", { cx: x(idok[i]), cy: y(p.value), r: 12, class: "celpont" });
    celpont.append(svgEl("title", {}, `${szam(p.value)}${s.unit ? " " + s.unit : ""} · ${mikor(p.t)}`));
    svg.append(kor, celpont);
  });
  const nap = (t) => new Date(t).toLocaleDateString(I18N.lang, { month: "2-digit", day: "2-digit" });
  const ora = (t) => new Date(t).toLocaleTimeString(I18N.lang, { hour: "2-digit", minute: "2-digit" });
  const cimke = nap(t0) === nap(t1) && t1 - t0 < 86_400_000 ? ora : nap;
  svg.append(svgEl("text", { x: X0 - 6, y: H - 3 }, cimke(t0)),
    svgEl("text", { x: X1 + 6, y: H - 3, "text-anchor": "end" }, cimke(t1)));
  return svg;
}

function idosorTabla(s) {
  const d = document.createElement("details");
  d.dataset.sor = s.id;
  const o = document.createElement("summary");
  o.textContent = T("idosor.table");
  const t = document.createElement("table");
  const sor = (cellak, nev) => {
    const tr = t.insertRow();
    for (const c of cellak) { const e = document.createElement(nev); e.append(c); tr.append(e); }
  };
  const fazisos = s.pontok.some((p) => p.fazis);
  sor([T("idosor.when"), T("idosor.value"), T("idosor.band"), ...(fazisos ? [T("tart.phase")] : [])], "th");
  for (const p of [...s.pontok].reverse()) {
    sor([mikor(p.t), szam(p.value) + (p.provenance === "patient" ? ` (${T("idosor.patient")})` : ""),
      p.sav ? `${p.sav.low == null ? "" : szam(p.sav.low)}–${p.sav.high == null ? "" : szam(p.sav.high)}` : "?",
      ...(fazisos ? [(p.fazis && fazisValaszto(p.fazis, d, true)) ?? ""] : [])], "td");
  }
  d.append(o, t);
  return d;
}

function idosorKiir(view) {
  const lista = $("#idosorList");
  const nyitva = new Set([...lista.querySelectorAll("details[open]")].map((d) => d.dataset.sor));
  lista.textContent = "";
  $("#idosorNote").textContent = T(view.idosorok.length ? "idosor.note" : "idosor.empty");
  const doboz = (id) => {
    const d = document.createElement("div");
    d.className = "adv idosor";
    d.dataset.idosor = id;
    lista.append(d);
    return (cls, szoveg) => {
      const n = document.createElement("div");
      n.className = cls;
      n.append(szoveg);
      d.append(n);
      return n;
    };
  };
  const jel = (szoveg, fok) => {
    const k = document.createElement("span");
    k.className = "k " + fok;
    k.textContent = szoveg;
    return k;
  };
  for (const e of view.ellentmondok) {
    const resz = doboz(e.id);
    resz("t", jel(T("delta.conflict"), "urgent"));
    resz("t", strong(e.label));
    resz("t", e.eredmenyek.map((r) => `${r.ertek} (${mikor(r.t)})`).join(" → "));
    resz("t", T("delta.conflictNote"));
  }
  for (const s of view.idosorok) {
    const resz = doboz(s.id), u = s.pontok.at(-1), dc = s.delta;
    if (dc?.allapot === "kivul") resz("t", jel(T("delta.kivul"), "soon"));
    resz("t", strong(s.label)).append(` ${szam(u.value)}${s.unit ? " " + s.unit : ""}`);
    resz("abra", idosorAbra(s));
    if (s.palya) resz("t", T("idosor." + s.palya.irany, { n: s.palya.db }));
    if (dc?.allapot === "kivul") {
      resz("t", T(dc.egyseg ? "delta.detailStep" : "delta.detail", { v: valtozasSzoveg(dc.valtozas, dc.egyseg),
        i: idokoz(dc.nap), a: valtozasSzoveg(dc.hatar[0], dc.egyseg),
        f: valtozasSzoveg(dc.hatar[1], dc.egyseg, !dc.egyseg) }));
      resz("t", T(dc.csoport === "vitalis" ? "delta.actionVital" : "delta.action"));
      if (dc.szulesKozben) resz("t", T("delta.birth"));
      if (dc.alairatlan) resz("src", T("jelzes.alairatlan") + (dc.forras ? ` · ${T("jelzes.osszevetendo")} ${dc.forras}` : ""));
    } else if (dc && dc.nap > dc.maxNap) resz("src", T("delta.old", { n: dc.maxNap }));
    if (s.verification && s.verification !== "primary") resz("src", T("idosor.unchecked"));
    const korhazi = new Set(s.pontok.flatMap((p) => (p.korhazi ? [korhaziForras(p.korhazi)] : [])));
    for (const k of korhazi) resz("src", k);
    if (s.reagensValtas) resz("t", T("idosor.reagentChange"));
    if (s.fazisValtas) resz("t", T("fazis.valtas"));
    if (s.kihagyva) resz("src", T("idosor.skipped", { n: s.kihagyva }));
    const t = resz("tabla", idosorTabla(s)).firstChild;
    t.open = nyitva.has(s.id);
  }
}

$("#idosorForm").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const f = FIELD_BY_ID.get($("#idosorMit").value), nyers = $("#idosorMikor").value;
  if (!f || !nyers || $("#idosorErtek").value === "") return;
  if (await ment(f, Number($("#idosorErtek").value), ev.target, null, new Date(nyers).toISOString())) {
    $("#idosorErtek").value = "";
  }
});

/* ── ÁLLANDÓ KONTEXTUSFEJ ────────────────────────────────────────────────
   Terhes-e, hányadik hét, terminus, többes — mindig látszik, mert minden
   más ezen múlik. A címkék a regiszterből (FIELD_BY_ID), az értékek a
   nézetből; a felület csak formáz. Ha nincs kontextus, azt mondja ki. */
function terhessegiKor(het) {
  const w = Math.floor(het), d = Math.round((het - w) * 7);
  return T("ctx.weeksDays", { w, d: d === 7 ? 6 : d });
}
const KONTEXTUS_MEZOK = ["ctx.pregnant", "ctx.ga", "ctx.gaSource", "ctx.edd", "ctx.lmp", "ctx.multiple", "ctx.encounter"];
function kontextusKiir(view) {
  const csik = $("#kontextusCsik");
  if (!csik) return;
  const byId = new Map(view.values.map((v) => [v.id, v]));
  csik.textContent = "";
  const cim = document.createElement("span"); cim.className = "szemcsik"; cim.textContent = T("ctx.strip");
  csik.append(cim);
  let van = 0;
  for (const id of KONTEXTUS_MEZOK) {
    const f = FIELD_BY_ID.get(id), v = byId.get(id);
    if (!f || !v || v.value == null || v.value === "") continue;
    let ertek;
    if (id === "ctx.ga" && typeof v.value === "number") {
      ertek = terhessegiKor(v.value);
    } else if (f.options) {
      ertek = f.options.find((o) => String(o.code) === String(v.value))?.label ?? String(v.value);
    } else ertek = String(v.value).slice(0, 16).replace("T", " ");
    const t = document.createElement("span"); t.className = "ktx";
    const l = document.createElement("span"); l.className = "ktx-cim"; l.textContent = f.label;
    const e = document.createElement("b"); e.textContent = ertek;
    t.append(l, e); csik.append(t); van++;
  }
  if (!van) { const u = document.createElement("span"); u.className = "ktx-ures"; u.textContent = T("ctx.empty"); csik.append(u); }
  csik.hidden = false;
}

/** Látható haladás: kitöltött / látható / összes. A látható a click-open
 *  lánc után értendő — a rejtett mezőt nem várja senkitől. */
function haladKiir(view) {
  const box = $("#halad");
  if (!box) return;
  const kitoltott = new Set([...view.values, ...view.scoped].map((v) => v.id));
  let lathato = 0, kitoltve = 0;
  for (const row of $$(".field")) {
    if (row.hidden) continue;
    lathato++;
    if (kitoltott.has(row.dataset.id)) kitoltve++;
  }
  const t = FIELD_BY_ID.size;
  const szazalek = lathato ? Math.round((kitoltve / lathato) * 100) : 0;
  $("#haladCsik").style.width = szazalek + "%";
  box.querySelector("[role=progressbar]").setAttribute("aria-valuenow", String(szazalek));
  fillNodes($("#haladSzoveg"), T("halad.summary"), { n: strong(kitoltve), v: lathato, t });
  box.hidden = false;
}

/* ── MEGJELENÍTÉS ─────────────────────────────────────────────────────── */
function fill(boxSel, listSel, items, make) {
  const box = $(boxSel), list = $(listSel);
  list.textContent = "";
  box.hidden = items.length === 0;
  for (const it of items) list.append(make(it));
}

/** ISO-időbélyeg a mező saját alakjára — a datetime-local HELYI időt vár, Z nélkül. */
function mezoErtek(el, ertek) {
  const sz = String(ertek);
  if (el.type === "datetime-local") {
    const d = new Date(sz);
    if (Number.isNaN(d.getTime())) return "";
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  }
  if (el.type === "date") return sz.slice(0, 10);
  if (el.type === "time") return sz.length > 8 ? sz.slice(11, 16) : sz.slice(0, 5);
  return sz;
}

function paint(view) {
  const byId = new Map(view.values.map((v) => [v.id, v]));
  const kitoltott = new Set([...view.values, ...view.scoped].map((v) => v.id));
  for (const v of view.values) LAST.set(v.id, v.value);
  for (const f of FIELD_BY_ID.values()) {
    const el = document.getElementById("f_" + f.id);
    if (!el) continue;
    const v = byId.get(f.id);
    if (f.scopedBy) {
      const nevsor = byId.get(f.scopedBy.roster)?.value;
      el.allit(Array.isArray(nevsor) ? nevsor : [],
        new Map(view.scoped.filter((x) => x.id === f.id).map((x) => [x.scope, x.value])));
    } else if (f.control === "multi") {
      el.allit(v?.value);
    } else if (f.control === "readonly") {
      el.value = v ? mezoErtek(el, v.value) : "";
      el.title = v?.formula ?? f.computed?.explain ?? "";
    } else if (f.control === "checkbox") {
      el.checked = v?.value === true;
    } else if (v && el.value === "") {
      el.value = mezoErtek(el, v.value);
    }
  }

  // Click-open: csak a látható mezők maradnak — és a modulszámláló csak a
  // láthatókat számolja, különben a „kitöltve” a rejtett láncot is várná.
  const vis = new Set(view.visible);
  for (const m of $$(".mod")) {
    let osszes = 0, kitoltve = 0;
    for (const row of m.querySelectorAll(".field")) {
      const f = FIELD_BY_ID.get(row.dataset.id);
      const rejtett = Boolean(f && f.openedBy && !vis.has(f.id));
      row.hidden = rejtett;
      if (rejtett) continue;
      osszes++;
      if (kitoltott.has(row.dataset.id)) kitoltve++;
    }
    // Funkciónként is: a csempe, a fül és a navigátor alsora ugyanazt mondja.
    if (m.querySelector(".mod-fulek")) {
      const fnDb = new Map();
      for (const row of m.querySelectorAll(".mezolista .field")) {
        if (row.hidden) continue;
        const k = row.dataset.fn ?? "egyeb";
        const x = fnDb.get(k) ?? { o: 0, k: 0 };
        x.o++; if (kitoltott.has(row.dataset.id)) x.k++;
        fnDb.set(k, x);
      }
      for (const el of document.querySelectorAll(`[data-fn-db]`)) {
        if (!m.contains(el) && el.closest(".nav-alsor")?.dataset.modul !== m.dataset.modul) continue;
        const x = fnDb.get(el.dataset.fnDb);
        if (!x) continue;
        el.textContent = el.classList.contains("ful-db") || el.closest(".nav-al")
          ? (x.k ? `${x.k}/${x.o}` : String(x.o))
          : (x.k ? T("mod.filled", { n: x.k, m: x.o }) : T("fn.fields", { n: x.o }));
        el.classList.toggle("van", x.k > 0);
      }
    }
    const db = m.querySelector(".mod-db");
    db.textContent = kitoltve ? T("mod.filled", { n: kitoltve, m: osszes }) : T("mod.fields", { m: osszes });
    db.classList.toggle("van", kitoltve > 0);
    const nb = $(`.nav-tetel[data-modul="${CSS.escape(m.dataset.modul)}"] .db`);
    if (nb) { nb.textContent = kitoltve ? `${kitoltve}/${osszes}` : String(osszes); nb.classList.toggle("van", kitoltve > 0); }
  }

  haladKiir(view);
  skalak(view);
  trendek(view);
  atvettJelek(view);
  bejegyzesGombok(view);
  kontextusKiir(view);
  betegSavKiir(view);

  const e = view.effort;
  fillNodes($("#effort"), T("effort.summary"),
    { touched: strong(e.touched), hidden: strong(e.hiddenByDefault), total: e.total });

  fill("#patientBox", "#patientList", view.patient, (p) => {
    const d = document.createElement("div");
    d.className = "pl " + p.tone;
    d.textContent = p.text;
    return d;
  });

  fill("#adviceBox", "#adviceList", view.advice, (a) => {
    const d = document.createElement("div");
    d.className = "adv";
    const k = document.createElement("span");
    k.className = "k " + (a.urgency || "routine");
    k.textContent = a.kind;
    const t = document.createElement("div");
    t.className = "t";
    t.textContent = a.text;
    const s2 = document.createElement("div");
    s2.className = "src";
    s2.textContent = T("out.triggeredBy") + " " + a.fromLabel;
    d.append(k, t, s2);
    return d;
  });

  fill("#confirmBox", "#confirmList", view.confirm, (c) => {
    const d = document.createElement("div");
    d.className = "cf";
    const b = document.createElement("b");
    b.textContent = c.label;
    const cf = FIELD_BY_ID.get(c.id);
    d.append(b, document.createTextNode(` = ${ertekCim(cf, c.value)}`));
    if (c.forras === "korabbiEset") elem(d, "div", "hint", T("atvitel.jel", { t: nap(c.t) }));
    if (c.csakLelettel) { elem(d, "div", "hint", T("atvitel.lelet")); return d; }
    if (c.wouldAffect.length) {
      const w = document.createElement("div");
      w.className = "w";
      w.textContent = T("form.affectsAfterConfirm") + " " + c.wouldAffect.join(", ");
      d.append(w);
    }
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "apro";
    btn.textContent = T("form.confirm");
    btn.addEventListener("click", async () => {
      // A megerősített mérés ideje a mérésé, nem a gombnyomásé.
      const r = await esetPost("/api/value", { id: c.id, value: c.value, provenance: "clinician",
        ...(FIELD_BY_ID.get(c.id)?.idosoros ? { t: c.t } : {}) });
      if (r.ok) frissit(r);
    });
    d.append(btn);
    return d;
  });

  const cl = $("#calcList");
  cl.textContent = "";
  for (const c of view.calc) {
    const d = document.createElement("div");
    d.className = "calc";
    const b = document.createElement("b");
    b.textContent = c.label;
    d.append(b);
    if (c.status === "ok") {
      const val = document.createElement("div");
      val.className = "val " + (c.severity ? "sev-" + c.severity : "");
      val.textContent = (c.display ?? `${c.value}${c.unit && c.unit !== "1" ? " " + c.unit : ""}`) + (c.band ? ` — ${c.band}` : "");
      d.append(val);
    } else {
      const m = document.createElement("div");
      m.className = "miss";
      m.textContent = c.missing?.length ? T("calc.missingPrefix") + " " + c.missing.join(", ") : c.reason;
      d.append(m);
    }
    cl.append(d);
  }

  const surgos = { fennall: "urgent", nemEldontheto: "soon", kerdezendo: "routine" };
  fill("#jelzesBox", "#jelzesList", view.jelzesek, (j) => {
    const d = document.createElement("div");
    d.className = "adv";
    d.dataset.jelzes = j.id;
    const k = document.createElement("span");
    k.className = "k " + surgos[j.allapot];
    k.textContent = T("jelzes." + j.allapot);
    d.append(k);
    const resz = (cls, szoveg) => {
      const n = document.createElement("div");
      n.className = cls;
      n.textContent = szoveg;
      d.append(n);
      return n;
    };
    resz("t", "").append(strong(j.cim));
    resz("t", j.miert);
    if (j.teendo) resz("t", j.teendo);
    if (j.alairatlan) resz("src", `${T("jelzes.alairatlan")} · ${T("jelzes.osszevetendo")} ${j.forras}`);
    return d;
  });

  munkalistaKiir(view);
  idosorKiir(view);

  fill("#suggestions", "#suggestionList", view.suggestions, (s) => {
    const d = document.createElement("div");
    d.className = "sug";
    const b = document.createElement("b");
    const sf = FIELD_BY_ID.get(s.id);
    b.textContent = sf?.label ?? s.id;
    d.append(b, document.createTextNode(` = ${ertekCim(sf, s.value)}`));
    const n = document.createElement("div");
    n.className = "hint";
    n.append(document.createTextNode(s.korabbi ? T("atvitel.kerdes", { t: nap(s.korabbi) })
      : `${s.note} · ${T("form.suggestionSource")} ${s.sourceRef}`));
    if (!s.korabbi && I18N.lang !== I18N.sourceLang) n.append(" ", srcMark());
    d.append(n);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "apro";
    btn.textContent = T("form.accept");
    btn.addEventListener("click", async () => {
      const r = await esetPost("/api/value", { id: s.id, value: s.value, provenance: s.korabbi ? "clinician" : "prefilled" });
      if (r.ok) frissit(r);
    });
    d.append(btn);
    return d;
  });
}

async function showDoc(id) {
  const d = await api(q("/api/doc/" + encodeURIComponent(id)));
  $("#doc").textContent = d.text;
  $("#docPanel").hidden = false;
  $("#docPanel").scrollIntoView({ behavior: "smooth", block: "nearest" });
}

/* ── BEJELENTKEZÉS ────────────────────────────────────────────────────── */
async function belepoMutat(kapu) {
  $("#belepoTakaro").hidden = false;
  $("#csereUrlap").hidden = true;
  $("#belepoUrlap").hidden = false;
  document.querySelector("main").hidden = true;
  $("#betegLap").hidden = true;
  if (kapu) {
    $("#belepoKapu").textContent = `${kapu.osszefoglalo}. ` +
      (kapu.feltetelek.find((f) => f.id === "alapertelmezettJelszo")?.allapot === "hianyzik"
        ? T("auth.defaultStands") : "");
  }
}

const esc = (x) => String(x ?? "").replace(/[&<>"]/g,
  (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

/** A kapu állapota — bejelentkezés nélkül is olvasható. */
async function kapuFrissit() {
  try {
    const k = await api("/api/kapu");
    $("#kapuSor").innerHTML =
      `${esc(T("app.statusGate"))}: <b>${esc(k.osszefoglalo)}</b> · ` +
      k.feltetelek.map((f) =>
        `<span class="kapuJel ${f.allapot}" title="${esc(f.miert)}">` +
        `${f.allapot === "all" ? "✓" : f.allapot === "hianyzik" ? "✗" : "?"} ${esc(f.cim)}</span>`
      ).join(" · ");
    return k;
  } catch { return null; }
}

function enKiir() {
  $("#enSor").hidden = !EN;
  if (!EN) return;
  $("#enNev").textContent = EN.nev;
  const megb = (EN.elo || []).map((m) => {
    const hely = (EN.hatokorTartalma?.[m.hatokor] || []).length;
    return `${m.csoport.replace("csoport.", "")} @ ${m.hatokor}` +
      (m.ig ? ` (${m.ig.slice(0, 16).replace("T", " ")}${T("auth.until")})` : ` (${T("auth.openEnded")})`) +
      (hely ? ` · ${hely} ${T("auth.places")}` : "");
  });
  $("#enJog").textContent = (EN.szerepek || []).join(", ") +
    (megb.length ? " — " + megb.join(" · ") : " — " + T("auth.noAssignment"));
  $("#enJog").title = $("#enJog").textContent;
  $("#adminGomb").hidden = !(EN.szerepek || []).includes("admin");
  // Ugyanaz a két szerepkör, amit a kiszolgáló is enged (`AUDIT_READERS`).
  $("#auditGomb").hidden = !(EN.szerepek || []).some((r) => r === "auditor" || r === "dpo");
}

async function enBetolt() {
  try {
    const r = await api("/api/auth/en");
    EN = r.en;
    enKiir();
    return true;
  } catch (e) {
    EN = null;
    enKiir();
    if (e.status === 403 && /jelszót cserélni/i.test(e.message)) {
      $("#belepoTakaro").hidden = false;
      $("#belepoUrlap").hidden = true;
      $("#csereUrlap").hidden = false;
      return false;
    }
    if (e.status === 403) {
      // Be van léptetve, csak nincs mihez hozzáférnie — ezt ki kell mondani.
      $("#belepoTakaro").hidden = true;
      document.querySelector("main").hidden = true;
      $("#denied").hidden = false;
      $("#denied").textContent = e.message;
      $("#enSor").hidden = false;
      return false;
    }
    return false;
  }
}

const urlapAdat = (f) => Object.fromEntries(new FormData(f).entries());

let AUTH_KOTVE = false;
async function buildAuth() {
  const kapu = await kapuFrissit();
  if (!AUTH_KOTVE) {
    AUTH_KOTVE = true;
    $("#belepoUrlap").addEventListener("submit", async (ev) => {
      ev.preventDefault();
      $("#belepoHiba").hidden = true;
      try {
        const r = await api("/api/auth/belepes", {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify(urlapAdat(ev.target)),
        });
        ev.target.reset();
        if (r.allapot === "jelszotCserelni") {
          $("#belepoUrlap").hidden = true;
          $("#csereUrlap").hidden = false;
          return;
        }
        $("#belepoTakaro").hidden = true;
        await indul();
      } catch (e) {
        $("#belepoHiba").hidden = false;
        $("#belepoHiba").textContent = e.message;
      }
    });
    $("#csereUrlap").addEventListener("submit", async (ev) => {
      ev.preventDefault();
      $("#csereHiba").hidden = true;
      try {
        await api("/api/auth/jelszo", {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify(urlapAdat(ev.target)),
        });
        ev.target.reset();
        $("#belepoTakaro").hidden = true;
        await kapuFrissit();
        await indul();
      } catch (e) {
        $("#csereHiba").hidden = false;
        $("#csereHiba").textContent = e.message;
      }
    });
    $("#kilepGomb").addEventListener("click", async () => {
      await api("/api/auth/kilepes", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
      EN = null; enKiir();
      location.reload();
    });
    $("#adminGomb").addEventListener("click", adminNyit);
    $("#auditGomb").addEventListener("click", auditNyit);
    $("#auditZar").addEventListener("click", () => { $("#auditTakaro").hidden = true; });
    $("#auditSzuro").addEventListener("input", auditKiir);
    $("#adminZar").addEventListener("click", () => { $("#adminTakaro").hidden = true; });
  }
  if (!(await enBetolt())) {
    if ($("#csereUrlap").hidden !== false && $("#denied").hidden) await belepoMutat(kapu);
    return false;
  }
  return true;
}

/* ── AUDITNAPLÓ ───────────────────────────────────────────────────────── */
let AUDIT = [];
async function auditNyit() {
  $("#auditTakaro").hidden = false;
  $("#auditTest").textContent = "";
  try { AUDIT = (await api("/api/audit")).events; auditKiir(); }
  catch (e) { elem($("#auditTest"), "p", "uzenet uzenet-tilt", e.message); }
}
function auditKiir() {
  const kell = norm($("#auditSzuro").value.trim()), doboz = $("#auditTest");
  $("#auditNote").textContent = T("audit.note", { n: AUDIT.length });
  doboz.textContent = "";
  const t = elem(elem(doboz, "div", "tabla-gorgo"), "table");
  const fej = t.createTHead().insertRow(), torzs = t.createTBody();
  for (const k of ["when", "who", "what", "case", "why"]) elem(fej, "th", null, T("audit." + k)).scope = "col";
  for (const e of AUDIT) {
    const mezok = (e.variableIds ?? []).map((id) => FIELD_BY_ID.get(id)?.label ?? id).join(", ");
    const cellak = [mikor(e.at), e.actor, T("audit." + e.action) + (mezok ? `: ${mezok}` : ""), e.caseId, e.denyReason || e.basis];
    if (kell && !norm(cellak.join(" ")).includes(kell)) continue;
    const tr = torzs.insertRow();
    if (e.action === "denied") tr.className = "elutasitva";
    for (const c of cellak) elem(tr, "td", null, c);
  }
}

/* ── ADMIN PANEL ──────────────────────────────────────────────────────── */
async function adminPost(path, adat) {
  return api(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(adat) });
}
async function adminNyit() { $("#adminTakaro").hidden = false; await adminRajzol(); }

let ADMIN_FUL = "jog";
for (const g of $$("#adminFulek [data-ful]")) g.addEventListener("click", () => { ADMIN_FUL = g.dataset.ful; adminRajzol(); });

async function adminRajzol() {
  for (const g of $$("#adminFulek [data-ful]")) g.setAttribute("aria-pressed", String(g.dataset.ful === ADMIN_FUL));
  $("#adminIntro").hidden = ADMIN_FUL !== "jog";
  if (ADMIN_FUL === "labor") {
    try { await laborAdmin($("#adminTest"), { api, adminPost, T, esc, lang: I18N.lang }); }
    catch (e) { $("#adminTest").innerHTML = `<p class="uzenet uzenet-tilt">${esc(e.message)}</p>`; }
    return;
  }
  let d;
  try { d = await api("/api/admin/attekintes"); }
  catch (e) { $("#adminTest").innerHTML = `<p class="uzenet uzenet-tilt">${esc(e.message)}</p>`; return; }

  const most = Date.parse(d.most);
  const el = (m) => Date.parse(m.tol) <= most && (m.ig === null || Date.parse(m.ig) >= most);
  const fnev = (id) => d.felhasznalok.find((f) => f.id === id)?.nev ?? id;
  const hnev = (id) => d.helyek.find((h) => h.id === id)?.nev ?? id;
  const ido = (s) => esc((s ?? "").slice(0, 16).replace("T", " "));

  $("#adminTest").innerHTML = `
    ${d.gondok.length ? `<p class="uzenet"><b>${d.gondok.length} ${T("admin.problems")}:</b><br>${
      d.gondok.map((g) => esc(g.message)).join("<br>")}</p>` : ""}

    <h2>${T("admin.users")} (${d.felhasznalok.length})</h2>
    <div class="tabla-gorgo"><table><thead><tr><th>${T("admin.name")}</th><th>${T("admin.loginName")}</th>
      <th>${T("admin.provider")}</th><th>${T("admin.state")}</th><th>${T("admin.lastLogin")}</th><th></th></tr></thead><tbody>
      ${d.felhasznalok.map((f) => `<tr>
        <td>${esc(f.nev)}</td><td><code>${esc(f.felhasznalonev)}</code></td><td>${esc(f.szolgaltato)}</td>
        <td>${esc(f.allapot)}${f.jelszotCserelni ? ` <span class="jel nyitott">${T("admin.mustChangeFlag")}</span>` : ""}
            ${f.zarolas ? `<br><span class="hint">${esc(f.zarolas.ki)}: ${esc(f.zarolas.miert)}</span>` : ""}</td>
        <td>${f.utolsoBelepes ? ido(f.utolsoBelepes) : "—"}</td>
        <td>${f.allapot === "aktiv"
          ? `<button class="apro" data-zar="${esc(f.id)}">${T("admin.lock")}</button>`
          : `<button class="apro" data-old="${esc(f.id)}">${T("admin.unlock")}</button>`}</td>
      </tr>`).join("")}
    </tbody></table></div>

    <fieldset><legend>${T("admin.newUser")}</legend>
      <label>${T("admin.loginName")} <input id="ujBnev" autocomplete="off"></label>
      <label>${T("admin.name")} <input id="ujNev"></label>
      <label>${T("admin.initialPassword")} <input id="ujJelszo" type="text" autocomplete="off"></label>
      <label>${T("admin.provider")} <select id="ujSzolg">
        <option value="helyi">helyi</option><option value="eeszt">eeszt</option>
        <option value="eduid">eduid</option><option value="intezmenyi">intezmenyi</option></select></label>
      <div class="teljes"><button id="ujFelh" type="button">${T("admin.create")}</button>
        <span class="hint">${esc(T("admin.issuedMustChange"))}</span></div>
    </fieldset>

    <h2>${T("admin.assignments")} (${d.megbizasok.length}, ${T("admin.liveOf")}: ${d.megbizasok.filter(el).length})</h2>
    <div class="tabla-gorgo"><table><thead><tr><th>${T("admin.who")}</th><th>${T("admin.group")}</th><th>${T("admin.scope")}</th>
      <th>${T("admin.from")}</th><th>${T("admin.to")}</th><th>${T("admin.source")}</th><th>${T("admin.grantedBy")}</th><th></th></tr></thead><tbody>
      ${d.megbizasok.map((m) => `<tr>
        <td>${esc(fnev(m.felhasznalo))}</td>
        <td>${esc(d.csoportok.find((c) => c.id === m.csoport)?.nev ?? m.csoport)}</td>
        <td>${esc(hnev(m.hatokor))}<br><span class="hint">${esc(m.hatokor)}</span></td>
        <td>${ido(m.tol)}</td>
        <td>${m.ig ? ido(m.ig) : `<span class="jel nyitott">${T("auth.openEnded")}</span>`}</td>
        <td>${esc(m.forras)}</td>
        <td>${esc(m.adta)}<br><span class="hint">${esc(m.miert)}</span></td>
        <td>${el(m) ? `<span class="jel el">${T("admin.live")}</span> <button class="apro" data-vissza="${esc(m.id)}">${T("admin.revoke")}</button>`
                    : `<span class="jel lejart">${T("admin.notLive")}</span>`}</td>
      </tr>`).join("")}
    </tbody></table></div>

    <fieldset><legend>${T("admin.grant")}</legend>
      <label>${T("admin.who")} <select id="mFelh">${d.felhasznalok.map((f) => `<option value="${esc(f.id)}">${esc(f.nev)}</option>`).join("")}</select></label>
      <label>${T("admin.group")} <select id="mCsop">${d.csoportok.map((c) =>
        `<option value="${esc(c.id)}" data-fajta="${esc(c.hatokorFajta.join(","))}" data-ido="${c.idohozKotott ? 1 : 0}">${esc(c.nev)}</option>`).join("")}</select></label>
      <label>${T("admin.scope")} <select id="mHat"></select></label>
      <label>${T("admin.from")} <input id="mTol" type="datetime-local"></label>
      <label>${T("admin.to")} <input id="mIg" type="datetime-local"></label>
      <label>${T("admin.source")} <select id="mForras">
        <option value="kezi">${T("admin.manual")}</option><option value="beosztas">${T("admin.roster")}</option></select></label>
      <label class="teljes">${T("admin.why")} <input id="mMiert" placeholder="${esc(T("admin.whyPlaceholder"))}"></label>
      <div class="teljes"><button id="mAd" type="button" class="fo-gomb">${T("admin.grant")}</button>
        <span class="hint" id="mSugo"></span></div>
    </fieldset>

    <h2>${T("admin.sessions")} (${d.munkamenetek.length})</h2>
    <div class="tabla-gorgo"><table><thead><tr><th>${T("admin.who")}</th><th>${T("admin.sessionStart")}</th><th>${T("admin.lastActivity")}</th></tr></thead><tbody>
      ${d.munkamenetek.map((m) => `<tr><td>${esc(m.nev)}</td><td>${ido(m.kezdet)}</td><td>${ido(m.utolsoTevekenyseg)}</td></tr>`).join("")
        || `<tr><td colspan="3" class="hint">${T("admin.none")}</td></tr>`}
    </tbody></table></div>`;

  // A HATÓKÖRLISTA A CSOPORTHOZ IGAZODIK: tiltott hatókört választani sem lehet.
  const hatFrissit = () => {
    const o = $("#mCsop").selectedOptions[0];
    const fajtak = (o?.dataset.fajta ?? "").split(",");
    $("#mHat").innerHTML = d.helyek.filter((h) => fajtak.includes(h.fajta))
      .map((h) => `<option value="${esc(h.id)}">${esc(h.nev)} (${esc(h.fajta)})</option>`).join("");
    const ido2 = o?.dataset.ido === "1";
    $("#mIg").required = ido2;
    $("#mSugo").textContent = T(ido2 ? "admin.timeBound" : "admin.notTimeBound");
  };
  $("#mCsop").addEventListener("change", hatFrissit);
  hatFrissit();

  const iso = (v) => (v ? new Date(v).toISOString() : null);
  const hibaval = (fn) => async () => { try { await fn(); await adminRajzol(); } catch (e) { alert(e.message); } };
  $("#mAd").addEventListener("click", hibaval(() => adminPost("/api/admin/megbizas", {
    felhasznalo: $("#mFelh").value, csoport: $("#mCsop").value, hatokor: $("#mHat").value,
    tol: iso($("#mTol").value) ?? new Date().toISOString(), ig: iso($("#mIg").value),
    forras: $("#mForras").value, miert: $("#mMiert").value })));
  $("#ujFelh").addEventListener("click", hibaval(() => adminPost("/api/admin/felhasznalo", {
    felhasznalonev: $("#ujBnev").value, nev: $("#ujNev").value, jelszo: $("#ujJelszo").value, szolgaltato: $("#ujSzolg").value })));
  for (const b of $$("[data-vissza]")) b.addEventListener("click", hibaval(() => adminPost("/api/admin/megbizas/visszavon", { id: b.dataset.vissza })));
  for (const b of $$("[data-zar]")) b.addEventListener("click", hibaval(async () => {
    const miert = prompt(T("admin.lockReason"));
    if (!miert) throw new Error(T("admin.lockReason"));
    await adminPost("/api/admin/felhasznalo/allapot", { id: b.dataset.zar, allapot: "zarolt", miert });
  }));
  for (const b of $$("[data-old]")) b.addEventListener("click", hibaval(() => adminPost("/api/admin/felhasznalo/allapot", { id: b.dataset.old, allapot: "aktiv" })));
}

/* ── BETEGEK LAPJA ────────────────────────────────────────────────────
   A lista csak azt mutatja, amit a bejelentkezett felhasználó meg is nyithat;
   ezt a kiszolgáló dönti el. A szűrés itt történik, hogy a keresett név vagy
   TAJ-szám ne kerüljön kérésbe és naplóba. */
let LISTA = null;

const tajAlak = (t) => String(t).replace(/^(\d{3})(\d{3})(\d{3})$/, "$1 $2 $3");
const betegNev = (e) => e.mezok?.["patient.name"] ?? T("beteg.noName");
const opcioNev = (id, kod) => { const f = FIELD_BY_ID.get(id); return f ? opcioCim(f, kod) : String(kod); };
function szuletesKor(ertek) {
  const kor = ertek("patient.age"), szul = ertek("patient.birthDate");
  return szul ? `${szul}${kor != null ? ` (${T("beteg.years", { n: kor })})` : ""}` : T("beteg.noBirth");
}

function listaKiir() {
  const kell = norm($("#betegKeres").value).split(/\s+/).filter(Boolean);
  const szamjegy = $("#betegKeres").value.replace(/[\s-]/g, "");
  const jo = LISTA.esetek.filter((e) => {
    const m = e.mezok ?? {};
    if (/^\d{3,}$/.test(szamjegy) && String(m["patient.taj"] ?? "").includes(szamjegy)) return true;
    const hol = norm([betegNev(e), m["patient.birthDate"], e.hely, e.eset].join(" "));
    // Egy-két számjegy csak önálló számként talál: a „Szülőágy 3” ne hozza a márciusi születésűeket.
    const szavak = hol.split(/[^\p{L}\p{N}]+/u);
    return kell.every((k) => (/^\d{1,2}$/.test(k) ? szavak.includes(k) : hol.includes(k)));
  });
  $("#betegDb").textContent = T(kell.length ? "beteg.countFiltered" : "beteg.count", { n: jo.length, m: LISTA.esetek.length });
  const doboz = $("#betegTabla");
  doboz.textContent = "";
  if (!jo.length) elem(doboz, "p", "ures", T(kell.length ? "beteg.noMatch" : "beteg.none"));
  else {
    const t = elem(doboz, "table", "beteg-tabla");
    const fej = t.createTHead().insertRow();
    for (const k of ["beteg.patient", "beteg.place", "beteg.status", "beteg.waiting"]) elem(fej, "th", "", T(k)).scope = "col";
    const torzs = t.createTBody();
    for (const e of jo) {
      const m = e.mezok ?? {}, tr = torzs.insertRow();
      tr.dataset.eset = e.eset;
      const nev = tr.insertCell();
      elem(nev, "a", "beteg-nev", betegNev(e)).href = esetUrl(e.eset);
      elem(nev, "div", "src", szuletesKor((id) => m[id]) + (m["patient.taj"] ? ` · ${T("beteg.taj")} ${tajAlak(m["patient.taj"])}` : ""));
      if (e.tobbNyitott) elem(nev, "span", "jel nyitott", T("beteg.multiple"));
      const hely = tr.insertCell();
      hely.append(e.hely);
      elem(hely, "div", "src", T("beteg.since", { t: mikor(e.felvetel) }));
      const all = tr.insertCell();
      if (m["ctx.ga"] != null) elem(all, "div", "", terhessegiKor(m["ctx.ga"]));
      if (m["ctx.encounter"]) elem(all, "div", "src", opcioNev("ctx.encounter", m["ctx.encounter"]));
      const var_ = tr.insertCell();
      if (e.hiba) { elem(var_, "div", "err", `${T("beteg.unreadable")}: ${e.hiba}`); continue; }
      let van = false;
      for (const s of MUNKA_SOROK) {
        const n = LISTA.munka[s].filter((x) => x.eset === e.eset).length;
        if (!n) continue;
        van = true;
        elem(var_, "div", s === "nyugtazatlan" ? "var-surgos" : "", `${T("munka." + s)}: ${n}`);
      }
      if (!van) elem(var_, "span", "src", T("beteg.nothing"));
    }
  }
}

function kozosMunkaKiir() {
  const doboz = $("#kozosMunka");
  doboz.textContent = "";
  const hibas = LISTA.esetek.filter((e) => e.hiba).length;
  if (hibas) elem(doboz, "p", "err", T("munka.unreadable", { n: hibas }));
  if (MUNKA_SOROK.every((s) => !LISTA.munka[s].length)) elem(doboz, "p", "hint", T("munka.empty"));
  for (const s of MUNKA_SOROK) {
    if (!LISTA.munka[s].length) continue;
    elem(doboz, "h3", "munka-sor", `${T("munka." + s)} (${LISTA.munka[s].length})`);
    for (const x of LISTA.munka[s]) {
      const e = LISTA.esetek.find((y) => y.eset === x.eset);
      const d = elem(doboz, "div", "adv munka");
      elem(d, "a", "munka-cim", `${betegNev(e)}: ${x.cim}`).href = esetUrl(x.eset, x.mezo);
      elem(d, "div", "src", [e.mezok["patient.birthDate"] ?? T("beteg.noBirth"), e.hely].join(" · "));
      munkaTetel(d, x, e);
    }
  }
}

async function betegLapMutat() {
  clearDenied();
  document.querySelector("main").hidden = true;
  $(".sav-kozep").hidden = true;
  $("#navToggle").hidden = true;
  try { LISTA = await api(q("/api/esetek")); }
  catch (e) { $("#betegLap").hidden = true; showDenied(e); return; }
  listaKiir();
  kozosMunkaKiir();
  $("#betegLap").hidden = false;
  await helyekBetolt().then((h) => {
    const jo = h.filter((x) => x.felveheto);
    $("#ujBeteg").hidden = !jo.length;
    helyOpciok($("#felvetelUrlap").hely, jo);
  }).catch(() => { $("#ujBeteg").hidden = true; });
  const f = FIELD_BY_ID.get("ctx.encounter"), ellatas = $("#felvetelEllatas");
  ellatas.hidden = !f;
  if (f && !$("#felvetelUrlap").ellatas.options.length) {
    ellatas.querySelector("span").textContent = f.label;
    $("#felvetelUrlap").ellatas.append(new Option("—", ""), ...f.options.map((o) => new Option(o.label, o.code)));
  }
}

const helyekBetolt = async () => (await api("/api/helyek")).helyek;
function helyOpciok(sel, helyek) {
  const volt = sel.value;
  sel.replaceChildren(new Option("—", ""), ...helyek.map((h) => new Option(h.nev, h.id)));
  sel.value = volt;
}

function felvetelNyit(nyit) {
  $("#felvetelUrlap").hidden = !nyit;
  $("#ujBeteg").setAttribute("aria-expanded", String(nyit));
  if (nyit) $("#felvetelUrlap").nev.focus();
  else { $("#felvetelUrlap").reset(); $("#felvetelValasz").textContent = ""; $("#ujBeteg").focus(); }
}

async function felveszi(dontes) {
  const urlap = $("#felvetelUrlap"), valasz = $("#felvetelValasz");
  valasz.textContent = "";
  const gombok = urlap.querySelectorAll("button");
  for (const b of gombok) b.disabled = true;           // dupla kattintás nem vesz fel két esetet
  try {
    const r = await postJson("/api/felvetel", { ...urlapAdat(urlap), ...(dontes ? { dontes } : {}) });
    if (!r.figyelmeztetes) { location.assign(esetUrl(r.eset)); return; }
    // Az üzenetet el kell olvasni, ezért innen nem lép tovább magától.
    elem(valasz, "p", "uzenet uzenet-tilt", r.figyelmeztetes);
    elem(valasz, "a", "gomb", T("atvitel.tovabb")).href = esetUrl(r.eset);
    return;
  } catch (e) {
    elem(valasz, "p", "uzenet uzenet-tilt", e.message);
    for (const d of e.body?.dontesek ?? []) {
      const b = elem(valasz, "button", "", T("beteg.decide." + d));
      b.type = "button";
      b.addEventListener("click", () => felveszi(d));
    }
  }
  for (const b of gombok) b.disabled = false;
}

$("#betegKeres").addEventListener("input", listaKiir);
$("#ujBeteg").addEventListener("click", () => felvetelNyit($("#felvetelUrlap").hidden));
$("#felvetelMegse").addEventListener("click", () => felvetelNyit(false));
$("#felvetelUrlap").addEventListener("submit", (ev) => { ev.preventDefault(); felveszi(); });
// A kérdés az akkor beírt adatokról szólt: javítás után újra kell kérdezni.
$("#felvetelUrlap").addEventListener("input", () => { $("#felvetelValasz").textContent = ""; });

/* ── KINÉL VAGYUNK — az eset feje, áthelyezés és elbocsátás ───────────── */
let HELYZET = null;
function betegSavKiir(view) {
  const ertek = (id) => view.values.find((v) => v.id === id)?.value;
  const nev = ertek("patient.name") ?? T("beteg.noName");
  $("#savNev").textContent = nev;
  $("#savAdat").textContent = szuletesKor(ertek) + (ertek("patient.taj") ? ` · ${T("beteg.taj")} ${tajAlak(ertek("patient.taj"))}` : "");
  if (view.hely) HELYZET = view;                       // a nyugta válaszában nincs hely, az attól nem változik
  $("#savHely").textContent = HELYZET?.hely.nev ?? "";
  $("#savTobb").hidden = !HELYZET?.tobbNyitott;
  $("#mozgatas").hidden = !HELYZET;
  const nyitott = MUNKA_SOROK.reduce((n, s) => n + view.munkalista[s].length, 0);
  $("#elbocsatasNote").textContent = (nyitott ? T("beteg.dischargeOpen", { n: nyitott }) + " " : "") + T("beteg.dischargeNote");
}

$("#mozgatas").addEventListener("toggle", async (ev) => {
  if (!ev.target.open) return;
  const u = $("#mozgatUrlap");
  if (!u.elrendelte.value) u.elrendelte.value = EN?.nev ?? "";
  await helyekBetolt().then((h) => helyOpciok(u.hova, h)).catch((e) => { $("#mozgatHiba").textContent = e.message; });
});
$("#mozgatUrlap").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const u = ev.target, mit = ev.submitter?.value, hiba = $("#mozgatHiba");
  hiba.textContent = "";
  // Az Enter az első gombot nyomná meg; csak a kimondott választás számít.
  if (mit === "athelyezes" && !u.hova.value) { hiba.textContent = T("beteg.pickPlace"); return; }
  if (mit === "elbocsatas" && !u.biztos.checked) { hiba.textContent = T("beteg.pickSure"); return; }
  try {
    await esetPost("/api/" + mit, { honnan: HELYZET.hely.id, hova: u.hova.value, elrendelte: u.elrendelte.value });
    // Áthelyezés után a beteg kikerülhet a felhasználó hatóköréből, ezért a lista jön.
    location.assign("/");
  } catch (e) { hiba.textContent = e.message; }
});

/* ── ESET ─────────────────────────────────────────────────────────────── */
async function loadCase() {
  if (!ESET) return betegLapMutat();
  try {
    clearDenied();
    const view = await api(q("/api/case?eset=" + encodeURIComponent(ESET)));
    paint(view);
    $("#basis").textContent = view.basis || "";
    $("#caseId").textContent = view.caseId || "—";
    $("#entries").textContent = String(view.entries ?? 0);
    dpoPanel(view.roles);
    ELOZMENY.elokeszit(view.roles);
    document.querySelector("main").hidden = false;
    feladatAlap();
    // A közös munkalistáról egy konkrét mezőhöz érkezünk; frissítéskor már nem ugrunk oda.
    const u = new URL(location.href), mezo = u.searchParams.get("mezo");
    if (mezo) {
      u.searchParams.delete("mezo");
      history.replaceState(null, "", u);
      mezohozUgrik(mezo);
    }
  } catch (e) {
    document.querySelector("main").hidden = true;
    showDenied(e);
    // A DPO-nak nincs olvasási joga a lelethez — a törlési panelt ettől még látnia kell.
    dpoPanel(EN?.szerepek || []);
  }
}

const ELOZMENY = elozmenyAblak({ $, T, api, q, esetPost, elem, frissit, urlapAdat,
  tajAlak, nyelv: () => I18N.lang, beteg: () => $("#savNev").textContent + " · " + $("#savAdat").textContent,
  mezoNev: (id) => FIELD_BY_ID.get(id)?.label ?? id,
  ertekNev: (id, v) => (Array.isArray(v) ? v : [v]).map((x) => opcioNev(id, x)).join(", ") });

/** A nyelv minden kérésben ott van — a megosztott hivatkozás ugyanazt mutatja. */
function q(path) {
  return path + (path.includes("?") ? "&" : "?") + "lang=" + encodeURIComponent(I18N.lang);
}

async function loadAll() {
  I18N = await api(q("/api/i18n"));
  applyStaticStrings();
  const w = $("#langWarn"), c = I18N.coverage;
  if (c && !c.usable) { w.textContent = c.why; w.hidden = false; } else w.hidden = true;
  nyelvLefedettseg();
  surusegAllit(document.documentElement.dataset.suruseg !== "tagas", false);
  FELADATOK = await api(q("/api/feladatprofilok")).catch(() => ({ profilok: [], alap: {} }));
  SPEC = await api(q("/api/formspec"));
  renderForm(SPEC);
}

/** A NYELVVÁLASZTÓ KIMONDJA, MIT KAP, AKI VÁLT. „Angol” önmagában azt
 *  ígérte, hogy a felület angol lesz — és 893-ból 864 címke magyar maradt,
 *  HU jellel. A lefedettség a kiszolgálótól jön (coverage), nem becslés. */
function nyelvLefedettseg() {
  for (const opt of $$("#lang option")) {
    const c = (I18N.coverages || []).find((x) => x.lang === opt.value);
    if (!c || c.lang === I18N.sourceLang) continue;
    opt.textContent += " · " + T("lang.coverage", { p: c.percent }) + (c.usable ? "" : " — " + T("lang.uiOnly"));
  }
}

/** Előbb a séma, aztán a hitelesítés, és csak utána az adat. */
async function indul() {
  if (!(await buildAuth())) return;
  await loadCase();
}

/* ── A SÁV MAGASSÁGA MÉRVE, NEM FELTÉTELEZVE ─────────────────────────
   Keskeny képernyőn a felső sáv több sorba törik. A fiók és a rögzített
   navigátor eltolása ezért nem lehet állandó: a sáv tényleges magasságát a
   böngésző méri, és a CSS onnan olvassa (--sav-h). */
new ResizeObserver(([e]) => {
  // BORDER-BOX, nem contentRect: az utóbbi a paddingot és a szegélyt nem
  // tartalmazza, és a fiók 1 px-szel a sáv alá csúszott.
  const h = e.borderBoxSize?.[0]?.blockSize ?? e.target.getBoundingClientRect().height;
  document.documentElement.style.setProperty("--sav-h", `${Math.ceil(h)}px`);
}).observe($(".sav"));

// A betegsáv is több sorba törhet; alatta tapad meg a klinikai kontextus.
new ResizeObserver(([e]) => {
  document.documentElement.style.setProperty("--beteg-h", `${Math.ceil(e.borderBoxSize[0].blockSize)}px`);
}).observe($("#betegSav"));

/* ── SŰRŰSÉG — tömör az alap: helyet spórol, a vizit gyorsabb ─────────── */
function surusegAllit(tomor, ment) {
  document.documentElement.dataset.suruseg = tomor ? "tomor" : "tagas";
  const b = $("#suruseg");
  if (b) { b.setAttribute("aria-pressed", String(tomor)); b.textContent = tomor ? T("density.compact") : T("density.roomy"); }
  if (ment) tarolo("ogdoc.suruseg", tomor ? "tomor" : "tagas");
}
surusegAllit(tarolo("ogdoc.suruseg") !== "tagas", false);
$("#suruseg")?.addEventListener("click", () => surusegAllit(document.documentElement.dataset.suruseg !== "tomor", true));

/* ── VEZÉRLŐK ─────────────────────────────────────────────────────────── */
$("#navToggle").addEventListener("click", () => fiokNyit(!$("#navigator").hasAttribute("data-nyitva")));
$("#mindNyit").addEventListener("click", () => mindNyit(true));
$("#mindCsuk").addEventListener("click", () => mindNyit(false));
$("#kereso").addEventListener("input", (e) => keres(e.target.value));
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") { fiokNyit(false); if ($("#kereso").value) { $("#kereso").value = ""; keres(""); } }
  if (e.key === "/" && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName ?? "")) {
    e.preventDefault(); $("#kereso").focus();
  }
});

const sel = $("#lang");
sel.value = langOf();
sel.addEventListener("change", async () => {
  I18N.lang = sel.value;
  tarolo("ogdoc.lang", sel.value);
  const u = new URL(location.href);
  u.searchParams.set("lang", sel.value);
  history.replaceState(null, "", u);
  await loadAll();
  if (EN) await loadCase();
});

I18N.lang = langOf();
await loadAll();
await indul();

/* ── A DPO TÖRLÉSI PANELJE ───────────────────────────────────────────── */
function dpoPanel(roles) { $("#dpo").hidden = !(roles || []).includes("dpo"); }
function dpoRender(nodes) { const out = $("#dpoOut"); out.textContent = ""; for (const n of nodes) out.append(n); }
function sor(cim, szoveg, osztaly) {
  const p = document.createElement("p");
  if (osztaly) p.className = osztaly;
  const b = document.createElement("b");
  b.textContent = cim + " ";
  p.append(b, document.createTextNode(szoveg));
  return p;
}
$("#dpoPreview")?.addEventListener("click", async () => {
  const rendelkezes = {
    caseId: ESET ?? "", fajta: "kriptografiai", jogalap: "GDPR 17. cikk (1) b)",
    indoklas: T("dpo.title"), rendelte: { nev: "—", szerep: "dpo", at: new Date().toISOString() },
  };
  const e = await api("/api/torles/elonezet", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ rendelkezes }) });
  const nodes = [sor(T("dpo.blocked") + ":", e.osszefoglalo, "warn")];
  for (const a of e.akadalyok) {
    nodes.push(sor(a.suly === "blokkolo" ? "⛔" : "⚠", a.why));
    nodes.push(sor("↳ " + T("dpo.remedy") + ":", a.mihezKotott, "hint"));
  }
  dpoRender(nodes);
});
$("#dpoRevoke")?.addEventListener("click", async () => {
  const v = await api("/api/torles/visszavonas?eset=" + encodeURIComponent(ESET ?? ""));
  const nodes = [sor("", v.osszefoglalo, "warn")];
  for (const m of v.megszunik) nodes.push(sor(T("dpo.ends") + ":", m));
  for (const m of v.marad) nodes.push(sor(T("dpo.stays") + ":", m.mi + " — " + m.miert, "hint"));
  dpoRender(nodes);
});
