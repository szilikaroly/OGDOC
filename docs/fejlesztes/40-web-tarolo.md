# 40 — A webes réteg a tárolón

*Az 1. lépés utolsó nyitva maradt tétele: a `web/` csontváz eddig nem használta
a `core/store/`-t. Most használja — és az, ami továbbra sem megy, meg van
nevezve.*

---

## Mit mondott az 1. lépés

> **Ami továbbra is nyitva van:** a `KeyStore` mögé HSM vagy KMS kell (a kulcs
> tartóssága szándékosan nem ezé a rétegé), és a `web/` csontváz még nem ezt
> használja — ahhoz hitelesítés kell, ami külön lépés. A rendszer tehát **még
> mindig nem futhat valódi betegadaton**, de már nem a tároló miatt.

Ez a lépés a második felét oldja meg — és közben pontosítja, mit jelent a
„hitelesítés külön lépés".

---

## Mi lett éles

| | Előtte | Most |
|---|---|---|
| tárolás | memória, újraindításkor elveszik | **titkosított fájlarchívum**, túléli az újraindítást |
| jogosultság | nincs | **három réteg** minden olvasásnál és írásnál |
| auditnapló | nincs | **külön fájlban**, az adat előtt írva |
| elkülönítés | egy eset, globálisan | esetenként külön lánc, kulcs és archívum |

A három jogosultsági réteg HTTP-n keresztül végigjátszható, és mindegyik
**látható eredményt** ad:

```
szerepkör          auditor → /api/case          403  „auditnaplót olvas, leletet nem”
ellátási kapcsolat Idegen Imre → /api/case      403  „a diploma nem ad jogot”
időablak           Régi Rezső → /api/case       403  „a kapcsolat MÁR NEM ÉL”
                   Minta Anna → /api/case       200  jogalap: ellátási kapcsolat
```

Egy jogosultsági réteg, amit a kiszolgáló egyetlen ponton megkerül, ugyanolyan
hasznos, mint amelyik nincs is — ezért a tesztek **valódi kiszolgálót**
indítanak valódi fájlrendszerre, és nem a függvényeket hívják közvetlenül.

---

## A hitelesítés

Az első változatban a cselekvőt egy ellenőrizetlen kérésfejléc állította. **Ez
megszűnt:** jelszavas belépés, munkamenet-süti és kötelező első jelszócsere van
(`core/auth/`, `web/auth-api.ts`). Hiányzik mögüle az SSO vagy kártyás
azonosítás és a második tényező.

A kiszolgáló `OGDOC_SYNTHETIC=1` nélkül csak akkor indul el, ha az éles üzem
minden feltétele teljesül. Hogy most melyik hiányzik, azt a `GET /api/kapu`
mondja meg.

---

## Két elutasítás, amit nem szabad összemosni

| | HTTP | Kié | Mi a teendő |
|---|---|---|---|
| jogosultsági (`denied`) | **403** | a tárolóé | emberi döntés kell hozzá; audit sor keletkezik róla |
| érvényességi (tartomány, levezetett mező) | **200**, `ok: false` | a regiszteré | a felületen javítandó szám |

A regiszter érvényességi ellenőrzése **a naplózás előtt** fut le: érvénytelen
érték nem kerülhet a naplóba, mert a napló utólag nem javítható.

A tároló háromféle bukása külön státuszt kap, mert a teendő mindháromnál más:
`denied` → 403 · `corrupt` → 409 (mentésből visszaállítani) · `unreadable` →
410 (a kulcs megsemmisült — a törlés így néz ki).

A **hibás kérés** (rossz JSON, nem szöveg a felhasználónév, értelmezhetetlen
útvonal) 400-as, a túl nagy 413-as. Az 500 a kiszolgáló saját hibája.

---

## Téves bejegyzés visszavonása

