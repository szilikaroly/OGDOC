# 60 — EESZT-előzmények: az összegzőablak

*Demens, eszméletlen vagy ellentmondásosan nyilatkozó betegnél a kikérdezett
anamnézis nem elég. Az ablak a máshol keletkezett iratokat fűzi össze.*

## Mikor él

| Állapot | Feltétel | Mit tud |
|---|---|---|
| `inaktiv` | nincs EESZT-kapcsolat | felsorolja, mi hiányzik |
| `proba` | szintetikus üzem | három kitalált betegen kipróbálható |
| `eles` | nyitott EESZT-kapuk **és** bekötött kapcsolat | valódi lekérdezés |

Éles üzemben a kitalált minták be sem töltődnek. A valódi kapcsolat az
`ElozmenyForras` egy megvalósítása lesz a `web/server.ts` `eles: null` helyén;
**ma nincs ilyen**.

## Mit mutat, ebben a sorrendben

1. **Amit azonnal tudni kell**: allergia, véralvadásra ható szer, epilepszia, beültetett eszköz, vércsoport.
2. **Eltérések**: az esetben rögzített „nem” és az iratok ellentmondása, az iratok
   egymás közti ellentmondása, több felíró opioidnál és nyugtatónál. A rendszer
   nem mondja meg, melyik az igaz, és a beteget nem minősíti.
3. **Ami hiányozhat**: nem válaszoló modul, zárolt irat, irat nélküli témák.
4. A részletek, minden sor mögött a forrásirattal.

Nyelvi modell nincs benne: minden sor kódból és dátumból számolódik.

## Szabályok

- **A hiányból nem lesz „nem”.** Nemleges érték sosem keletkezik és nem vehető át.
- **A gyanú nem betegség**, a mostani terhesség szövődménye nem „korábbi”.
- **Semmi nem kerül magától az esetbe.** Az átvett tétel az orvos bejegyzése, `eeszt:<irat>` forrással.
- **A vércsoport nem vehető át**: a kattintás nem lelet.
- **Megerősítetlen allergialistához nem ír hozzá**, mert azzal a többi tételt is megerősítené.
- **Az eredményt nem tároljuk**; az átvétel újra lekérdez. Minden lekérdezés auditsor.
- **A sürgősségi lekérdezés** a zárolt iratokat is hozza, indokkal, megjelölve a naplóban.
- Eltérő születési dátumnál az előzmény nem jelenik meg: lehet, hogy másik betegé.

## Nyitott

- A `registry/eeszt/elozmeny-szabalyok.json` **aláíratlan**: a kód–mező párok, az
  „azonnal” lista, a 90 napos, két felírós határ és a 180, illetve 300 napos ablak.
- Ki nézi át utólag a sürgősségi lekérdezéseket, és mennyi időn belül.
- Az EESZT valódi üzenetformátuma és hozzáférési szabályai a csatlakozási
  dokumentációból ellenőrizendők. A zárolás és a sürgősségi hozzáférés leírása a
  lakossági tájékoztatón alapul (e-egeszsegugy.gov.hu, digitális önrendelkezés).

## Fájlok

`core/eeszt/elozmeny.ts` · `web/elozmeny-api.ts` · `web/public/elozmeny.js` ·
`registry/eeszt/elozmeny-szabalyok.json` · `registry/eeszt/elozmeny-mintak.json` ·
`test/elozmeny.test.ts`
