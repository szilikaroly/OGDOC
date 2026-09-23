#!/usr/bin/env python3
"""
ALÁÍRÁSI REND ÉS KULCSSZEMÉLYEK — Word- és PDF-kiadvány.

Bemenet: docs/kiadvany/alairasi-rend.json (node tools/gen-alairasi-rend.ts --json).
Kimenet: docs/kiadvany/OGDOC-alairasi-rend.docx. A PDF a Chromiummal készül (tools/gen-alairasi-pdf.mjs) — ugyanabból a JSON-ból.

Minden szám és név a JSON-ból jön — ez a szkript csak tördel. A kiadvány az
aláíró embereknek szól: a vezetőnek, aki kijelöl, és a szakértőnek, aki aláír.
"""
import json
from pathlib import Path
from docx import Document
from docx.shared import Pt, Cm, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.oxml.ns import qn
from docx.oxml import OxmlElement

ROOT = Path(__file__).resolve().parent.parent
KI = ROOT / "docs" / "kiadvany"
A = json.loads((KI / "alairasi-rend.json").read_text(encoding="utf8"))

TINTA = RGBColor(0x19, 0x1B, 0x20); HALVANY = RGBColor(0x6E, 0x73, 0x7E)
KEK = RGBColor(0x0F, 0x47, 0xAF); ROZSA = RGBColor(0xA6, 0x3D, 0x52)

doc = Document()
for s in doc.sections:
    s.page_width, s.page_height = Cm(21), Cm(29.7)
    s.left_margin = s.right_margin = Cm(2); s.top_margin = Cm(2); s.bottom_margin = Cm(1.8)
st = doc.styles["Normal"]; st.font.name = "DejaVu Sans"; st.font.size = Pt(9.5); st.font.color.rgb = TINTA
st.element.rPr.rFonts.set(qn("w:eastAsia"), "DejaVu Sans")
for name, size, color in [("Heading 1", 16, TINTA), ("Heading 2", 12.5, TINTA), ("Heading 3", 10.5, ROZSA)]:
    h = doc.styles[name]; h.font.name = "DejaVu Sans"; h.font.size = Pt(size); h.font.bold = True; h.font.color.rgb = color
    h.element.rPr.rFonts.set(qn("w:eastAsia"), "DejaVu Sans")

def cella_hatter(cell, hexszin):
    tcPr = cell._tc.get_or_add_tcPr(); shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear"); shd.set(qn("w:color"), "auto"); shd.set(qn("w:fill"), hexszin); tcPr.append(shd)

def p(text="", style=None, size=None, color=None, bold=False, italic=False, align=None, after=4):
    para = doc.add_paragraph(style=style)
    r = para.add_run(text); r.bold = bold; r.italic = italic
    if size: r.font.size = Pt(size)
    if color: r.font.color.rgb = color
    if align: para.alignment = align
    para.paragraph_format.space_after = Pt(after)
    return para

def szemcsik(text):
    para = p(text.upper(), size=8, color=ROZSA, bold=True, after=2)
    para.runs[0].font.name = "DejaVu Sans"
    return para

def tabla(fejlec, sorok, szelesseg, fej_hatter="F6F1EC", meret=8.5):
    t = doc.add_table(rows=1, cols=len(fejlec)); t.style = "Table Grid"; t.alignment = WD_TABLE_ALIGNMENT.CENTER
    t.autofit = False
    for i, (c, w) in enumerate(zip(t.rows[0].cells, szelesseg)):
        c.width = Cm(w); c.text = ""; r = c.paragraphs[0].add_run(fejlec[i]); r.bold = True; r.font.size = Pt(meret)
        cella_hatter(c, fej_hatter)
    for sor in sorok:
        cells = t.add_row().cells
        for i, (c, w) in enumerate(zip(cells, szelesseg)):
            c.width = Cm(w); c.text = ""
            ertek = sor[i]
            if isinstance(ertek, tuple): txt, opts = ertek
            else: txt, opts = ertek, {}
            r = c.paragraphs[0].add_run(str(txt)); r.font.size = Pt(meret)
            if opts.get("bold"): r.bold = True
            if opts.get("mono"): r.font.name = "DejaVu Sans Mono"
            if opts.get("color"): r.font.color.rgb = opts["color"]
            if opts.get("hatter"): cella_hatter(c, opts["hatter"])
    doc.add_paragraph().paragraph_format.space_after = Pt(2)
    return t

