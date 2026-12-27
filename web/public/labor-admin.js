/**
 * ADMIN: a speciális laborok normáltartománya kórházanként, a reagens szerint.
 *
 * A vizsgálatok, a helyzetek és a ciklusfázisok listája a kiszolgálóról jön;
 * ez a fájl egyetlen vizsgálatnevet és egyetlen számot sem ismer.
 */
let KORHAZ = "";

/** Tizedesvesszővel és ponttal is; az üres mező nyitott határ, a hibás szöveg NaN. */
const szamBe = (s) => (s.trim() === "" ? null : Number(s.trim().replace(",", ".")));

export async function laborAdmin(gyoker, { api, adminPost, T, esc, lang }) {
  const d = await api("/api/admin/tartomanyok?lang=" + lang);
  if (!d.korhazak.some((h) => h.id === KORHAZ)) KORHAZ = d.korhazak.at(-1)?.id ?? "";
  const szam = (x) => x.toLocaleString(lang, { maximumFractionDigits: 6, useGrouping: false });
  const nap = (s) => new Date(s).toLocaleDateString(lang);
  const opciok = (lista, elotag, valasztott) => lista.map((x) =>
    `<option value="${esc(x)}"${x === valasztott ? " selected" : ""}>${esc(T(elotag + x))}</option>`).join("");
  const savSor = (s) => {
    const kor = s.korTol != null || s.korIg != null ? `${s.korTol ?? 0}–${s.korIg ?? "∞"} ${T("tart.years")}` : "";
    const mikor = [T("tart.ctx." + s.kontextus), s.fazis && T("tart.fazis." + s.fazis), kor].filter(Boolean).join(", ");
    const hatar = s.low === null ? `≤ ${szam(s.high)}` : s.high === null ? `≥ ${szam(s.low)}` : `${szam(s.low)}–${szam(s.high)}`;
    return `<div><span class="hint">${esc(mikor)}:</span> <b class="szam">${esc(hatar)}</b></div>`;
  };

  const itt = d.tartomanyok.filter((x) => x.hely === KORHAZ);
  const elo = (id) => itt.find((x) => x.valtozo === id && x.allapot === "ervenyes");
  const teljesSor = (x) => `<div class="tart-bejegyzes">
      <b>${esc(x.reagens)}</b>${x.keszulek ? ` · ${esc(x.keszulek)}` : ""}
      <span class="jel ${x.allapot === "ervenyes" ? "el" : x.allapot === "jovobeli" ? "nyitott" : "lejart"}">${T("tart.all." + x.allapot)}</span>
      ${x.savok.map(savSor).join("")}
      <div class="hint">${T("tart.since", { d: nap(x.ervenyesTol) })} · ${T("admin.source")}: ${esc(x.forras)} · ${
        T("tart.recordedBy", { n: esc(x.rogzitette.nev), d: nap(x.rogzitette.mikor) })}</div>
      ${x.visszavonva
        ? `<div class="hint">${T("tart.withdrawnBy", { n: esc(x.visszavonva.nev), d: nap(x.visszavonva.mikor) })}: ${esc(x.visszavonva.miert)}</div>`
        : `<div>${x.jovahagyta
            ? `<span class="hint">${T("tart.approvedBy", { n: esc(x.jovahagyta.nev) })}</span>`
            : `<span class="jel nyitott">${T("tart.notApproved")}</span> <button type="button" class="apro" data-muvelet="jovahagyas" data-id="${esc(x.id)}">${T("tart.approve")}</button>`}
           <button type="button" class="apro" data-muvelet="visszavonas" data-id="${esc(x.id)}">${T("tart.withdraw")}</button></div>`}
    </div>`;

  gyoker.innerHTML = `
    <p class="hint">${esc(T("tart.intro"))}</p>
    <label class="tart-korhaz">${T("tart.hospital")} <select id="tartKorhaz">${d.korhazak.map((h) =>
      `<option value="${esc(h.id)}"${h.id === KORHAZ ? " selected" : ""}>${esc(h.nev)}</option>`).join("")}</select></label>
    <p class="hint">${T("tart.coverage", { n: d.vizsgalatok.filter((v) => elo(v.id)).length, m: d.vizsgalatok.length })}</p>
    <div id="tartUrlap"></div>
    <div class="tabla-gorgo"><table class="tart"><thead><tr><th>${T("tart.test")}</th><th>${T("tart.range")}</th><th></th></tr></thead><tbody>
      ${d.vizsgalatok.map((v) => {
        const most = elo(v.id), tobbi = itt.filter((x) => x.valtozo === v.id && x !== most);
        return `<tr data-vizsgalat="${esc(v.id)}"><td><b>${esc(v.nev)}</b><br><span class="hint">${esc(v.egyseg)}</span></td>
          <td>${most ? teljesSor(most) : `<span class="hint">${T(v.irodalmi ? "tart.literature" : "tart.missing")}</span>`}
            ${tobbi.length ? `<details><summary>${T("tart.others", { n: tobbi.length })}</summary>${tobbi.map(teljesSor).join("")}</details>` : ""}</td>
          <td><button type="button" class="apro" data-uj="${esc(v.id)}">${T(most ? "tart.change" : "tart.add")}</button></td></tr>`;
      }).join("")}
    </tbody></table></div>`;

  const ujra = () => laborAdmin(gyoker, { api, adminPost, T, esc, lang });
  gyoker.querySelector("#tartKorhaz").addEventListener("change", (e) => { KORHAZ = e.target.value; ujra(); });

  /* ── JÓVÁHAGYÁS ÉS VISSZAVONÁS: a kérdés a bejegyzésnél nyílik ─────── */
  for (const g of gyoker.querySelectorAll("[data-muvelet]")) g.addEventListener("click", () => {
    const { muvelet, id } = g.dataset, hol = g.parentElement;
    const kulcs = muvelet === "jovahagyas" ? "nev" : "miert";
    hol.innerHTML = `<form class="tart-kerdes"><label>${T(muvelet === "jovahagyas" ? "tart.approver" : "tart.withdrawWhy")}
      <input name="v" required maxlength="300"></label>
      <button type="submit" class="apro">${T(muvelet === "jovahagyas" ? "tart.approve" : "tart.withdraw")}</button>
      <button type="button" class="apro" data-megse>${T("beteg.cancel")}</button><span class="err" role="alert"></span></form>`;
    const f = hol.firstElementChild;
    f.v.focus();
    f.querySelector("[data-megse]").addEventListener("click", ujra);
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      try { await adminPost("/api/admin/tartomany/" + muvelet, { id, [kulcs]: f.v.value }); await ujra(); }
      catch (hiba) { f.querySelector(".err").textContent = hiba.message; }
    });
  });

  /* ── ÚJ TARTOMÁNY ───────────────────────────────────────────────────── */
  const savMezo = (s = {}) => `<tr>
      <td><select name="kontextus" aria-label="${esc(T("tart.situation"))}">${opciok(d.kontextusok, "tart.ctx.", s.kontextus)}</select></td>
      <td><select name="fazis" aria-label="${esc(T("tart.phase"))}"><option value="">${T("tart.anyPhase")}</option>${opciok(d.fazisok, "tart.fazis.", s.fazis)}</select></td>
      ${["korTol", "korIg", "low", "high"].map((n) =>
        `<td><input name="${n}" inputmode="decimal" autocomplete="off" size="6" aria-label="${esc(T("tart." + n))}" value="${s[n] == null ? "" : szam(s[n])}"></td>`).join("")}
      <td><button type="button" class="apro" data-torol aria-label="${esc(T("tart.removeBand"))}">×</button></td></tr>`;

  const urlap = (v) => {
    const regi = elo(v.id), hova = gyoker.querySelector("#tartUrlap");
    hova.innerHTML = `<form><fieldset><legend>${esc(v.nev)} · ${esc(v.egyseg)}</legend>
      <label>${T("tart.reagent")} <input name="reagens" required maxlength="300" autocomplete="off" placeholder="${esc(T("tart.reagentHint"))}"></label>
      <label>${T("tart.device")} <input name="keszulek" maxlength="300" autocomplete="off" value="${esc(regi?.keszulek ?? "")}"></label>
      <label>${T("tart.validFrom")} <input name="ervenyesTol" type="date" required></label>
      <label>${T("tart.source")} <input name="forras" required maxlength="300" autocomplete="off" placeholder="${esc(T("tart.sourceHint"))}"></label>
      <div class="teljes tabla-gorgo"><table class="tart-savok"><thead><tr>${["situation", "phase", "korTol", "korIg", "low", "high"]
        .map((n) => `<th>${T("tart." + n)}</th>`).join("")}<th></th></tr></thead><tbody>${
        (regi?.savok ?? [{}]).map(savMezo).join("")}</tbody></table>
        <button type="button" class="apro" id="tartUjSav">${T("tart.addBand")}</button></div>
      <p class="hint teljes">${esc(T("tart.bandNote"))}</p>
      <label>${T("tart.approverOptional")} <input name="jovahagyta" maxlength="300" autocomplete="off"></label>
      <label class="teljes sorban"><input type="checkbox" name="egyseg" required> <span>${T("tart.unitConfirm", { u: esc(v.egyseg) })}</span></label>
      <div class="teljes err" role="alert"></div>
      <label class="teljes sorban" data-megerosit hidden><input type="checkbox" name="megerositve"> <span>${esc(T("tart.confirmOdd"))}</span></label>
      <div class="teljes"><button type="submit" class="fo-gomb">${T("tart.save")}</button>
        <button type="button" data-megse>${T("beteg.cancel")}</button></div>
    </fieldset></form>`;
    const f = hova.firstElementChild, sorok = f.querySelector("tbody");
    f.querySelector("#tartUjSav").addEventListener("click", () => sorok.insertAdjacentHTML("beforeend", savMezo()));
    f.querySelector("[data-megse]").addEventListener("click", () => { hova.textContent = ""; });
    sorok.addEventListener("click", (e) => { if (e.target.closest("[data-torol]")) e.target.closest("tr").remove(); });
    // A megerősítés arra szól, amire rákérdeztünk: átírt számokra újra kérdezni kell.
    sorok.addEventListener("input", () => { f.megerositve.checked = false; f.querySelector("[data-megerosit]").hidden = true; });
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      const hiba = f.querySelector(".err");
      hiba.textContent = "";
      const savok = [...sorok.rows].map((tr) => {
        const m = (n) => tr.querySelector(`[name="${n}"]`).value;
        return { kontextus: m("kontextus"), fazis: m("fazis") || null,
          korTol: szamBe(m("korTol")), korIg: szamBe(m("korIg")), low: szamBe(m("low")), high: szamBe(m("high")) };
      });
      // A NaN a JSON-ban null lenne, vagyis nyitott határ: a hibás szám itt áll meg.
      if (savok.some((s) => Object.values(s).some((x) => Number.isNaN(x)))) { hiba.textContent = T("tart.notNumber"); return; }
      try {
        await adminPost("/api/admin/tartomany", {
          valtozo: v.id, hely: KORHAZ, reagens: f.reagens.value, keszulek: f.keszulek.value, forras: f.forras.value,
          egyseg: f.egyseg.checked ? v.egyseg : null, savok, jovahagyta: f.jovahagyta.value,
          ervenyesTol: new Date(f.ervenyesTol.value + "T00:00").toISOString(), megerositve: f.megerositve.checked });
        await ujra();
        gyoker.querySelector(`[data-vizsgalat="${CSS.escape(v.id)}"]`)?.scrollIntoView({ block: "center" });
      } catch (x) {
        hiba.textContent = x.message;
        if (x.body?.kind === "megerosites") f.querySelector("[data-megerosit]").hidden = false;
      }
    });
    hova.scrollIntoView({ block: "start" });
    f.reagens.focus({ preventScroll: true });
  };
  for (const g of gyoker.querySelectorAll("[data-uj]")) {
    g.addEventListener("click", () => urlap(d.vizsgalatok.find((v) => v.id === g.dataset.uj)));
  }
}
