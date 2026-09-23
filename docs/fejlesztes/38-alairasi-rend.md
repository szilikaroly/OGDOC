# 38 — Aláírási rend és kulcsszemélyek: ki mit ír alá, ki jelöli ki, mi történik addig

*Generált dokumentum: `npm run docs`. Minden szám a regiszterből — a szerepek és a területek a `registry/iranyitas/kulcsszemelyek.json`-ból, a „hol tartunk” oszlop a validátor mérlegfüggvényeiből. A Word- és PDF-kiadvány: `npm run kiadvany`.*

---

## A mérleg

| | |
|---|---:|
| szerep | **26** |
| ebből helyettessel | **10** |
| aláírásra váró terület | **18** |
| ebből több szerep aláírását kéri | **13** |
| ma nyitott terület | **18** |
| regiszterfájl saját szereptérképpel | **10** |

## 1. Mi az aláírás ebben a rendszerben

A KULCSSZEMÉLY ADAT, NEM KÓD — és nem név, hanem SZEREP. A regiszter minden aláírásra váró területe a saját `szerepek` térképében megnevezi, milyen szakértő aláírása kell hozzá; ez a fájl ezeket a szerepeket EGY helyen gyűjti, és hozzáteszi, amit a területek nem tudnak: ki jelöli ki a személyt, kell-e helyettes, és mi az összeférhetetlenség.

A NÉV NEM IDE VALÓ. A kijelölt személy neve, a kijelölés dátuma és a nyilatkozat a `registry/iranyitas/helyi/kijelolesek.json`-ba kerül (gitignore-olt, helyi): az személyes adat és intézményi döntés, a repó pedig nyilvános. Itt csak az áll, MILYEN szerep kell, és MI a kijelölés szabálya.

AZ ALÁÍRÁS EBBEN A RENDSZERBEN HÁROM DOLOG EGYSZERRE: (1) KI — név és szerep; (2) MIKOR — ISO dátum; (3) MIRE — a normatív mag lenyomata (sha256, 16 hex). A lenyomat köti az aláírást a szöveghez: ha a szöveg változik, az aláírás ELAVUL, és újra kell dönteni. Aláírás indoklás nélkül nem döntés.

AMÍG NINCS ALÁÍRÁS, A RENDSZER NEM DÖNT — de nem is hallgat: kimondja, hogy mire vár. Rossz küszöbön a rendszer rosszat mond; küszöb nélkül csak hallgat, és a hallgatását megnevezi. Ez a biztonságos irány, és ez minden területen ugyanaz.

A VALIDÁLÁS: minden regiszterbeli `szerepek` kulcsnak ismert kulcsszemélynek kell lennie (vagy álnévvel ide mutatnia); minden területnek legalább egy szerepe van; minden szerep legalább egy területen aláír; a kijelölő maga nem lehet a kijelölt szerep.

## 2. A kijelölés eljárása

1. **Jelölés.** A kijelölő (rendszerint az orvosigazgató vagy az intézményvezető) írásban jelöli a személyt a szerepre. A jelölés megnevezi a szerepet ebből a regiszterből, a hatókört (mely területeken ír alá), és a kezdő dátumot.
2. **Elfogadó nyilatkozat.** A kijelölt személy aláírja az elfogadó nyilatkozatot (minta a dokumentum végén). A nyilatkozat tartalmazza az összeférhetetlenségi nyilatkozatot: a szerephez tartozó területeken nem ő a fejlesztő, és nem áll pénzügyi vagy szerzői érdekeltségben a hitelesítendő forrással.
3. **Helyettes.** Ahol a regiszter helyettest ír elő, a kijelölés egyszerre két személyre szól. A helyettes aláírása azonos hatályú, de a nyilatkozaton látszik, hogy helyettesként írt alá.
4. **Rögzítés.** A kijelölés a helyi nyilvántartásba kerül (`registry/iranyitas/helyi/kijelolesek.json`: szerep, név, kezdet, vég, kijelölő, nyilatkozat hivatkozása). A rendszer csak olyan aláírást fogad el, amelynek szerepe ebben a nyilvántartásban a dátumon élő kijelöléshez tartozik.
5. **Felülvizsgálat.** A kijelölést évente, továbbá a személy távozásakor vagy munkakörváltásakor felül kell vizsgálni. A lejárt vagy visszavont kijelölés a KORÁBBI aláírásokat nem érvényteleníti — azok a saját dátumukkal és lenyomatukkal állnak —, de új aláírást a személy már nem tehet.
6. **Négy szem.** Ahol a terület több szerepet kér („kell hozzá”), minden felsorolt szerep aláírása kell — egy személy egyszerre csak egy szerepben ír alá, akkor is, ha több szerepre van kijelölve.

