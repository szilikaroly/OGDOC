/**
 * EESZT-ELŐZMÉNYEK — a felugró ablak.
 *
 * Magától nem kérdez le: a megnyitás csak az állapotot mutatja, a lekérdezés
 * külön gomb, mert naplózott hozzáférés. Bezáráskor a tartalom törlődik, hogy
 * a lekérdezett adat ne maradjon a lapon.
 *
 * Mezőnevet és kódot ez a fájl sem ismer; a sorokat és az eltéréseket a mag adja.
 */
export function elozmenyAblak({ $, T, api, q, esetPost, elem, frissit, urlapAdat, tajAlak, nyelv, beteg, mezoNev, ertekNev }) {
  const ablak = $("#elozmeny"), test = $("#elozmenyTest");
  const K = (k, v) => T("elozmeny." + k, v);
  const nap = (t) => new Date(t).toLocaleDateString(nyelv(), { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "UTC" });
  let allapot = null;
  /** A bezárt ablakba későn érkező válasz nem írhat. */
  let menet = 0;

  async function elokeszit(szerepek) {
    const gomb = $("#elozmenyNyit");
    gomb.hidden = true;
    if (!(szerepek ?? []).includes("clinician")) return;
    try { allapot = await api(q("/api/eeszt/allapot")); } catch { return; }
    const jel = $("#elozmenyJel");
    jel.hidden = allapot.allapot === "eles";
    if (!jel.hidden) jel.textContent = K("tag." + allapot.allapot);
    gomb.hidden = false;
  }

  function nyit() {
    menet++;
    test.textContent = "";
    $("#elozmenyKi").textContent = beteg();
    if (allapot.allapot === "inaktiv") {
      elem(test, "p", "", K("inactive"));
      feltetelek(test);
    } else {
      if (allapot.allapot === "proba") {
        elem(test, "p", "uzenet", K("trial"));
        const d = elem(test, "details", "elozmeny-felt");
        elem(d, "summary", "", K("conditions"));
        feltetelek(d);
      }
      kerdes();
      elem(test, "div", "elozmeny-ki").setAttribute("aria-live", "polite");
    }
    ablak.showModal();
  }

  function feltetelek(szulo) {
    const ul = elem(szulo, "ul", "elozmeny-feltetelek");
    for (const f of allapot.feltetelek) {
      const li = elem(ul, "li", "", f.nev ?? K("cond." + f.id));
      li.append(" ");
      elem(li, "span", "jel " + (f.kesz ? "el" : "nyitott"), K(f.kesz ? "done" : "notDone"));
    }
  }

  /* ── A KÉRDÉS ──────────────────────────────────────────────────────── */

  function kerdes() {
    const u = elem(test, "form", "elozmeny-kerdes");
    if (allapot.mintak.length) {
      const l = elem(u, "label", "");
      elem(l, "span", "", K("whose"));
      const s = elem(l, "select", "");
      s.name = "minta";
      s.append(new Option(K("own"), ""), ...allapot.mintak.map((m) => new Option(K("sample", { n: m.cim }), m.id)));
      const leiras = elem(u, "p", "hint", "");
      s.addEventListener("change", () => { leiras.textContent = allapot.mintak.find((m) => m.id === s.value)?.leiras ?? ""; });
    }
    const mezo = elem(u, "fieldset", "");
    elem(mezo, "legend", "", K("basis"));
    for (const a of ["kezeles", "surgos"]) {
      const l = elem(mezo, "label", "sorban");
      const r = elem(l, "input", "");
      r.type = "radio"; r.name = "alap"; r.value = a; r.checked = a === "kezeles";
      elem(l, "span", "", K("basis." + a));
    }
    const indok = elem(u, "label", "");
    elem(indok, "span", "", K("reason"));
    const be = elem(indok, "input", "");
    be.name = "indok"; be.maxLength = 300; be.minLength = 10; be.autocomplete = "off";
    const indokKell = () => { const kell = u.alap.value === "surgos"; indok.hidden = !kell; be.required = kell; be.disabled = !kell; };
    mezo.addEventListener("change", indokKell);
    indokKell();
    const gomb = elem(u, "button", "fo-gomb", K("query"));
    gomb.type = "submit";
    elem(u, "p", "hint", K("logged"));
    u.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const keres = urlapAdat(u), ez = ++menet, ki = test.querySelector(".elozmeny-ki");
      gomb.disabled = true;
      ki.textContent = K("querying");
      try {
        const r = await esetPost("/api/eeszt/elozmeny", keres);
        if (ez === menet) { ki.textContent = ""; eredmeny(ki, r, keres); }
      } catch (e) {
        if (ez === menet) { ki.textContent = ""; elem(ki, "p", "uzenet uzenet-tilt", e.message); }
      }
      gomb.disabled = false;
    });
  }

  /* ── AZ EREDMÉNY — ami azonnal kell, az elöl ─────────────────────────── */

  function eredmeny(ki, r, keres) {
    const irat = new Map(r.rekordok.map((x) => [x.id, x]));
    elem(ki, "p", "elozmeny-ki-sor", `${r.szemely.nev} · ${r.szemely.szuletes} · ${T("beteg.taj")} ${tajAlak(r.szemely.taj)}`);
    if (!r.sajat) elem(ki, "p", "uzenet", K("foreign", { t: tajAlak(r.szemely.taj) }));
    if (r.rekordok.length) {
      elem(ki, "p", "", K("sum", { n: r.rekordok.length, i: new Set(r.rekordok.map((x) => x.intezmeny)).size,
        a: nap(r.rekordok.at(-1).mikor), b: nap(r.rekordok[0].mikor) }));
    } else elem(ki, "p", "", K("sumNone"));

    const azonnal = r.sorok.filter((s) => s.azonnal);
    if (azonnal.length) {
      const b = resz(ki, "now", "elozmeny-azonnal");
      const ul = elem(b, "ul", "");
      for (const s of azonnal) {
        const li = elem(ul, "li", "");
        elem(li, "b", "", s.azonnal + ": ");
        li.append([s.cim, s.gyogyszer?.adagolas, s.allergia?.reakcio && ertekNev("allergy.reaction", s.allergia.reakcio),
          s.allapot === "ismert" ? null : K("st." + s.allapot)].filter(Boolean).join(", "));
      }
    }

    if (r.elteresek.length || r.tobbFeliro.length) {
      const b = resz(ki, "diff", "elozmeny-elteres");
      const ul = elem(b, "ul", "");
      for (const e of r.elteresek) {
        const ertek = Array.isArray(e.felvett) && !e.felvett.length ? K("emptyList") : e.mezo && ertekNev(e.mezo, e.felvett);
        const s = r.sorok.find((x) => x.kulcs === e.sor);
        const c = `${e.cim} (${nap(s.utolso)})` + (s.legalabb ? `, ${K("atLeast", { n: s.legalabb })}` : "");
        elem(ul, "li", "", e.fajta === "forrasok" ? K("diff.sources", { c })
          : K("diff.case", { m: mezoNev(e.mezo), v: ertek, e: K(e.eredet === "patient" ? "by.patient" : "by.other"), c }))
          .dataset.sor = e.sor;
      }
      for (const t of r.tobbFeliro) elem(ul, "li", "", K("multi", { n: t.nev, f: t.felirok, d: t.nap }));
      elem(b, "p", "hint", K("diffNote"));
    }

    const h = r.hianyok, hb = resz(ki, "gaps", "elozmeny-hiany"), hl = elem(hb, "ul", "");
    if (h.modulok.length) elem(hl, "li", "err", K("gap.modul", { m: h.modulok.map((m) => K("mod." + m)).join(", ") }));
    if (h.zarolt) elem(hl, "li", "err", K("gap.zarolt", { n: h.zarolt }));
    if (h.hibas) elem(hl, "li", "err", K("gap.hibas", { n: h.hibas }));
    if (h.ures.length) elem(hl, "li", "", K("gap.ures", { m: h.ures.map((c) => K("g." + c).toLocaleLowerCase(nyelv())).join(", ") }));
    elem(hl, "li", "", K("gap.always"));

    let csoport = null, doboz = null;
    for (const s of r.sorok) {
      if (s.csoport !== csoport) { csoport = s.csoport; doboz = resz(ki, "g." + csoport, ""); }
      sorKiir(doboz, s, irat, r, keres);
    }
    if (r.rekordok.length) {
      const d = elem(ki, "details", "elozmeny-idorend");
      elem(d, "summary", "", K("timeline", { n: r.rekordok.length }));
      for (const x of r.rekordok) iratKiir(d, x);
    }
    if (r.alairatlan) elem(ki, "p", "hint", K("unsigned"));
  }

  function resz(szulo, cim, cls) {
    const s = elem(szulo, "section", "elozmeny-resz " + cls);
    elem(s, "h3", "", K(cim));
    return s;
  }

  function sorKiir(szulo, s, irat, r, keres) {
    const d = elem(szulo, "div", "elozmeny-sor");
    const fej = elem(d, "div", "elozmeny-sorfej");
    elem(fej, "b", "", s.cim);
    if (s.allapot !== "ismert") elem(fej, "span", "jel nyitott", K("st." + s.allapot));
    const reszlet = [];
    if (s.allergia) for (const [m, v] of [["allergy.reaction", s.allergia.reakcio], ["allergy.severity", s.allergia.sulyossag]]) if (v) reszlet.push(ertekNev(m, v));
    if (s.gyogyszer) {
      const g = s.gyogyszer;
      reszlet.push(g.adagolas, g.kivaltva ? K("rx.dispensed", { d: nap(g.kivaltva) }) : K("rx.never"));
      if (g.kivaltva && !g.friss) reszlet.push(K("rx.old"));
      if (g.felirok > 1) reszlet.push(K("rx.prescribers", { n: g.felirok }));
    }
    if (s.legalabb) reszlet.push(K("atLeast", { n: s.legalabb }));
    if (s.labor) for (const l of s.labor) reszlet.push(`${l.ertek} ${l.egyseg}${l.jelzes ? ` (${K("lab." + l.jelzes)})` : ""}, ${nap(l.mikor)}`);
    if (reszlet.length) elem(d, "div", "t", reszlet.join(" · "));
    if (s.csoport === "vercsoport") elem(d, "div", "hint", K("bloodNote"));
    const f = elem(d, "details", "");
    elem(f, "summary", "", [s.kod, s.elso === s.utolso ? nap(s.utolso) : `${nap(s.elso)} – ${nap(s.utolso)}`,
      K("sources", { n: s.forrasok.length })].filter(Boolean).join(" · "));
    for (const id of s.forrasok) iratKiir(f, irat.get(id));

    if (s.esetben === "megvan") elem(fej, "span", "jel el", K("taken"));
    if (s.esetben === "lista" && r.sajat) elem(d, "div", "hint", K("listFirst"));
    if (s.esetben !== "atveheto" || !r.sajat) return;
    const b = elem(fej, "button", "apro", K("take"));
    b.type = "button";
    b.setAttribute("aria-label", `${K("take")}: ${s.cim}`);
    b.addEventListener("click", async () => {
      b.disabled = true;
      d.querySelector(".err")?.remove();
      try {
        const v = await esetPost("/api/eeszt/atvetel", { ...keres, kulcs: s.kulcs });
        frissit(v);
        b.replaceWith(elem(fej, "span", "jel el", K("taken")));
        for (const li of test.querySelectorAll(".elozmeny-elteres li")) if (li.dataset.sor === s.kulcs) li.remove();
        const e = test.querySelector(".elozmeny-elteres");
        if (e && !e.querySelector("li")) e.remove();
      } catch (e) { b.disabled = false; elem(d, "div", "err", e.message); }
    });
  }

  function iratKiir(szulo, x) {
    const d = elem(szulo, "div", "elozmeny-irat");
    elem(d, "div", "", `${nap(x.mikor)} · ${x.cim}`);
    elem(d, "div", "src", `${x.intezmeny} · ${x.szerzo}`);
    if (x.szoveg) elem(d, "div", "t", x.szoveg);
  }

  $("#elozmenyNyit").addEventListener("click", nyit);
  $("#elozmenyZar").addEventListener("click", () => ablak.close());
  ablak.addEventListener("close", () => { menet++; test.textContent = ""; $("#elozmenyKi").textContent = ""; });
  return { elokeszit };
}