def pct(a): return f"{a['kesz']}/{a['osszes']}" if a["osszes"] else "—"

# ── Címlap
szemcsik("OGDOC · irányítási dokumentum · " + A["datum"])
p("Aláírási rend és kulcsszemélyek", style="Heading 1", after=2)
p("Ki mit ír alá, ki jelöli ki, és mi történik, amíg nincs aláírás", size=12, color=HALVANY, after=10)
m = A["merleg"]
tabla(["Mérleg", ""], [
    ("szerep", (str(m["szerep"]), {"bold": True})),
    ("ebből kötelező helyettessel", str(m["helyettesKotelezo"])),
    ("aláírásra váró terület", (str(m["terulet"]), {"bold": True})),
    ("ebből több szerep aláírását kéri (négy szem)", str(m["tobbSzemes"])),
    ("ma nyitott terület", (str(m["nyitottTerulet"]), {"bold": True, "color": ROZSA})),
    ("regiszterfájl saját szereptérképpel", str(m["regiszterFajl"])),
], [9, 4])
p("Ez a dokumentum generált: minden szám a rendszer regisztereiből jön (registry/iranyitas/kulcsszemelyek.json és a területek saját hitelesítési fájljai), ugyanazokból a függvényekből, amelyekkel a rendszer önmagát ellenőrzi. A Markdown-változat: docs/fejlesztes/38-alairasi-rend.md. Ha a kettő eltér, ez a régebbi.", size=8.5, color=HALVANY, italic=True, after=10)

# ── 1. Mi az aláírás
p("1. Mi az aláírás ebben a rendszerben", style="Heading 2")
for bek in str(A["note"]).split("\n\n"):
    p(bek, after=5)

# ── 2. Eljárás
p("2. " + A["eljaras"]["cim"], style="Heading 2")
for l in A["eljaras"]["lepesek"]:
    para = doc.add_paragraph(); para.paragraph_format.space_after = Pt(4); para.paragraph_format.left_indent = Cm(0.6)
    para.paragraph_format.first_line_indent = Cm(-0.6)
    r = para.add_run(f"{l['n']}.  {l['cim']}. "); r.bold = True
    para.add_run(l["szoveg"])

# ── 3. Szerepek
doc.add_page_break()
p("3. Kulcsszemélyek — szerepenként", style="Heading 2")
p("A kijelölés szerepre szól, nem személyre: a név a helyi kijelölési nyilvántartásba kerül. A „területek” oszlop mutatja, hol tart ma az aláírás (kész/összes).", color=HALVANY, size=8.5, after=6)
sorok = []
for s in A["szerepek"]:
    kulcs = s["id"] + ((" · álnév: " + ", ".join(s["alnevek"])) if s.get("alnevek") else "")
    helyettes = "beosztás" if s.get("beosztas") else ("kötelező" if s.get("helyettes") else "nem kell")
    ter = "; ".join(f"{t['cim']} ({pct(t['allas'])})" for t in s["teruletek"]) or "—"
    sorok.append([(s["cim"] + "\n" + kulcs, {"bold": True}), s["mit"], "—" if s.get("kijelolo_maga") else s["kijelolo"], helyettes, s.get("osszeferhetetlenseg") or "—", ter])
tabla(["Szerep", "Mit ír alá", "Kijelöli", "Helyettes", "Összeférhetetlenség", "Területek (ma)"], sorok, [3.2, 4.4, 2.4, 1.6, 2.6, 2.8], meret=7.5)

# ── 4. Döntési regiszter
doc.add_page_break()
p("4. Aláírásra váró területek — a döntési regiszter", style="Heading 2")
p("A „ma” oszlop a kész/összes arány. Ahol nulla, ott a rendszer a jelzett módon viselkedik, amíg az aláírás meg nem születik: nem dönt, de kimondja, mire vár. Egy terület akkor kerül le a listáról, ha minden „kell hozzá” szerep aláírt.", color=HALVANY, size=8.5, after=6)
sorok = []
for t in A["teruletek"]:
    kesz = t["allas"]["osszes"] and t["allas"]["kesz"] >= t["allas"]["osszes"]
    sorok.append([("☑" if kesz else "☐", {"bold": True}), (t["cim"], {"bold": True}), t["mit"], "\n".join(t["szerepCimek"]), t["hatas"],
                  (pct(t["allas"]) + "\n" + (t["allas"].get("megjegyzes") or ""), {"bold": True, "color": (KEK if kesz else ROZSA)}),
                  (t["forras"] + ("" if t["munkalap"] == "—" else "\n" + t["munkalap"]), {"mono": True})])