## 3. Kulcsszemélyek — szerepenként

| Szerep | Mit ír alá | Kijelöli | Helyettes | Összeférhetetlenség | Területek |
|---|---|---|---|---|---|
| **klinikai vezető**<br>`klinikus` | a felülettérkép szabályainak normatív magja; minden klinikai döntés végső gazdája | intézményvezető | kötelező | nem lehet egyben fejlesztő | Felülettérkép szabályai (0/38) |
| **szülészeti osztályvezető**<br>`osztalyvezeto` (álnév: `szuleszet`) | a riasztási rend gazdája; a szepszisküszöbök és az intézményi küszöbválasztás; a perinatális gesztációs kor- és születésisúly-küszöbök; a műtői sürgősségi tartalék | orvosigazgató | kötelező | — | Kalkulátor-konstansok (0/12); Magzati normogramok (0/9); Szepszisküszöbök és intézményi választás (0/11); Perinatális küszöbök (0/6); Riasztási címzettek (0/8); mWHO kardiológiai besorolás és kardiológiai jelek (0/1); CTG (FIGO 2015) besorolási szabályok (0/1); Műtői sürgősségi tartalék (0/1); Hatóanyagok terhességi állásfoglalása (0/23) |
| **adatvédelmi tisztviselő**<br>`dpo` | GDPR 9. cikk szerinti különleges adat kezelése; a törlés előtti értesítés; a betegkérések; a megőrzési idők adatvédelmi oldala | intézményvezető (jogszabály szerint kijelölt DPO) | nem kell | nem lehet a kezelt adat klinikai gazdája | Felülettérkép szabályai (0/38); Megőrzési idők (0/14) |
| **jogász**<br>`jogasz` | a megőrzési idők és jogszabályhelyek; a licencszerződések hatóköre; a Btk. korviszony-tábla; a palliatív jogi feltételek | intézményvezető | nem kell | — | Megőrzési idők (0/14); Palliatív ellátási célok és jogi feltételek (0/1); Btk. korviszony-tábla (0/1); Kérdőív-licencek (1/10); MDR-besorolás (0/8) |
| **laboratóriumi szakorvos**<br>`labor` (álnév: `laborvezeto`) | a laborreferenciák összevetése az elsődleges táblával; a labor-szabályok a felülettérképben | laboratóriumvezető | kötelező | — | Felülettérkép szabályai (0/38); Laborreferenciák (0/32); Riasztási címzettek (0/8) |
| **fetalis medicina szakorvos (FMF-engedélyszámmal)**<br>`fetalis` | a magzati biometria és Doppler normogramjai — a mérési technika is a hitelesítés tárgya; a magzati súlybecslés konstansai | szülészeti osztályvezető | nem kell | az engedélyszám a nyilatkozat része | Kalkulátor-konstansok (0/12); Magzati normogramok (0/9) |
| **neonatológus**<br>`neonatologus` | az újszülött-küszöbök és a vérgáz; a születési súly- és testméret-görbék; az újszülött-riasztások címzettje | gyermekosztály-vezető | kötelező | — | Magzati normogramok (0/9); Perinatális küszöbök (0/6); Riasztási címzettek (0/8) |
| **gyermekgyógyász**<br>`gyermekgyogyasz` | a csecsemő- és gyermekkori sávok; az audiogram sávhatárai; az oltási naptár | gyermekosztály-vezető | kötelező | — | Perinatális küszöbök (0/6); Védőnői küszöbök: audiogram-sávok és oltási naptár (0/2) |
| **intenzív terápiás szakorvos**<br>`intenzives` | a szervi elégtelenség küszöbei és az órához kötött szepszis-csomag; az intenzív riasztási szint | intenzív osztály vezetője | kötelező | — | Szepszisküszöbök és intézményi választás (0/11); Riasztási címzettek (0/8) |
| **klinikai mikrobiológus**<br>`mikrobiologus` | a hemokultúra és az antibiotikum-sorrend a szepszisprotokollban | laboratóriumvezető | nem kell | — | Szepszisküszöbök és intézményi választás (0/11) |
| **nefrológus**<br>`nefrologus` | eGFR és kreatinin-clearance konstansai | orvosigazgató | nem kell | — | Kalkulátor-konstansok (0/12) |
| **hematológus**<br>`hematologus` | a terhességi DIC-pontszám konstansai | orvosigazgató | nem kell | — | Kalkulátor-konstansok (0/12) |
| **dietetikus**<br>`dietetikus` | a terhességi energiaszükséglet konstansai; a diétás protokollok | ápolási igazgató | nem kell | — | Kalkulátor-konstansok (0/12) |
| **kardiológus**<br>`kardiologus` | az mWHO-besorolás és a kardiológiai jelek terhességi olvasata | orvosigazgató | nem kell | — | mWHO kardiológiai besorolás és kardiológiai jelek (0/1) |
| **palliatív ellátásért felelős szakorvos**<br>`palliativ` | a felnőtt és a perinatális palliatív ellátási célok és az átadási rések | orvosigazgató | nem kell | — | Palliatív ellátási célok és jogi feltételek (0/1) |
| **klinikai gyógyszerész**<br>`gyogyszeresz` | a hatóanyagok terhességi és szoptatási állásfoglalása | intézeti főgyógyszerész | kötelező | — | Hatóanyagok terhességi állásfoglalása (0/23) |
| **ügyeletes orvos**<br>`ugyeletes` | a riasztási rend első klinikai szintje — nem személy, hanem beosztás: a mindenkori ügyeletes | szülészeti osztályvezető | beosztás | — | Riasztási címzettek (0/8) |
| **vezető szülésznő**<br>`szulesznő` | a szülésznői riasztási szint; a szülőszobai protokollok | ápolási igazgató | kötelező | — | Riasztási címzettek (0/8) |
| **konzultáns pszichiáter**<br>`pszichiater` | a perinatális mentális egészség riasztásai (EPDS, Whooley, postpartum pszichózis) | orvosigazgató | nem kell | — | Riasztási címzettek (0/8) |
| **klinikai szakpszichológus**<br>`pszichologus` | a kérdőívek fordításának validáltsága és a helyettesítő eszköz | orvosigazgató | nem kell | — | Kérdőív-licencek (1/10) |
| **kutatásvezető**<br>`kutatasvezeto` | a kérdőív-licencek megszerzése vagy a „nem használjuk” döntés; a kutatási adatkörök | intézményvezető | nem kell | a licencelt eszköz szerzője nem lehet | Kérdőív-licencek (1/10) |
| **minőségirányítási vezető**<br>`mir` | a dokumentumfa, a hatályba léptetés és a felülvizsgálati határidők | intézményvezető | kötelező | — | Minőségirányítási dokumentumfa (0/37) |
| **intézményi vezetés**<br>`vezetes` | a minőségpolitika jóváhagyása; a kulcsszemélyek kijelölése | — | nem kell | — | Minőségirányítási dokumentumfa (0/37) |
| **biobank-felelős**<br>`biobank` | a minta-életciklus SOP-jai; az ISBER-megfelelés | intézményvezető | kötelező | — | Minőségirányítási dokumentumfa (0/37) |
| **szabályozási megfelelőségért felelős személy (MDR 15. cikk)**<br>`mdr` | az MDR-besorolási kérdések és a műszaki dokumentáció | intézményvezető | nem kell | — | MDR-besorolás (0/8) |
| **fejlesztés**<br>`fejlesztes` | a felülettérkép átalakításainak műszaki megvalósíthatósága — javaslatot ad, döntést nem | projektvezető | nem kell | klinikai vagy jogi tételt nem ír alá egyedül | Felülettérkép szabályai (0/38) |