Az elírt értéket új érték javítja. A **rossz mezőbe vagy rossz beteghez** írt
adatot vissza kell tudni vonni: `GET /api/bejegyzesek` felsorolja a mező
bejegyzéseit, `POST /api/visszavonas` egyet visszavon, kötelező indokkal.

A napló nem módosul: új, `withdraw` műveletű bejegyzés kerül a végére, amely az
eredetire mutat. A visszajátszás ettől kihagyja az értéket, a képernyőn áthúzva
marad ott, a visszavonó nevével és az indokkal. Visszavonni az tud, aki az
esetbe írhat. A beteg utolsó neve nem vonható vissza, csak javítható.

---

## Milyen eredettel írhat a felület

A feloldás az eredetre épít, ezért azt nem mondhatja meg bárki. HTTP-n két
eredet fogadható el: `clinician`, és `prefilled`, de az utóbbi csak akkor, ha a
rendszer éppen azt az értéket javasolja. A beteg, a készülék és az import
nevében ezen az úton nem lehet írni.

---

## Az auditnapló és aki olvashatja

Új, kimondott szabály a `core/store/hozzaferes.ts`-ben:

```ts
export const AUDIT_READERS: Role[] = ["auditor", "dpo"];
```

**Miért nem `Action`.** Az `Action` az, ami az ESETTEL történik; az auditnapló
olvasása egy *másik objektum* olvasása. `Action`-né téve az auditnapló olvasása
bekerülne a saját maga által naplózott műveletek közé.

**A klinikus kimarad**, és ez szándékos: az auditnapló megmondja, kit láttak el
hol és mikor — egy kollégára rákeresni benne nem gyógyítás.

**Az auditnapló nem tartalmaz értéket**, csak azonosítót: ki, mit, mikor,
milyen alapon. A megőrzési ideje más, mint a leleté, és a lelet másolása bele
új adatkezelés volna. Teszt őrzi.

**Az elutasítás is naplózódik.** A sikertelen kísérlet legalább annyira
érdekes, mint a sikeres: a naplózatlan kopogtatásból lesz a betörés.

---

## Az archívum épsége — jog nélkül

A `GET /api/archive` **nem kér cselekvőt**, és nem ad vissza tartalmat. Az
üzemeltetőnek és a mentésellenőrzőnek nincs joga a lelethez, de kell tudnia,
hogy a mentés ép — és ez a rejtjelezett alakon, kulcs nélkül ellenőrizhető.

A levágott véget a lánc maga nem mutatja meg, ezért a végpont a horgonnyal is
összeveti, és külön kiírja, hány láncnak nincs horgonya.

---

## Mit bizonyít a teszt

`test/web.test.ts` — 22 teszt, valódi kiszolgálóval és valódi fájlrendszerrel:

1. **A kapu** — szintetikus jelzés nélkül a folyamat nem nulla kóddal áll le, és
   az üzenet megnevezi a hiányt.
2. **A három jogosultsági réteg** külön-külön, HTTP-státusszal és indoklással.
3. **Cselekvő nélkül nincs adat**, és nincs alapértelmezett felhasználó.
4. **Az írás átmegy a tárolón**, és a levezetés utána fut (a MAP `derived`).
5. **Elutasított írás után nem nő a napló** — a jogosultság nem utólagos szűrő.
6. **A kétféle elutasítás** külön státuszt kap.
7. **Az auditnapló**: szerepkör-elkülönítés, külön fájl, érték nélkül,
   elutasítással együtt.
8. **A lemezre írt eset titkosítva van** — sem a változóazonosító, sem az érték
   nem olvasható ki nyílt szövegben.
9. **Az eset túléli az újraindítást**, és a levezetett mezők újraszámolva
   jönnek vissza, nem a naplóból.

---

## Hol van a kód

| | |
|---|---|
| a tároló összekötése | `web/tarolo-api.ts` |
| a hitelesítés | `web/auth-api.ts`, `core/auth/` |
| fejlesztői kulcstár, naplónyelő | `web/kulcsok.ts` |
| kiszolgáló | `web/server.ts` |
| auditolvasási jog | `core/store/hozzaferes.ts` → `canReadAudit` |
| tesztek | `test/web.test.ts` (22) |

