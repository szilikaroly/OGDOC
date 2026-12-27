# 60 — Kórházi labortartományok, a reagens szerint

A speciális laborok (AMH, FSH, TSH, D-dimer és társaik) eredménye a használt
reagenstől függ, ezért a normáltartományuk is. Ezt a tartományt a kórház adja
meg az admin felületen: **Admin › Speciális laborok normáltartománya**.

## Mi érvényes egy mérésre

1. **Kritikus küszöb** (`domain.critical`). A kórházi tartomány nem írja felül.
2. **Kórházi tartomány**, ha van a mérés helyére és idejére.
3. **Irodalmi tartomány** a regiszterből, ha a kórház nem adott meg, vagy arra a
   helyzetre nem adott meg. Ilyenkor az olvasat indoklása ezt kimondja.

| Kérdés | Szabály |
|---|---|
| Melyik kórház? | Ahol a beteg a mérés idején feküdt. A legközelebbi szint nyer: telephely, intézet, intézmény, klinika. |
| Felvétel előtti mérés? | A laborja ismeretlen, a kórházi tartomány nem alkalmazható rá. |
| Reagensváltás? | Új bejegyzés, kezdőnappal. A régi leletek a régi tartományon maradnak, a trend jelzi a váltást. |
| Téves bejegyzés? | Visszavonás indokkal. Nem törlődik, és újra az előző érvényes. |
| Több sáv jön szóba? | Ismeretlen kornál vagy ciklusfázisnál csak akkor van olvasat, ha mindegyik ugyanazt mondja. A sávok mind látszanak. |

## Ciklusfázis

Az FSH, az LH és az ösztradiol tartománya fázisonként más. Ha a kórház így adta
meg, a mérés alatt megjelenik a fázisválasztó (`ctx.cyclePhase`).

- A bejegyzés a **minta napjára** szól (budapesti naptári nap), nem a rögzítésére.
  Régebbi mintáé az Idősor táblázatában adható meg.
- A **postmenopauza** a későbbi mintákra is érvényes, amíg mást nem rögzítenek.
  A korábbiakra nem.
- A **nem besorolható** (hormonkezelés, vérzéskimaradás, rendszertelen ciklus)
  és a **nem ismert** válasznál minden sáv szóba jön, mint bejegyzés nélkül.
- Ha az utolsó két minta más fázisból való, a trend ezt kiírja: a különbség
  élettani is lehet. A hirtelen változás jelzése ettől megmarad.

## Amit a rögzítés ellenőriz

A reagens, a forrás és a kezdőnap kötelező. A mértékegységet a rögzítő külön
megerősíti; átváltás nincs, mert egy elcserélt egység hihető számot ad. Az
egymást átfedő sáv hiba. Az irodalmitól több mint ötszörösen eltérő felső
határ, és az egészében kritikus sáv csak külön megerősítéssel rögzül. Az ötszörös
határ fejlesztői választás, nem klinikai küszöb.

## Amit NEM tud

- **A jóváhagyás nem aláírás.** Az admin bejegyzi a laborszakorvos nevét. A
  regiszter hitelesítési kapuit ez nem nyitja meg (l. 45).
- **A ciklusfázist nem számolja ki.** Az utolsó menstruációból csak a ciklusnapot
  írja a választó mellé; a fázisról a klinikus dönt.
- **A „speciális” lista** a `registry/labor/delta-check.json` csoportja, aláíratlan
  javaslat. Rutin laborhoz a felületen nem adható meg tartomány.
- **Az epikrízis** a kórházi tartományt a `helyi` beállításból veszi; a weben ma
  nincs epikrízis, ezért ezt még semmi nem adja át.
- A kalkulátorok és a szabályok saját, beépített határait nem módosítja.

| Fájl | Mi ez |
|---|---|
| `core/lab/korhazi.ts` | kiválasztás, olvasat, ellenőrzés |
| `web/tartomany-api.ts` | admin végpontok (`/api/admin/tartomany…`) |
| `web/public/labor-admin.js` | az admin lap |
| `<adatkönyvtár>/labor-tartomanyok.json` | a kórház adata; nem része a repónak |