## 4. Aláírásra váró területek — a döntési regiszter

A „ma” oszlop a kész/összes arány: ahol nulla, ott a rendszer a jelzett módon viselkedik, amíg az aláírás meg nem születik. Egy terület akkor kerül le a listáról, ha minden „kell hozzá” szerep aláírt.

| ☐ | Terület | Mit írnak alá | Kell hozzá | Amíg nincs aláírás | Ma | Forrás · munkalap |
|---|---|---|---|---|---:|---|
| ☐ | **Felülettérkép szabályai** | 38 szabály normatív magja — mely mezők kerülnek át, és hogyan | klinikai vezető<br>adatvédelmi tisztviselő<br>fejlesztés<br>laboratóriumi szakorvos | a szabály mezői NEM kerülnek át a felületre | **0/38**<br>szabály (326 mező mögött) | `registry/felulet/dontes-szabalyok.json → dontesek.json`<br>npm run xlsx (Döntések lap) · npm run dontes |
| ☐ | **Kalkulátor-konstansok** | a kapu mögötti kalkulátorok konstansai közleményenként, tételesen | nefrológus<br>fetalis medicina szakorvos (FMF-engedélyszámmal)<br>dietetikus<br>hematológus<br>szülészeti osztályvezető | a kalkulátor nem fut — a mező „aláírásra vár” állapotot mutat | **0/12**<br>kalkulátor kapu mögött, 36 öröklött | `registry/kalkulatorok/hitelesitesek.json`<br>npm run kalkulator |
| ☐ | **Laborreferenciák** | a kontextusfüggő referenciatartományok az elsődleges táblával összevetve | laboratóriumi szakorvos | a sáv `assumed` marad: jelzés, nem megállapítás — a skálán kiírva | **0/32**<br>referencia (130 sáv) | `registry/labor/referencia-hitelesitesek.json`<br>npm run labref |
| ☐ | **Magzati normogramok** | a publikált görbék és a mérési technika | fetalis medicina szakorvos (FMF-engedélyszámmal)<br>neonatológus<br>szülészeti osztályvezető | percentilist nem ad | **0/9**<br>betöltött normogram | `registry/normogramok/hitelesitesek.json`<br>npm run normogram |
| ☐ | **Szepszisküszöbök és intézményi választás** | a CMQCC-küszöbök tételesen, és a CMQCC/SOMANZ eltéréseknél az intézményi döntés | szülészeti osztályvezető<br>intenzív terápiás szakorvos<br>klinikai mikrobiológus | a riasztás zárva; az eltérő küszöböknél mindkét forrás látszik, egyik sem dönt | **0/11**<br>küszöb; 2 eltérő küszöb döntés nélkül; riasztás zárva | `registry/szepszis/kuszob-hitelesitesek.json · kuszob-dontes.json`<br>npm run szepszis |
| ☐ | **Perinatális küszöbök** | újszülött-, gesztációs kor- és születésisúly-küszöbök | neonatológus<br>szülészeti osztályvezető<br>gyermekgyógyász | a mérés „nincs mihez mérni” állapotot kap; az összerendelés zárva | **0/6**<br>küszöb; összerendelés zárva | `registry/gyermek/kuszobok.json` |
| ☐ | **Megőrzési idők** | a 14 dokumentumtípus megőrzési ideje a hatályos jogszabályszöveggel összevetve | jogász<br>adatvédelmi tisztviselő | automatikus törlés nem indul; a `retention.verification` nem lehet `primary` | **0/14**<br>dokumentumtípus | `registry/documents/megorzes-hitelesitesek.json` |
| ☐ | **Riasztási címzettek** | riasztástípusonként a címzett és a következő szint | szülészeti osztályvezető<br>ügyeletes orvos<br>vezető szülésznő<br>intenzív terápiás szakorvos<br>laboratóriumi szakorvos<br>konzultáns pszichiáter<br>neonatológus | a riasztás nem adható ki — a válaszút nélküli riasztás rosszabb a semminél | **0/8**<br>riasztástípus kiadható; 8 címzett nélkül | `registry/riasztas/eszkalacio.json` |
| ☐ | **mWHO kardiológiai besorolás és kardiológiai jelek** | a 38 állapot osztálya és a 7 jel terhességi olvasata | kardiológus<br>szülészeti osztályvezető | tájékoztató — javaslatot nem ad | **0/1**<br>38 állapot, 7 jel | `registry/belgyogyaszat/mwho.json · kardio-jelek.json` |
| ☐ | **Palliatív ellátási célok és jogi feltételek** | a 13 ellátási cél és a 3 jogi feltétel §-hivatkozása | palliatív ellátásért felelős szakorvos<br>jogász | a jogi feltételt a rendszer jelzi, de nem alkalmazza | **0/1**<br>13 ellátási cél, 3 jogi feltétel | `registry/belgyogyaszat/palliativ.json` |
| ☐ | **Btk. korviszony-tábla** | a beleegyezési korhatár és a büntethetőség mátrixa a hatályos szöveggel összevetve | jogász | a besorolást közli, de nem következtet belőle | **0/1**<br>tábla | `registry/gyermek/beleegyezes-btk.json` |
| ☐ | **CTG (FIGO 2015) besorolási szabályok** | a második olvasat szabályai — a klinikus besorolását nem írja felül | szülészeti osztályvezető | csak tájékoztató; az eltérés kérdés, nem felülbírálás | **0/1**<br>3 besorolási szabály | `registry/ctg/figo2015.json` |
| ☐ | **Műtői sürgősségi tartalék** | hány sürgősségre alkalmas műtőnek kell mindig szabadon maradnia | szülészeti osztályvezető | elektív foglalás nem indul | **0/1**<br>tartalék: 1 műtő | `registry/muto/mutok.json` |
| ☐ | **Kérdőív-licencek** | minden mérőeszközre licenc + validált tételszöveg, VAGY leírt „nem használjuk” döntés — az egyetlen LEJÁRÓ aláírás | kutatásvezető<br>jogász<br>klinikai szakpszichológus | a licenceletlen eszköz nem használható | **1/10**<br>mérőeszköz rendezett (1 felvehető) | `registry/kerdoivek/licencek.json` |
| ☐ | **Minőségirányítási dokumentumfa** | melyik dokumentum melyik verziója mikortól hatályos, ki hagyta jóvá, mikor jár le a felülvizsgálata | minőségirányítási vezető<br>intézményi vezetés<br>biobank-felelős | ISO-kontroll nem bizonyítható; az akkreditáció nem indulhat | **0/37**<br>dokumentum hatályban | `registry/mir/allapot.json` |
| ☐ | **Védőnői küszöbök: audiogram-sávok és oltási naptár** | a hallásszűrés sávhatárai; a folyamatos és kampányoltások naptára | gyermekgyógyász | az audiogram megrajzolható, megítélést nem ad; az oltás esedékességét nem adja | **0/2**<br>audiogram-sávok, oltási naptár | `registry/vedono/audiogram.json · oltasok.json` |
| ☐ | **Hatóanyagok terhességi állásfoglalása** | hatóanyagonként a terhességi alkalmazhatóság forrással | klinikai gyógyszerész<br>szülészeti osztályvezető | a felírás terhességi jelzés nélkül marad | **0/23**<br>hatóanyag | `registry/gyogyszerek/` |
| ☐ | **MDR-besorolás** | a 8 besorolási kérdés és a 14 műszaki tétel | szabályozási megfelelőségért felelős személy (MDR 15. cikk)<br>jogász | az AI-almodul zárva; a rendszer nem állítja magáról, hogy orvostechnikai eszköz vagy hogy nem az | **0/8**<br>besorolási kérdés; műszaki tétel 0/14 | `registry/mdr/besorolas.json` |