Adatkönyvtár: `OGDOC_DATA` (alapértelmezés `ogdoc/.adat/`), a `.gitignore`
kizárja.

---

## Ami továbbra is nyitva van

**A második tényező és az SSO vagy kártyás azonosítás.** A jelszavas belépés
működik, valódi betegadathoz önmagában nem elég.

**A kulcsőrzés.** A `FileKeyStore` a kulcsokat a titkosított adat *mellé* írja —
éles rendszerben pontosan az, amit nem szabad. A csere egyetlen `KeyStore`
implementáció; a tároló és a webes réteg egyetlen sora sem változik tőle.

**A többesetes kezelés.** **MEGVAN**, lásd a következő szakaszt.

**A törlés útja.** ~~Végpont még nem tartozik hozzá.~~ **MEGVAN:** a DPO
törlési felülete a `deletable` / `survivesRevocation` szabályokra épül, kétágú
visszavonással és tanúsítvánnyal —
[`41-torles.md`](41-torles.md).

---

## Több beteg, több eset

**A nyilvántartás** (`nyilvantartas.json`) felvételi, áthelyezési és
elbocsátási eseményeket tart álnevesített azonosítókkal, hellyel és időponttal.
Név, születési dátum és TAJ nincs benne: azok a beteg saját titkosított
láncában állnak, és olvasáskor kerülnek az eset fölé. Így a beteg minden
esetében ugyanaz a név látszik.

**Kettős felvétel.** Az egyezést kulcsolt lenyomat (HMAC) keresi. Azonos TAJ
esetén csak új eset nyitható ugyanahhoz a beteghez; azonos névnél és születési
dátumnál a felvevő dönt. A rendszer nem von össze magától.

**Hozzáférés.** A lista ugyanazt a szabályt használja, mint az eset
megnyitása: beosztás és fekvés együtt ad jogot. Áthelyezéskor a jog a hellyel
mozog, elbocsátáskor azonnal megszűnik.

**Átvitel a korábbi esetből.** Ha a beteg újra felvételre kerül, a vércsoport,
az allergia és a kórelőzmény átjön (tulajdonosi döntés, 2026-12-27). A
mezőnkénti besorolás a `registry/nyilvantartas/atvitel.json`-ban áll, klinikai
aláírás nélkül:

| | Mi történik |
|---|---|
| megtörtént tény, allergia, vércsoport | érvényes az új esetben, eredeti dátummal, megerősítésre várva |
| „nem volt”, darabszám, életmód, szedett készítmény | javaslat: elfogadásig nem érték, mert azóta változhatott |
| az akkori terhesség adatai, EESZT-rizikókód, „megkérdezték” | nem jön át |

Új bejegyzés mindig megelőzi az átvettet. A vércsoportot kattintás nem erősíti
meg, csak új eredmény; az eltérő eredmény ellentmondást jelez. A régi esetet a
felvevő továbbra sem nyithatja meg: az átvitel egy célra szóló, naplózott
olvasás. Ha egy régi eset olvashatatlan, a felvevő figyelmeztetést kap.

**Ami szándékosan nincs:**

- az elbocsátott eset a felületről nem nyitható újra;
- a TAJ ellenőrző számjegyének szabálya nincs a jogszabály szövegével
  összevetve (`core/nyilvantartas/nyilvantartas.ts` → `tajSzam`).

| | |
|---|---|
| nyilvántartás | `core/nyilvantartas/nyilvantartas.ts` |
| átvitel a korábbi esetből | `core/nyilvantartas/atvitel.ts` |
| lista, felvétel, áthelyezés, elbocsátás | `web/esetek-api.ts` |
| tesztek | `test/esetek.test.ts`, `test/web.test.ts` |