tabla(["", "Terület", "Mit írnak alá", "Kell hozzá", "Amíg nincs aláírás", "Ma", "Forrás · munkalap"], sorok, [0.6, 2.6, 3.2, 2.4, 3.3, 2.0, 2.9], meret=7)

# ── 5. Rekord
p("5. Az aláírás rekordja", style="Heading 2")
p("Minden területen ugyanaz a három elem, a terület saját regiszterfájljában:", after=3)
para = p('{ "nev": "…", "szerep": "labor", "datum": "' + A["datum"] + '", "lenyomat": "a1b2c3d4e5f60718", "indoklas": "…" }', size=8.5, after=6)
para.runs[0].font.name = "DejaVu Sans Mono"
for sor in [
    "nev, szerep — a szerep ebből a regiszterből; a név a helyi kijelölési nyilvántartásban a dátumon élő kijelöléshez tartozik.",
    "datum — ISO nap.",
    "lenyomat — a normatív mag sha256-lenyomatának első 16 hex jegye (npm run dontes írja ki). Ha a szöveg változik, az aláírás elavul, és újra kell dönteni.",
    "indoklas — egy mondat. Aláírás indoklás nélkül nem döntés.",
    "Tételes területeken (kalkulátor, szepszis) az aláírás felsorolja, melyik konstanst vagy küszöböt vetették össze; ami kimarad, arra nem terjed ki.",
    "A kérdőív-licenc az egyetlen lejáró aláírás: dátumhoz kötött, a megújítás külön aláírás.",
]:
    para = doc.add_paragraph(style="List Bullet"); para.add_run(sor); para.paragraph_format.space_after = Pt(2)

# ── 6. Minták
doc.add_page_break()
p("6. Minták", style="Heading 2")
p("Kijelölő és elfogadó nyilatkozat", style="Heading 3")
tabla(["", ""], [
    ("Szerep (regiszterkulcs)", ""), ("Kijelölt személy neve, beosztása", ""), ("Helyettes neve, beosztása", ""),
    ("Hatókör — területek", ""), ("Kezdő nap · felülvizsgálat napja", ""),
    ("Összeférhetetlenségi nyilatkozat", ("„A hatókörbe tartozó területeken nem vagyok fejlesztő, és a hitelesítendő forrásokkal nem állok szerzői vagy pénzügyi érdekeltségben.”", {"color": HALVANY})),
    ("Kijelölő neve, beosztása", ""), ("Kijelölő aláírása · dátum", "\n\n"), ("Kijelölt elfogadó aláírása · dátum", "\n\n"), ("Helyettes elfogadó aláírása · dátum", "\n\n"),
], [5.5, 11.5], meret=8.5)
p("Aláírási jegyzőkönyv (ülés)", style="Heading 3")
tabla(["", ""], [
    ("Terület · tétel", ""), ("A normatív mag lenyomata", ""), ("Döntés (átvesszük · átalakítva · nem vesszük át)", ""),
    ("Indoklás (egy mondat)", "\n"), ("Aláírók — név, szerep, dátum", "\n\n\n"), ("Dokumentum-hivatkozás (jegyzőkönyv száma)", ""),
    ("Rögzítés a regiszterben (fájl, commit)", ""),
], [5.5, 11.5], meret=8.5)

# lábléc: oldalszám
for s in doc.sections:
    f = s.footer.paragraphs[0]; f.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    r = f.add_run("OGDOC · Aláírási rend és kulcsszemélyek · " + A["datum"] + " · "); r.font.size = Pt(7.5); r.font.color.rgb = HALVANY
    for tag, txt in [("begin", None), (None, "PAGE"), ("end", None)]:
        run = f.add_run(); run.font.size = Pt(7.5); run.font.color.rgb = HALVANY
        if tag:
            el = OxmlElement("w:fldChar"); el.set(qn("w:fldCharType"), tag); run._r.append(el)
        else:
            el = OxmlElement("w:instrText"); el.set(qn("xml:space"), "preserve"); el.text = txt; run._r.append(el)

docx = KI / "OGDOC-alairasi-rend.docx"
doc.save(docx)
print("→", docx.relative_to(ROOT))