## 5. Az aláírás rekordja

Minden területen ugyanaz a három elem, a terület saját regiszterfájljában:

```json
{ "nev": "…", "szerep": "labor", "datum": "2026-09-23", "lenyomat": "a1b2c3d4e5f60718", "indoklas": "…" }
```

- **nev, szerep** — a szerep ebből a regiszterből; a név a helyi kijelölési nyilvántartásban élő kijelöléshez tartozik.
- **datum** — ISO nap.
- **lenyomat** — a normatív mag sha256-lenyomatának első 16 hex jegye (`npm run dontes` írja ki). Ha a szöveg változik, az aláírás elavul.
- **indoklas** — egy mondat. Aláírás indoklás nélkül nem döntés.
- Tételes területeken (kalkulátor, szepszis) az aláírás felsorolja, **melyik** konstanst vagy küszöböt vetették össze; ami kimarad, arra nem terjed ki.

## 6. Minták

### Kijelölő és elfogadó nyilatkozat

| | |
|---|---|
| Szerep (regiszterkulcs) | |
| Kijelölt személy neve, beosztása | |
| Helyettes neve, beosztása | |
| Hatókör (területek) | |
| Kezdő nap · felülvizsgálat napja | |
| Kijelölő neve, beosztása, aláírása, dátum | |
| Kijelölt elfogadó aláírása, dátum | |
| Összeférhetetlenségi nyilatkozat | *„A hatókörbe tartozó területeken nem vagyok fejlesztő, és a hitelesítendő forrásokkal nem állok szerzői vagy pénzügyi érdekeltségben.”* |

### Aláírási jegyzőkönyv (ülés)

| | |
|---|---|
| Terület · tétel | |
| A normatív mag lenyomata | |
| Döntés (átvesszük · átalakítva · nem vesszük át) | |
| Indoklás (egy mondat) | |
| Aláírók (név, szerep, dátum) | |
| Dokumentum-hivatkozás (jegyzőkönyv száma) | |
| Rögzítés a regiszterben (fájl, commit) | |

