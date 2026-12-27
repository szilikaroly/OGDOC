/**
 * NYELVEK — és a szabály, ami miatt ez nem egy `??` operátor.
 *
 * A rendszer 846 változójából ma 30-nak van angol címkéje. Ha a felület
 * nyelvváltásnál csendben visszaesne a magyarra, a felhasználó **angol
 * felületet látna magyar tartalommal**, és nem tudná, melyik szó melyik —
 * pont az a néma helyettesítés, amit a rendszer minden más ponton tilt.
 *
 * HÁROM SZINT, ÉS A KETTŐ KÖZÖTTI KÜLÖNBSÉG A LÉNYEG:
 *
 *   FELÜLETI SZÖVEG   gombok, fejlécek, állapotnevek. A MIÉNK, tehát
 *                     lefordítjuk. Hiányzó kulcs = build-hiba.
 *   KLINIKAI TARTALOM változónevek, leletszövegek, javaslatok. Ezek
 *                     SZAKMAI SZÖVEGEK: a rögtönzött fordítás nem
 *                     ugyanaz a fogalom. Ha nincs meg a célnyelven, a
 *                     forrásnyelvi alak jelenik meg — MEGJELÖLVE.
 *   MÉRŐESZKÖZ        validált kérdőívek tételszövege. Itt a fordítás
 *                     LICENC és eljárás kérdése: nem jelenik meg
 *                     rögtönzött alakban, sehogy.
 *
 * A második szint az, amit a legtöbb rendszer elront. Egy „Cervix length"
 * helyett megjelenő „Cervix hossza” nem hiba — az a HELYES viselkedés,
 * feltéve, hogy a felhasználó LÁTJA, hogy ez nem fordítás.
 */
import type { I18n, Lang } from "./types.ts";

export const LANGS: Lang[] = ["hu", "en"];
export const SOURCE_LANG: Lang = "hu";

export interface Picked {
  text: string;
  /** Melyik nyelven van, amit visszaadtunk. */
  lang: Lang;
  /** Igaz, ha NEM a kért nyelven — a felületnek ezt jelölnie kell. */
  fallback: boolean;
}

/**
 * A KÉRT NYELV, VAGY A FORRÁSNYELV — MEGJELÖLVE.
 *
 * Nem `??`-lánc, mert az elrejti, hogy fordítás történt-e. A hívó eldöntheti,
 * hogy a jelölést megmutatja-e; azt nem döntheti el, hogy megtudja-e.
 */
export function pick(x: I18n | undefined, lang: Lang): Picked {
  const want = x?.[lang];
  if (want) return { text: want, lang, fallback: false };
  const src = x?.[SOURCE_LANG];
  if (src) return { text: src, lang: SOURCE_LANG, fallback: true };
  for (const l of LANGS) {
    const any = x?.[l];
    if (any) return { text: any, lang: l, fallback: true };
  }
  return { text: "", lang, fallback: false };
}

/** Csak a szöveg — ott, ahol a jelölésnek nincs helye (napló, összehasonlítás). */
export function L(x: I18n | undefined, lang: Lang = SOURCE_LANG): string {
  return pick(x, lang).text;
}

/* ── A FELÜLET SAJÁT SZÖVEGEI ───────────────────────────────────────── */

/**
 * EZ A MIÉNK, TEHÁT LEFORDÍTJUK.
 *
 * Nem klinikai tartalom: gombok, állapotnevek, fejlécek. Itt a hiányzó
 * fordítás nem „forrásnyelvi alak", hanem HIBA — a `missingUiStrings()`
 * kimutatja, és a teszt bukik rá.
 */
export const UI: Record<string, I18n> = {
  // ── navigátor és modulfejléc ─────────────────────────────────────────
  "nav.title":      { hu: "Modulok", en: "Modules" },
  "nav.search":     { hu: "Keresés a mezők között", en: "Search fields" },
  "nav.searchHint": { hu: "Címke vagy azonosító — a találatot tartalmazó modul kinyílik",
                      en: "Label or identifier — modules with matches open" },
  "nav.results":    { hu: "{n} találat {m} modulban", en: "{n} matches in {m} modules" },
  "nav.noResults":  { hu: "Nincs találat", en: "No matches" },
  "nav.expandAll":  { hu: "Mind kinyit", en: "Expand all" },
  "nav.collapseAll":{ hu: "Mind becsuk", en: "Collapse all" },
  "nav.open":       { hu: "Modulok megnyitása", en: "Open modules" },
  "mod.filled":     { hu: "{n} / {m} kitöltve", en: "{n} / {m} filled" },
  "mod.fields":     { hu: "{m} mező", en: "{m} fields" },
  "mod.keyExplain": { hu: "A modul kulcsa a regiszterben", en: "The module key in the register" },
  "mod.titleFallback": {
    hu: "Ennek a modulnak nincs címe a regiszterben — a nyers kulcs látszik.",
    en: "This module has no title in the register — the raw key is shown." },
  "assist.title":   { hu: "Segéd", en: "Assist" },
  // ── feladat, haladás, nyelv, segítség ────────────────────────────────
  "fn.start":       { hu: "Fő funkciók", en: "Main functions" },
  "fn.all":         { hu: "Minden mező", en: "All fields" },
  "fn.other":       { hu: "Egyebek", en: "Other" },
  "fn.planned":     { hu: "tervezett — még nincs mező", en: "planned — no fields yet" },
  "fn.fields":      { hu: "{n} mező", en: "{n} fields" },
  "fn.filled":      { hu: "{n} / {m}", en: "{n} / {m}" },
  "fn.virtual":     { hu: "más modulok mezőiből — egy mező egy helyen", en: "from other modules — each field in one place" },
  "ctx.strip":      { hu: "Kontextus", en: "Context" },
  "ctx.weeksDays":  { hu: "{w} hét + {d} nap", en: "{w} wk + {d} d" },
  "ctx.empty":      { hu: "Nincs rögzített terhességi kontextus — a referenciák nem választhatók.", en: "No pregnancy context recorded — reference ranges cannot be chosen." },
  "density.compact":{ hu: "Tömör", en: "Compact" },
  "density.roomy":  { hu: "Tágas", en: "Roomy" },
  "density.explain":{ hu: "Tömör: két oszlop, kisebb sorok, az azonosító csak ráállva.", en: "Compact: two columns, tighter rows, the id on hover only." },
  "feladat.title":  { hu: "Feladat", en: "Task" },
  "feladat.all":    { hu: "Betegút — minden modul", en: "Care pathway — all modules" },
  "feladat.explain":{ hu: "A feladat azt dönti el, mi van nyitva és elöl. Amit láthatsz, azt a jogosultságod dönti el — a feladat nem szűkít.",
                      en: "The task decides what is open and up front. What you may see is decided by your assignment — a task never narrows it." },
  "feladat.opened": { hu: "{n} modul nyitva ehhez a feladathoz", en: "{n} modules open for this task" },
  "halad.summary":  { hu: "{n} kitöltve · {v} látható mező · {t} összesen", en: "{n} filled · {v} visible fields · {t} in total" },
  "lang.coverage":  { hu: "{p}% klinikai címke", en: "{p}% clinical labels" },
  "lang.uiOnly":    { hu: "csak a felület", en: "interface only" },
  "field.hint":     { hu: "Mit érdemes tudni", en: "Worth knowing" },
  "meres.kritikus": { hu: "kritikus küszöbön kívül", en: "beyond critical threshold" },
  "meres.referencianKivul": { hu: "referencián kívül", en: "outside reference" },
  "meres.savban":   { hu: "sávban", en: "within band" },
  "meres.nemErtekelheto": { hu: "nem megállapítható", en: "cannot be assessed" },
  "meres.nincsKuszob": { hu: "nincs mihez mérni", en: "nothing to measure against" },
  "meres.referencia": { hu: "referenciatartomány", en: "reference range" },
  "meres.korhazi":  { hu: "kórházi tartomány ({r})", en: "hospital range ({r})" },
  "meres.kritikusSav": { hu: "beavatkozási küszöb — nem referencia", en: "intervention threshold — not a reference" },
  "app.statusGate": { hu: "Éles üzem", en: "Production gate" },
  "app.title":            { hu: "OGDOC — klinikai mag", en: "OGDOC — clinical core" },
  "app.lang":             { hu: "Nyelv", en: "Language" },
  "app.sourceMarker":     { hu: "forrásnyelvi", en: "source language" },
  "app.sourceExplain": {
    hu: "Ez a szöveg nincs lefordítva a választott nyelvre. A forrásnyelvi " +
        "alak jelenik meg — a rendszer nem fordít gépileg klinikai szöveget.",
    en: "This text has not been translated into the selected language. The " +
        "source-language form is shown — the system does not machine-translate " +
        "clinical text.",
  },

  "app.reset":            { hu: "Eset ürítése", en: "Clear case" },

  /* ── HITELESÍTÉS ─────────────────────────────────────────────────── */
  "auth.gateLoading":     { hu: "A kapu állapota betöltés alatt…",
                            en: "Loading gate status…" },
  "auth.signIn":          { hu: "Bejelentkezés", en: "Sign in" },
  "auth.username":        { hu: "Felhasználónév", en: "Username" },
  "auth.password":        { hu: "Jelszó", en: "Password" },
  "auth.signInButton":    { hu: "Belépés", en: "Sign in" },
  "auth.signOut":         { hu: "Kilépés", en: "Sign out" },
  "auth.admin":           { hu: "Admin", en: "Admin" },
  "auth.mustChange":      { hu: "Jelszót cserélni kell", en: "Password change required" },
  "auth.mustChangeWhy": {
    hu: "Ez a jelszó kiosztott vagy alapértelmezett. Amíg érvényben van, a fiók " +
        "annyit ér, amennyit a kiosztás csatornája. A rendszer nem kér nagybetűt " +
        "és számot — HOSSZÚT kér: legalább 12 karaktert, és egy négyszavas " +
        "jelmondat erősebb, mint a „Jelszo1!”.",
    en: "This password was issued or is the default. While it stands, the account " +
        "is worth exactly what the channel that issued it was worth. The system " +
        "does not ask for capitals and digits — it asks for LENGTH: at least 12 " +
        "characters, and a four-word passphrase beats „Passw0rd!”.",
  },
  "auth.currentPassword": { hu: "Jelenlegi jelszó", en: "Current password" },
  "auth.newPassword":     { hu: "Új jelszó", en: "New password" },
  "auth.change":          { hu: "Csere", en: "Change" },
  "auth.noAssignment":    { hu: "nincs élő megbízás", en: "no live assignment" },
  "auth.openEnded":       { hu: "nyitott", en: "open-ended" },
  "auth.until":           { hu: "-ig", en: " until" },
  "auth.places":          { hu: "hely", en: "places" },
  "auth.defaultStands": {
    hu: "Az „admin” fiók jelszava még mindig „admin” — az első dolgod a csere.",
    en: "The „admin” account still has the password „admin” — change it first.",
  },

  /* ── BEJEGYZÉSEK ÉS VISSZAVONÁS ──────────────────────────────────── */
  "bejegyzes.open":        { hu: "Bejegyzések", en: "Entries" },
  "bejegyzes.note": {
    hu: "Elírt értéknél rögzítse a helyeset. Visszavonni azt kell, ami rossz mezőbe vagy " +
        "rossz beteghez került: a naplóban megmarad, de többé nem számít.",
    en: "For a mistyped value, enter the correct one. Withdraw an entry made in the wrong field " +
        "or for the wrong patient: it stays in the log but no longer counts.",
  },
  "bejegyzes.none":        { hu: "Ennél a mezőnél nincs bejegyzés.", en: "This field has no entries." },
  "bejegyzes.by":          { hu: "rögzítette: {n}, {t}", en: "recorded by {n}, {t}" },
  "bejegyzes.measured":    { hu: "mérés ideje: {t}", en: "measured: {t}" },
  "bejegyzes.withdraw":    { hu: "Visszavonás", en: "Withdraw" },
  "bejegyzes.reason":      { hu: "Miért téves?", en: "Why is it wrong?" },
  "bejegyzes.sure":        { hu: "Visszavonom", en: "Withdraw entry" },
  "bejegyzes.withdrawn":   { hu: "Visszavonta: {n}, {t}. Indok: {r}", en: "Withdrawn by {n}, {t}. Reason: {r}" },

  /* ── AUDITNAPLÓ ──────────────────────────────────────────────────── */
  "audit.title":          { hu: "Auditnapló", en: "Audit log" },
  "audit.note":           { hu: "A legutóbbi {n} esemény. Leletet nem tartalmaz.",
                            en: "The latest {n} events. It contains no clinical values." },
  "audit.filter":         { hu: "Szűrés névre, esetre, mezőre", en: "Filter by name, case or field" },
  "audit.when":           { hu: "Mikor", en: "When" },
  "audit.who":            { hu: "Ki", en: "Who" },
  "audit.what":           { hu: "Művelet", en: "Action" },
  "audit.case":           { hu: "Eset", en: "Case" },
  "audit.why":            { hu: "Jogalap vagy elutasítás oka", en: "Basis or reason for refusal" },
  "audit.read":           { hu: "olvasás", en: "read" },
  "audit.write":          { hu: "írás", en: "write" },
  "audit.export":         { hu: "export", en: "export" },
  "audit.print":          { hu: "nyomtatás", en: "print" },
  "audit.delete":         { hu: "törlés", en: "delete" },
  "audit.login":          { hu: "belépés", en: "sign-in" },
  "audit.denied":         { hu: "elutasítva", en: "refused" },

  /* ── ADMIN PANEL ─────────────────────────────────────────────────── */
  "admin.title":          { hu: "Adminisztráció", en: "Administration" },
  "admin.close":          { hu: "Bezár", en: "Close" },
  "admin.intro": {
    hu: "A rendszergazda felhasználót és megbízást kezel — LELETET NEM OLVAS. Ha " +
        "klinikai hozzáférés kell, adj magadnak klinikusi megbízást: az látszik, " +
        "névvel, indokkal és időablakkal. A különbség nem a lehetőség, hanem a nyom.",
    en: "The administrator manages users and assignments — and does NOT read " +
        "records. If clinical access is needed, grant yourself a clinician " +
        "assignment: it shows, with a name, a reason and a time window. The " +
        "difference is not the possibility but the trace.",
  },
  "admin.tabAccess":      { hu: "Felhasználók és megbízások", en: "Users and assignments" },

  /* ── ADMIN: KÓRHÁZI LABORTARTOMÁNYOK ─────────────────────────────── */
  "tart.title":           { hu: "Speciális laborok normáltartománya", en: "Reference ranges of special laboratory tests" },
  "tart.intro": {
    hu: "A tartomány a kórházban használt reagenshez tartozik. Ahol meg van adva, a betegek leletét ez alapján " +
        "értékeli a rendszer, az irodalmi tartomány helyett. Reagensváltáskor adjon meg új tartományt: a korábbi " +
        "leletek a régi tartomány szerint maradnak értékelve. A kritikus küszöböket ez nem módosítja.",
    en: "The range belongs to the reagent used in the hospital. Where given, patient results are assessed by it " +
        "instead of the published range. When the reagent changes, add a new range: earlier results stay assessed " +
        "by the old one. Critical thresholds are not affected." },
  "tart.hospital":        { hu: "Kórház vagy telephely", en: "Hospital or site" },
  "tart.coverage":        { hu: "Megadva: {n} / {m} vizsgálat", en: "Given: {n} of {m} tests" },
  "tart.test":            { hu: "Vizsgálat", en: "Test" },
  "tart.range":           { hu: "Érvényes tartomány", en: "Range in force" },
  "tart.literature":      { hu: "nincs megadva, az irodalmi tartomány érvényes", en: "not given, the published range applies" },
  "tart.missing":         { hu: "nincs megadva, és irodalmi tartomány sincs", en: "not given, and there is no published range either" },
  "tart.add":             { hu: "Megadás", en: "Add" },
  "tart.change":          { hu: "Új tartomány", en: "New range" },
  "tart.others":          { hu: "További bejegyzések ({n})", en: "Other entries ({n})" },
  "tart.since":           { hu: "Érvényes ettől: {d}", en: "In force from {d}" },
  "tart.recordedBy":      { hu: "rögzítette: {n}, {d}", en: "recorded by {n}, {d}" },
  "tart.withdrawnBy":     { hu: "Visszavonta: {n}, {d}", en: "Withdrawn by {n}, {d}" },
  "tart.approvedBy":      { hu: "Jóváhagyta: {n}", en: "Approved by {n}" },
  "tart.notApproved":     { hu: "laborszakorvosi jóváhagyás nélkül", en: "without laboratory specialist approval" },
  "tart.approve":         { hu: "Jóváhagyás bejegyzése", en: "Record approval" },
  "tart.approver":        { hu: "A jóváhagyó laborszakorvos neve", en: "Name of the approving laboratory specialist" },
  "tart.approverOptional": { hu: "Jóváhagyó laborszakorvos (később is megadható)", en: "Approving laboratory specialist (can be added later)" },
  "tart.withdraw":        { hu: "Visszavonás", en: "Withdraw" },
  "tart.withdrawWhy":     { hu: "Miért vonja vissza", en: "Reason for withdrawal" },
  "tart.all.ervenyes":    { hu: "érvényes", en: "in force" },
  "tart.all.jovobeli":    { hu: "később lép életbe", en: "not yet in force" },
  "tart.all.korabbi":     { hu: "korábbi", en: "earlier" },
  "tart.all.visszavont":  { hu: "visszavont", en: "withdrawn" },
  "tart.reagent":         { hu: "Reagens", en: "Reagent" },
  "tart.reagentHint":     { hu: "gyártó és megnevezés", en: "manufacturer and name" },
  "tart.device":          { hu: "Készülék", en: "Analyser" },
  "tart.validFrom":       { hu: "Mikortól mérnek ezzel", en: "In use from" },
  "tart.source":          { hu: "A számok forrása", en: "Source of the numbers" },
  "tart.sourceHint":      { hu: "pl. a reagens leírása, kiadás", en: "e.g. package insert, revision" },
  "tart.situation":       { hu: "Helyzet", en: "Situation" },
  "tart.phase":           { hu: "Ciklusfázis", en: "Cycle phase" },
  "tart.anyPhase":        { hu: "mindegy", en: "any" },
  "tart.korTol":          { hu: "Kor, ettől", en: "Age from" },
  "tart.korIg":           { hu: "Kor, eddig", en: "Age to" },
  "tart.low":             { hu: "Alsó határ", en: "Lower limit" },
  "tart.high":            { hu: "Felső határ", en: "Upper limit" },
  "tart.years":           { hu: "év", en: "years" },
  "tart.addBand":         { hu: "+ Újabb sáv", en: "+ Add band" },
  "tart.removeBand":      { hu: "Sáv törlése", en: "Remove band" },
  "tart.bandNote": {
    hu: "Az üres határ nyitott. A kor betöltött évben értendő, mindkét vége beleszámít. Ciklusfázisokat akkor adjon " +
        "meg, ha a reagens leírása külön közli őket; a rendszer a fázist nem tudja, ezért a szóba jövő sávokat mind kiírja.",
    en: "An empty limit is open. Age is in completed years, both ends included. Enter cycle phases only if the package " +
        "insert lists them separately; the system does not know the phase, so it shows every band that may apply." },
  "tart.unitConfirm":     { hu: "A számok <b>{u}</b> egységben állnak. A rendszer nem vált át.", en: "The numbers are in <b>{u}</b>. The system does not convert." },
  "tart.confirmOdd":      { hu: "Ellenőriztem, a számok helyesek", en: "I have checked, the numbers are correct" },
  "tart.notNumber":       { hu: "Valamelyik határ nem szám.", en: "One of the limits is not a number." },
  "tart.save":            { hu: "Tartomány rögzítése", en: "Save range" },
  "tart.ctx.nonpregnant": { hu: "nem terhes", en: "not pregnant" },
  "tart.ctx.pregnancy.t1": { hu: "terhes, 1. trimeszter", en: "pregnant, 1st trimester" },
  "tart.ctx.pregnancy.t2": { hu: "terhes, 2. trimeszter", en: "pregnant, 2nd trimester" },
  "tart.ctx.pregnancy.t3": { hu: "terhes, 3. trimeszter", en: "pregnant, 3rd trimester" },
  "tart.ctx.postpartum":  { hu: "gyermekágy (42 napig)", en: "postpartum (42 days)" },
  "tart.fazis.follicularis": { hu: "follicularis fázis", en: "follicular phase" },
  "tart.fazis.ovulacios": { hu: "ovuláció", en: "ovulation" },
  "tart.fazis.lutealis":  { hu: "lutealis fázis", en: "luteal phase" },
  "fazis.kerdes":         { hu: "Ciklusfázis a mintavétel napján ({t})", en: "Cycle phase on the day of sampling ({t})" },
  "fazis.ciklusnap":      { hu: "{n}. ciklusnap", en: "cycle day {n}" },
  "fazis.valtas": {
    hu: "Az utolsó két minta más ciklusfázisból való, a különbség élettani is lehet.",
    en: "The last two samples are from different cycle phases; the difference may be physiological.",
  },
  "tart.fazis.postmenopauza": { hu: "postmenopauza", en: "postmenopause" },

  "admin.users":          { hu: "Felhasználók", en: "Users" },
  "admin.assignments":    { hu: "Megbízások", en: "Assignments" },
  "admin.sessions":       { hu: "Élő munkamenetek", en: "Live sessions" },
  "admin.newUser":        { hu: "Új felhasználó", en: "New user" },
  "admin.grant":          { hu: "Megbízás adása", en: "Grant assignment" },
  "admin.name":           { hu: "Név", en: "Name" },
  "admin.loginName":      { hu: "Belépőnév", en: "Login name" },
  "admin.provider":       { hu: "Szolgáltató", en: "Provider" },
  "admin.state":          { hu: "Állapot", en: "State" },
  "admin.lastLogin":      { hu: "Utolsó belépés", en: "Last sign-in" },
  "admin.lock":           { hu: "Zárol", en: "Lock" },
  "admin.unlock":         { hu: "Felold", en: "Unlock" },
  "admin.create":         { hu: "Létrehoz", en: "Create" },
  "admin.initialPassword": { hu: "Kezdő jelszó (min. 12)", en: "Initial password (min. 12)" },
  "admin.issuedMustChange": {
    hu: "A kiosztott jelszót a felhasználónak cserélnie kell az első belépéskor.",
    en: "The issued password must be changed by the user at first sign-in.",
  },
  "admin.who":            { hu: "Ki", en: "Who" },
  "admin.group":          { hu: "Csoport", en: "Group" },
  "admin.scope":          { hu: "Hatókör", en: "Scope" },
  "admin.from":           { hu: "Mettől", en: "From" },
  "admin.to":             { hu: "Meddig", en: "To" },
  "admin.source":         { hu: "Forrás", en: "Source" },
  "admin.grantedBy":      { hu: "Adta / miért", en: "Granted by / why" },
  "admin.revoke":         { hu: "Visszavon", en: "Revoke" },
  "admin.live":           { hu: "él", en: "live" },
  "admin.notLive":        { hu: "nem él", en: "not live" },
  "admin.why":            { hu: "Miért", en: "Why" },
  "admin.whyPlaceholder": { hu: "pl. délelőttös műszak, szülőszoba",
                            en: "e.g. morning shift, delivery ward" },
  "admin.manual":         { hu: "kézi", en: "manual" },
  "admin.roster":         { hu: "beosztás (műszak)", en: "roster (shift)" },
  "admin.timeBound": {
    hu: "Ez a csoport MŰSZAKHOZ KÖTÖTT: a „meddig” kötelező. A műszaknak van vége, a jognak vele.",
    en: "This group is SHIFT-BOUND: the end time is required. The shift ends, and the right with it.",
  },
  "admin.notTimeBound": {
    hu: "Ennél a csoportnál a nyitott időablak megengedett — de akkor kimondottan.",
    en: "An open-ended window is permitted for this group — but then it must be stated.",
  },
  "admin.lockReason": {
    hu: "Miért zárolod? Indoklás nélkül utólag nem különböztethető meg a fegyelmi intézkedés az elgépeléstől.",
    en: "Why are you locking this account? Without a reason a disciplinary action cannot later be told apart from a typo.",
  },
  "admin.mustChangeFlag": { hu: "jelszót cserélni", en: "must change password" },
  "admin.sessionStart":   { hu: "Kezdet", en: "Started" },
  "admin.lastActivity":   { hu: "Utolsó tevékenység", en: "Last activity" },
  "admin.problems":       { hu: "gond a megbízásokban", en: "problems in assignments" },
  "admin.none":           { hu: "nincs", en: "none" },
  "admin.liveOf":         { hu: "ebből él", en: "of which live" },
  "admin.gateLive":       { hu: "Éles üzem", en: "Production readiness" },
  "app.actor":            { hu: "Cselekvő", en: "Actor" },
  "app.case":             { hu: "Eset", en: "Case" },
  "app.entries":          { hu: "bejegyzés", en: "entries" },
  "app.basis":            { hu: "jogalap", en: "basis" },
  "app.pickActor":        { hu: "— válassz cselekvőt —", en: "— choose an actor —" },

  "dpo.title":            { hu: "Törlési rendelkezés", en: "Deletion order" },
  "dpo.intro": {
    hu: "A törlés visszafordíthatatlan. Előbb nézd meg, mi történne — és mi az, " +
        "ami helyette most is teljesíthető.",
    en: "Deletion is irreversible. First see what would happen — and what can " +
        "be done instead, today.",
  },
  "dpo.preview":          { hu: "Mi történne?", en: "What would happen?" },
  "dpo.revoke":           { hu: "Kutatási hozzájárulás visszavonása", en: "Withdraw research consent" },
  "dpo.blocked":          { hu: "A törlés nem hajtható végre", en: "Deletion cannot proceed" },
  "dpo.remedy":           { hu: "Mi hárítaná el", en: "What would clear it" },
  "dpo.ends":             { hu: "Megszűnik", en: "Ends" },
  "dpo.stays":            { hu: "Marad", en: "Stays" },
  "form.title":           { hu: "Űrlap", en: "Form" },
  "form.generated":       { hu: "a regiszterből generálva", en: "generated from the registry" },
  "form.confirmPending":  { hu: "Megerősítésre vár", en: "Awaiting confirmation" },
  "form.section":         { hu: "Szakasz", en: "Section" },
  "form.field":           { hu: "Mező", en: "Field" },
  "form.unit":            { hu: "Mértékegység", en: "Unit" },
  "form.value":           { hu: "Érték", en: "Value" },
  "form.save":            { hu: "Mentés", en: "Save" },
  "form.saved":           { hu: "Mentve", en: "Saved" },
  "form.notSaved":        { hu: "Még nincs tartósan mentve", en: "Not durably saved yet" },
  "form.openDoc":         { hu: "Dokumentáció megnyitása", en: "Open documentation" },
  "form.confirm":         { hu: "Megerősítem", en: "Confirm" },
  "form.accept":          { hu: "Elfogadom", en: "Accept" },
  "form.suggestion":      { hu: "Javaslat", en: "Suggestion" },
  "form.suggestionNote": {
    hu: "Javaslat a korábbi adatból — amíg el nem fogadod, nem adat.",
    en: "Suggested from earlier data — until you accept it, it is not data.",
  },

  "finding.normal":       { hu: "Eltérés nélkül", en: "No abnormality" },
  "finding.abnormal":     { hu: "Eltérés", en: "Abnormality" },
  "finding.limited":      { hu: "Korlátozott vizsgálat", en: "Limited examination" },
  "finding.impossible":   { hu: "Nem vizsgálható", en: "Not examinable" },
  "finding.omitted":      { hu: "Kimaradt", en: "Not examined" },
  "finding.refused":      { hu: "A beteg elutasította", en: "Patient declined" },

  "calc.insufficient":    { hu: "Nem számolható", en: "Cannot be computed" },
  "calc.gated":           { hu: "Kapu mögött", en: "Behind a gate" },
  "calc.missing":         { hu: "Ehhez hiányzik", en: "Missing for this" },
  "calc.source":          { hu: "Forrás", en: "Source" },
  "calc.clinicianNote": {
    hu: "A számítás a klinikus mellé áll, nem helyette.",
    en: "The calculation stands beside the clinician, never instead.",
  },

  "out.patient":          { hu: "A betegnek", en: "For the patient" },
  "out.clinician":        { hu: "A klinikusnak", en: "For the clinician" },
  "out.why":              { hu: "Miért", en: "Why" },
  "out.trigger":          { hu: "Kiváltó mező", en: "Triggering field" },

  "queue.title":          { hu: "Munkalista", en: "Work queue" },
  "queue.outstanding":    { hu: "Kintlévő lelet", en: "Outstanding result" },
  "queue.age":            { hu: "Kora", en: "Age" },
  "queue.empty":          { hu: "Nincs elintézetlen tétel.", en: "Nothing outstanding." },

  /* ── a csontváz felületének minden LÁTHATÓ szövege ───────────────── */

  "app.subtitle":         { hu: "webes réteg", en: "web layer" },
  "app.warning": {
    hu: "Perzisztencia, jogosultság és auditnapló: ÉLES. HITELESÍTÉS: NINCS — a " +
        "cselekvőt egy kérésfejléc állítja, és azt senki nem ellenőrzi. Ezért " +
        "kizárólag szintetikus adattal futtatható.",
    en: "Persistence, authorization and the audit log are REAL. AUTHENTICATION: " +
        "NONE — the actor is set by a request header that nobody verifies. " +
        "Synthetic data only.",
  },
  "app.langHu":           { hu: "Magyar", en: "Hungarian" },
  "app.langEn":           { hu: "Angol", en: "English" },

  "form.confirmNote": {
    hu: "A beteg adta meg a felvételkor, vagy korábbi esetéből jött át. Döntés megerősítés nélkül nem épülhet rá.",
    en: "Entered by the patient at intake, or carried over from an earlier case. No decision may rest on it unconfirmed.",
  },
  "form.affectsAfterConfirm": {
    hu: "megerősítés után hat:", en: "affects once confirmed:",
  },
  "jelzes.title":         { hu: "Panasz- és datálási jelzések", en: "Complaint and dating signals" },
  "jelzes.note": {
    hu: "Ha itt nincs jelzés, az nem jelenti azt, hogy a panasz veszélytelen.",
    en: "No signal here does not mean the complaint is harmless.",
  },
  "jelzes.fennall":       { hu: "Fennáll", en: "Present" },
  "jelzes.nemEldontheto": { hu: "Nem dönthető el", en: "Undetermined" },
  "jelzes.kerdezendo":    { hu: "Kérdezze meg", en: "Ask" },
  "jelzes.alairatlan":    { hu: "Aláíratlan javaslat, szakorvosi jóváhagyásra vár",
                            en: "Unsigned proposal, awaiting specialist approval" },
  "jelzes.osszevetendo":  { hu: "összevetendő:", en: "to be checked against:" },
  "munka.title":          { hu: "Munkalista", en: "Worklist" },
  "munka.empty": {
    hu: "Nincs nyitott tétel. Csak a rögzített adatokról szól, a külső rendszerekről nem.",
    en: "No open items. This covers recorded data only, not external systems.",
  },
  "munka.nyugtazatlan":   { hu: "Nyugtára vár", en: "Awaiting acknowledgement" },
  "munka.kintlevo":       { hu: "Kintlévő eredmény", en: "Outstanding results" },
  "munka.atnezendo":      { hu: "Átnézendő adat", en: "Data to review" },
  "munka.kritikus":       { hu: "kritikus érték", en: "critical value" },
  "munka.vorosZaszlo":    { hu: "vörös zászló", en: "red flag" },
  "munka.ellentmondas":   { hu: "ellentmondó eredmény", en: "conflicting results" },
  "munka.megrendelt":     { hu: "megrendelve", en: "ordered" },
  "munka.folyamatban":    { hu: "folyamatban", en: "in progress" },
  "munka.beteg":          { hu: "a beteg adta meg", en: "reported by the patient" },
  "munka.korabbiEset":    { hu: "a beteg korábbi esetéből", en: "from the patient's earlier case" },
  "atvitel.jel":          { hu: "Korábbi esetből ({t}), megerősítésre vár.", en: "From an earlier case ({t}), awaiting confirmation." },
  "atvitel.tovabb":       { hu: "Tovább az új esethez", en: "Continue to the new case" },
  "atvitel.lelet":        { hu: "Csak új vércsoport-eredmény erősíti meg.", en: "Only a new blood group result confirms it." },
  "atvitel.kerdes":       { hu: "Korábbi esetből ({t}). Azóta változhatott: kérdezze meg újra.", en: "From an earlier case ({t}). It may have changed since: ask again." },
  "munka.import":         { hu: "dokumentumból kiolvasva", en: "extracted from a document" },
  "munka.age":            { hu: "{n} óta vár", en: "waiting for {n}" },
  "munka.ack":            { hu: "Láttam", en: "Seen" },
  "munka.ackNote": {
    hu: "A „Láttam” a nevével és az időponttal rögzül. Nem jelenti, hogy a teendő megtörtént, és senkit nem értesít.",
    en: "“Seen” is recorded with your name and the time. It does not mean the action was taken, and it notifies no one.",
  },
  "munka.acked":          { hu: "Már látták ({n})", en: "Already seen ({n})" },
  "elozmeny.title": {
    hu: "EESZT-előzmények",
    en: "National e-health history",
  },
  "elozmeny.open": {
    hu: "EESZT-előzmények",
    en: "National e-health history",
  },
  "elozmeny.close": {
    hu: "Bezárás",
    en: "Close",
  },
  "elozmeny.tag.proba": {
    hu: "próba",
    en: "trial",
  },
  "elozmeny.tag.inaktiv": {
    hu: "nem aktív",
    en: "not active",
  },
  "elozmeny.inactive": {
    hu: "Az EESZT-kapcsolat még nem él, ezért itt most nem kérdezhető le előzmény. Az ablak akkor kapcsol be, ha az alábbiak mind teljesülnek:",
    en: "The national e-health connection is not live yet, so no history can be queried here. The window becomes active once all of these are met:",
  },
  "elozmeny.trial": {
    hu: "Próba: minden itt látható előzmény kitalált. A valódi EESZT-kapcsolat még nem él.",
    en: "Trial: every record shown here is fictitious. The real e-health connection is not live yet.",
  },
  "elozmeny.conditions": {
    hu: "Mi hiányzik a valódi kapcsolathoz?",
    en: "What is missing for the real connection?",
  },
  "elozmeny.done": {
    hu: "kész",
    en: "done",
  },
  "elozmeny.notDone": {
    hu: "hiányzik",
    en: "missing",
  },
  "elozmeny.cond.elesUzem": {
    hu: "Éles üzem (a rendszer ma csak kitalált adattal futhat)",
    en: "Live operation (the system may only run on fictitious data today)",
  },
  "elozmeny.cond.kapcsolat": {
    hu: "EESZT-kapcsolat az intézmény csatlakozása után",
    en: "E-health connection, after the institution has joined",
  },
  "elozmeny.whose": {
    hu: "Kinek az előzménye?",
    en: "Whose history?",
  },
  "elozmeny.own": {
    hu: "Ez a beteg, a TAJ-száma alapján",
    en: "This patient, by insurance number",
  },
  "elozmeny.sample": {
    hu: "Mintabeteg: {n}",
    en: "Sample patient: {n}",
  },
  "elozmeny.basis": {
    hu: "Miért kérdezi le?",
    en: "Why are you querying?",
  },
  "elozmeny.basis.kezeles": {
    hu: "Kezelés: csak azt mutatja, amit a beteg nem zárolt",
    en: "Treatment: shows only what the patient has not restricted",
  },
  "elozmeny.basis.surgos": {
    hu: "Sürgősségi ellátás: a zárolt iratokat is mutatja",
    en: "Emergency care: also shows restricted records",
  },
  "elozmeny.reason": {
    hu: "Indok (naplózzuk)",
    en: "Reason (logged)",
  },
  "elozmeny.query": {
    hu: "Előzmények lekérdezése",
    en: "Query history",
  },
  "elozmeny.querying": {
    hu: "Lekérdezés folyamatban…",
    en: "Querying…",
  },
  "elozmeny.logged": {
    hu: "Minden lekérdezés bekerül a naplóba az Ön nevével. Az eredményt a rendszer nem tárolja.",
    en: "Every query is logged under your name. The result is not stored.",
  },
  "elozmeny.foreign": {
    hu: "Ez egy mintabeteg előzménye, nem a megnyitott betegé. Az esetbe csak akkor vehető át, ha a megnyitott beteg TAJ-száma {t}.",
    en: "This is a sample patient's history, not the open patient's. It can only be added to the case if the open patient's insurance number is {t}.",
  },
  "elozmeny.sum": {
    hu: "{n} irat, {i} intézmény, {a} és {b} között.",
    en: "{n} records from {i} institutions, between {a} and {b}.",
  },
  "elozmeny.sumNone": {
    hu: "Az EESZT egyetlen iratot sem adott vissza. Ez nem jelenti azt, hogy a betegnek nincs betegsége vagy allergiája.",
    en: "No records were returned. This does not mean the patient has no illness or allergy.",
  },
  "elozmeny.now": {
    hu: "Ezt azonnal tudni kell",
    en: "Know this first",
  },
  "elozmeny.diff": {
    hu: "Eltérések",
    en: "Discrepancies",
  },
  "elozmeny.diffNote": {
    hu: "A rendszer nem dönti el, melyik az igaz. Az eltérés lehet tévedés, elfelejtett adat vagy hibás irat is.",
    en: "The system does not decide which is right. A discrepancy may be a mistake, something forgotten or a wrong record.",
  },
  "elozmeny.diff.case": {
    hu: "Az esetben: {m}: {v} ({e}). Az iratokban: {c}.",
    en: "In the case: {m}: {v} ({e}). In the records: {c}.",
  },
  "elozmeny.diff.sources": {
    hu: "Az iratok ellentmondanak egymásnak: {c}.",
    en: "The records contradict each other: {c}.",
  },
  "elozmeny.by.patient": {
    hu: "a beteg mondta",
    en: "reported by the patient",
  },
  "elozmeny.by.other": {
    hu: "rögzített adat",
    en: "recorded value",
  },
  "elozmeny.emptyList": {
    hu: "nincs megadva",
    en: "none given",
  },
  "elozmeny.multi": {
    hu: "{n}: {f} különböző felíró az elmúlt {d} napban.",
    en: "{n}: {f} different prescribers in the last {d} days.",
  },
  "elozmeny.gaps": {
    hu: "Ami ebből hiányozhat",
    en: "What may be missing",
  },
  "elozmeny.gap.modul": {
    hu: "Nem válaszolt: {m}. Az ott tárolt adatok hiányoznak.",
    en: "No response from: {m}. Data held there is missing.",
  },
  "elozmeny.gap.zarolt": {
    hu: "{n} iratot a beteg zárolt. Sürgősségi ellátásban, indokkal ezek is lekérdezhetők.",
    en: "{n} records are restricted by the patient. They can be queried in emergency care with a reason.",
  },
  "elozmeny.gap.hibas": {
    hu: "{n} irat dátuma jövőbeli vagy olvashatatlan, ezért kimaradt.",
    en: "{n} records have a future or unreadable date and were left out.",
  },
  "elozmeny.gap.ures": {
    hu: "Nincs irat erről: {m}. Ettől még lehet, ezért kérdezni és vizsgálni kell.",
    en: "No record of: {m}. It may still exist, so ask and examine.",
  },
  "elozmeny.gap.always": {
    hu: "A beteg azt is letilthatja, hogy a zárolás ténye látszódjon. A papíron maradt, magánellátásban vagy külföldön keletkezett adat szintén hiányozhat.",
    en: "The patient may also hide the fact that records are restricted. Data on paper, from private care or from abroad may be missing too.",
  },
  "elozmeny.mod.eprofil": {
    hu: "eProfil",
    en: "eProfile",
  },
  "elozmeny.mod.esemeny": {
    hu: "eseménykatalógus",
    en: "event catalogue",
  },
  "elozmeny.mod.dokumentum": {
    hu: "dokumentumok",
    en: "documents",
  },
  "elozmeny.mod.recept": {
    hu: "receptek",
    en: "prescriptions",
  },
  "elozmeny.g.allergia": {
    hu: "Allergia",
    en: "Allergies",
  },
  "elozmeny.g.betegseg": {
    hu: "Betegségek",
    en: "Conditions",
  },
  "elozmeny.g.gyogyszer": {
    hu: "Gyógyszerek",
    en: "Medication",
  },
  "elozmeny.g.beavatkozas": {
    hu: "Műtétek és szülések",
    en: "Surgery and births",
  },
  "elozmeny.g.eszkoz": {
    hu: "Beültetett eszköz",
    en: "Implanted devices",
  },
  "elozmeny.g.vercsoport": {
    hu: "Vércsoport",
    en: "Blood group",
  },
  "elozmeny.g.labor": {
    hu: "Laboreredmények",
    en: "Lab results",
  },
  "elozmeny.st.gyanu": {
    hu: "gyanú",
    en: "suspected",
  },
  "elozmeny.st.cafolt": {
    hu: "kivizsgálva, nem igazolódott",
    en: "investigated, not confirmed",
  },
  "elozmeny.st.ellentmondo": {
    hu: "ellentmondó iratok",
    en: "conflicting records",
  },
  "elozmeny.bloodNote": {
    hu: "Csak tájékoztatás. Az esetbe saját vércsoport-eredmény kerüljön, vérátömlesztés erre nem alapozható.",
    en: "For information only. Enter your own blood group result in the case; do not base a transfusion on this.",
  },
  "elozmeny.rx.dispensed": {
    hu: "utoljára kiváltva: {d}",
    en: "last dispensed: {d}",
  },
  "elozmeny.rx.old": {
    hu: "régen váltotta ki",
    en: "not dispensed recently",
  },
  "elozmeny.rx.never": {
    hu: "felírták, de nem váltotta ki",
    en: "prescribed but never dispensed",
  },
  "elozmeny.rx.prescribers": {
    hu: "{n} felíró",
    en: "{n} prescribers",
  },
  "elozmeny.lab.alacsony": {
    hu: "alacsony",
    en: "low",
  },
  "elozmeny.lab.magas": {
    hu: "magas",
    en: "high",
  },
  "elozmeny.sources": {
    hu: "{n} forrás",
    en: "{n} sources",
  },
  "elozmeny.timeline": {
    hu: "Minden irat időrendben ({n})",
    en: "All records by date ({n})",
  },
  "elozmeny.take": {
    hu: "Átveszem az esetbe",
    en: "Add to case",
  },
  "elozmeny.taken": {
    hu: "Az esetben van",
    en: "In the case",
  },
  "elozmeny.listFirst": {
    hu: "Előbb erősítse meg az esetben már szereplő allergiákat, utána vehető át.",
    en: "Confirm the allergies already in the case first, then this can be added.",
  },
  "elozmeny.atLeast": {
    hu: "az iratok szerint legalább {n}",
    en: "at least {n} according to the records",
  },
  "elozmeny.unsigned": {
    hu: "Szakorvosi jóváhagyásra váró összegzési szabályok alapján. A döntéshez nézze meg a forrást.",
    en: "Based on summary rules awaiting specialist approval. Check the source before deciding.",
  },
  "beteg.title": {
    hu: "Betegek",
    en: "Patients",
  },
  "beteg.search": {
    hu: "Keresés név, születési dátum, TAJ vagy hely szerint",
    en: "Search by name, date of birth, insurance number or location",
  },
  "beteg.admit": {
    hu: "Új felvétel",
    en: "New admission",
  },
  "beteg.synthetic": {
    hu: "Csak kitalált adatot írjon be: a rendszer valódi betegadaton nem futhat.",
    en: "Enter fictitious data only: the system must not run on real patient data.",
  },
  "beteg.name": {
    hu: "Név",
    en: "Name",
  },
  "beteg.birth": {
    hu: "Születési dátum",
    en: "Date of birth",
  },
  "beteg.taj": {
    hu: "TAJ",
    en: "Insurance no.",
  },
  "beteg.place": {
    hu: "Hely",
    en: "Location",
  },
  "beteg.admitButton": {
    hu: "Felvétel",
    en: "Admit",
  },
  "beteg.cancel": {
    hu: "Mégse",
    en: "Cancel",
  },
  "beteg.patient": {
    hu: "Beteg",
    en: "Patient",
  },
  "beteg.status": {
    hu: "Állapot",
    en: "Status",
  },
  "beteg.waiting": {
    hu: "Ami vár",
    en: "Waiting",
  },
  "beteg.count": {
    hu: "{m} nyitott eset, amelyhez hozzáférése van.",
    en: "{m} open cases you have access to.",
  },
  "beteg.countFiltered": {
    hu: "{n} találat a(z) {m} nyitott esetből.",
    en: "{n} matches out of {m} open cases.",
  },
  "beteg.none": {
    hu: "Nincs olyan nyitott eset, amelyhez most hozzáférése van.",
    en: "There is no open case you currently have access to.",
  },
  "beteg.noMatch": {
    hu: "Nincs találat. A keresés csak azokra az esetekre terjed ki, amelyekhez hozzáférése van.",
    en: "No match. The search only covers cases you have access to.",
  },
  "beteg.noName": {
    hu: "Név nélkül",
    en: "No name",
  },
  "beteg.noBirth": {
    hu: "születési dátum nincs",
    en: "no date of birth",
  },
  "beteg.years": {
    hu: "{n} éves",
    en: "aged {n}",
  },
  "beteg.since": {
    hu: "felvéve: {t}",
    en: "admitted: {t}",
  },
  "beteg.nothing": {
    hu: "nincs nyitott tétel",
    en: "no open items",
  },
  "beteg.unreadable": {
    hu: "Az eset nem olvasható",
    en: "The case cannot be read",
  },
  "beteg.multiple": {
    hu: "Másik nyitott esete is van",
    en: "Has another open case",
  },
  "beteg.decide.ugyanaz": {
    hu: "Ugyanaz a beteg: új eset hozzá",
    en: "Same patient: add a new case",
  },
  "beteg.decide.masik": {
    hu: "Másik beteg: külön felvétel",
    en: "Different patient: admit separately",
  },
  "beteg.back": {
    hu: "← Betegek",
    en: "← Patients",
  },
  "beteg.move": {
    hu: "Áthelyezés, elbocsátás",
    en: "Transfer, discharge",
  },
  "beteg.orderedBy": {
    hu: "Elrendelte",
    en: "Ordered by",
  },
  "beteg.newPlace": {
    hu: "Új hely",
    en: "New location",
  },
  "beteg.transfer": {
    hu: "Áthelyezés",
    en: "Transfer",
  },
  "beteg.discharge": {
    hu: "Elbocsátás",
    en: "Discharge",
  },
  "beteg.dischargeOpen": {
    hu: "Még {n} nyitott tétel van a munkalistán.",
    en: "There are still {n} open items on the worklist.",
  },
  "beteg.dischargeNote": {
    hu: "Elbocsátás után az eset lezárul, és a hozzáférés megszűnik: a felületről nem nyitható meg újra.",
    en: "After discharge the case is closed and access ends: it cannot be reopened from this interface.",
  },
  "beteg.dischargeSure": {
    hu: "Értem, az eset lezárható",
    en: "I understand, the case can be closed",
  },
  "beteg.pickPlace": {
    hu: "Válassza ki az új helyet.",
    en: "Choose the new location.",
  },
  "beteg.pickSure": {
    hu: "Az elbocsátáshoz jelölje be, hogy az eset lezárható.",
    en: "To discharge, tick that the case can be closed.",
  },
  "munka.all": {
    hu: "Minden beteg munkalistája",
    en: "Worklist for all patients",
  },
  "munka.allNote": {
    hu: "A legrégebben váró van elöl. A „Láttam” jelzés az eset megnyitása után adható.",
    en: "Longest waiting first. “Seen” can be given after opening the case.",
  },
  "munka.unreadable": {
    hu: "{n} eset nem olvasható, a tételei hiányoznak a listáról.",
    en: "{n} cases cannot be read; their items are missing from this list.",
  },
  "idosor.title":         { hu: "Idősor", en: "Trends" },
  "idosor.note": {
    hu: "A halvány sáv a mérés idejéhez tartozó referencia. Ahol nincs sáv, az akkori tartomány nem ismert.",
    en: "The pale band is the reference for the time of measurement. Where there is no band, it is not known.",
  },
  "idosor.empty":         { hu: "Egy mérésből legalább két időpont kell a trendhez.",
                            en: "A trend needs at least two time points of a measurement." },
  "idosor.emelkedo":      { hu: "{n} egymást követő, emelkedő érték", en: "{n} consecutive rising values" },
  "idosor.csokkeno":      { hu: "{n} egymást követő, csökkenő érték", en: "{n} consecutive falling values" },
  "idosor.table":         { hu: "Értékek táblázatban", en: "Values as a table" },
  "idosor.when":          { hu: "Mérés ideje", en: "Time measured" },
  "idosor.value":         { hu: "Érték", en: "Value" },
  "idosor.band":          { hu: "Akkori sáv", en: "Band at the time" },
  "idosor.unchecked":     { hu: "a sáv nincs hitelesítve", en: "the band is not verified" },
  "idosor.reagentChange": {
    hu: "A labor a mérések között reagenst váltott: az eltérés a módszerből is adódhat.",
    en: "The laboratory changed reagent between these measurements: the difference may come from the method." },
  "idosor.patient":       { hu: "a beteg adta meg", en: "reported by the patient" },
  "idosor.skipped":       { hu: "{n} érték kimaradt: más mértékegységben áll",
                            en: "{n} values left out: recorded in another unit" },
  "idosor.add":           { hu: "Korábbi mérés rögzítése", en: "Record an earlier measurement" },
  "idosor.what":          { hu: "Mit mértek", en: "Measurement" },
  "idosor.save":          { hu: "Rögzítés", en: "Save" },
  "idosor.fixNote":       { hu: "Ugyanarra az időpontra írt új érték a régit javítja.",
                            en: "A new value at the same time corrects the old one." },
  "trend.previous":       { hu: "előző: {v} ({t})", en: "previous: {v} ({t})" },
  "gyanu.jel":            { hu: "Mérési hiba is lehet", en: "Possible measurement error" },
  "gyanu.szokatlan":      { hu: "szokatlan érték (szokásos: {a}–{f})", en: "unusual value (usual: {a}–{f})" },
  "gyanu.ugras":          { hu: "hirtelen változás ({v}, aláíratlan határ)",
                            en: "sudden change ({v}, unsigned limit)" },
  "gyanu.azonosIdo":      { hu: "ugyanerre az időpontra {v} is érkezett", en: "{v} was also received for the same time" },
  "gyanu.teendo":         { hu: "Ismételje meg a mérést. Addig ez az érték az érvényes.",
                            en: "Repeat the measurement. Until then this value stands." },
  "delta.kivul":          { hu: "Hirtelen változás", en: "Sudden change" },
  "delta.detail":         { hu: "{v} {i} alatt (javasolt határ: {a} és {f} között)",
                            en: "{v} in {i} (proposed limits: {a} to {f})" },
  "delta.detailStep":     { hu: "{v} {i} alatt (javasolt határ: legalább {f} változás)",
                            en: "{v} in {i} (proposed limit: a change of at least {f})" },
  "delta.unit.percent":   { hu: "{v} %", en: "{v}%" },
  "delta.unit.Cel":       { hu: "{v} °C", en: "{v} °C" },
  "delta.unit.%":         { hu: "{v} százalékpont", en: "{v} percentage points" },
  "delta.action": {
    hu: "Lehet valódi romlás és hibás vagy elcserélt minta is. Előbb a beteget nézze meg, azután ellenőrizze a mintát.",
    en: "It may be real deterioration or a faulty or swapped sample. Check the patient first, then the sample.",
  },
  "delta.actionVital": {
    hu: "Lehet valódi változás és mérési hiba is. Előbb a beteget nézze meg, azután ismételje meg a mérést.",
    en: "It may be a real change or a measurement error. Check the patient first, then repeat the measurement.",
  },
  "delta.birth":          { hu: "A két mérés között szülés volt, ez önmagában is okozhat változást.",
                            en: "A birth took place between the two, which can itself cause a change." },
  "delta.old":            { hu: "Delta-check nem készült: a két mérés között több mint {n} nap telt el.",
                            en: "No delta check: more than {n} days between the two measurements." },
  "delta.day":            { hu: "{n} nap", en: "{n} days" },
  "delta.hour":           { hu: "{n} óra", en: "{n} hours" },
  "delta.minute":         { hu: "{n} perc", en: "{n} minutes" },
  "delta.conflict":       { hu: "Ellentmondó eredmény", en: "Conflicting results" },
  "delta.conflictNote": {
    hu: "Ez egy embernél nem változik. Vegyenek új mintát, és tisztázásig egyik eredményre se építsenek.",
    en: "This does not change in one person. Take a new sample and rely on neither result until it is clarified.",
  },
  "multi.add":            { hu: "Tétel keresése…", en: "Search for an item…" },
  "multi.remove":         { hu: "Eltávolítás:", en: "Remove:" },
  "multi.noMatch":        { hu: "Nincs találat", en: "No match" },
  "scoped.empty":         { hu: "Előbb a névsort kell kitölteni:", en: "Fill in the list first:" },
  "form.suggestionSource": { hu: "forrás:", en: "source:" },
  "form.rejected":        { hu: "A rendszer elutasította", en: "Rejected by the system" },

  "tag.phi":              { hu: "phi — exportból kimarad", en: "phi — excluded from exports" },
  "tag.finding":          { hu: "alapból csukva — csak kórosnál nyílik",
                            en: "collapsed by default — opens only when abnormal" },
  "tag.patientEntry":     { hu: "a beteg tölti ki", en: "filled in by the patient" },
  "tag.derived":          { hu: "levezetett", en: "derived" },
  "tag.prefillable":      { hu: "előtölthető", en: "can be pre-filled" },

  /**
   * EGY MONDAT, HELYŐRZŐKKEL — nem három darab összefűzve. A magyar és az
   * angol szórend nem azonos („összesen 834” vs „834 in total”), és a
   * darabokból ragasztott mondat pont ezen bukik el.
   */
  "effort.summary": {
    hu: "{touched} megérintett mező · {hidden} rejtve, mert a lelet normális · összesen {total}",
    en: "{touched} fields touched · {hidden} hidden because the finding is normal · {total} in total",
  },

  "out.patientTitle":     { hu: "A betegnek szóló tájékoztató",
                            en: "The patient-facing summary" },
  "out.patientNote":      { hu: "Generált szöveg — a normális leletről is.",
                            en: "Generated text — including for a normal finding." },
  "out.triggeredBy":      { hu: "kiváltotta:", en: "triggered by:" },

  "calc.title":           { hu: "Kalkulátorok", en: "Calculators" },
  "calc.note": {
    hu: "Hiányzó bemenetnél nem nullát mutat, hanem megmondja, mi hiányzik.",
    en: "On a missing input it shows no zero — it names what is missing.",
  },
  "calc.waitingFor":      { hu: "vár:", en: "waiting for:" },
  "calc.missingPrefix":   { hu: "hiányzik:", en: "missing:" },

  "doc.title":            { hu: "Meződokumentáció", en: "Field documentation" },

  "cov.source":           { hu: "Forrásnyelv.", en: "Source language." },
  "cov.ok": {
    hu: "{percent}% lefordítva ({done}/{total}).",
    en: "{percent}% translated ({done}/{total}).",
  },
  /**
   * EZ A MONDAT MAGA IS FORDÍTANDÓ — és pont ezen a képernyőn a
   * legfontosabb. Egy magyarul kiírt „csak 4% van lefordítva” figyelmeztetés
   * az angol felületen bizonyítja is, amit állít, csak épp az olvasónak nem
   * mondja meg. A figyelmeztetés akkor ér valamit, ha ÉRTHETŐ.
   */
  "cov.unusable": {
    hu: "CSAK {percent}% VAN LEFORDÍTVA ({done}/{total}). Ez nem „részben " +
        "{lang}” felület, hanem forrásnyelvi felület {lang} gombokkal — és a " +
        "felhasználó ezt csak akkor tudja, ha megmondjuk. A nyelv " +
        "felkínálható, de minden le nem fordított szöveg MEGJELÖLVE jelenik meg.",
    en: "ONLY {percent}% IS TRANSLATED ({done}/{total}). This is not a " +
        "“partly {lang}” interface — it is a source-language interface with " +
        "{lang} buttons, and the user only knows that if we say so. The " +
        "language may be offered, but every untranslated string appears MARKED.",
  },

  "err.missingNotNo": {
    hu: "A hiányzó adat nem „nem”.",
    en: "A missing value is never a “no”.",
  },
};

export interface UiMissing { key: string; lang: Lang }

/** Mely felületi kulcs hiányzik mely nyelven. Ez HIBA, nem hiányosság. */
export function missingUiStrings(): UiMissing[] {
  const out: UiMissing[] = [];
  for (const [key, v] of Object.entries(UI)) {
    for (const lang of LANGS) if (!v[lang]) out.push({ key, lang });
  }
  return out;
}

/**
 * Felületi szöveg. Ismeretlen kulcsnál a KULCS jelenik meg — nem üres string.
 *
 * A `vars` a `{név}` helyőrzőket tölti ki. Helyőrzőt HASZNÁLUNK a
 * szövegdarabok összefűzése helyett: a magyar és az angol mondat szórendje
 * nem azonos, és a „darabokból ragasztott” mondat pont ezen bukik el.
 */
export function t(key: string, lang: Lang = SOURCE_LANG,
                  vars?: Record<string, string | number>): string {
  const v = UI[key];
  if (!v) return `⟨${key}⟩`;     // láthatóan hiányzik, nem némán eltűnik
  const text = v[lang] ?? v[SOURCE_LANG] ?? `⟨${key}⟩`;
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (m, k) =>
    k in vars ? String(vars[k]) : m);   // ismeretlen helyőrző MARAD, nem tűnik el
}

/* ── LEFEDETTSÉG ────────────────────────────────────────────────────── */

export interface Coverage {
  lang: Lang;
  total: number;
  translated: number;
  percent: number;
  /** Használható-e ez a nyelv klinikai üzemben. */
  usable: boolean;
  /** A magyarázat A KÉRT NYELVEN — nem forrásnyelvi mondat. */
  why: string;
}

/**
 * MENNYIRE VAN KÉSZ EGY NYELV.
 *
 * A százalék nem díszítés: egy 4%-osan lefordított felület nem „részben
 * angol", hanem **forrásnyelvi felület angol gombokkal** — és a felhasználó
 * ezt csak akkor tudja, ha megmondjuk neki.
 *
 * A magyarázat A KÉRT NYELVEN készül. Egy magyarul kiírt figyelmeztetés az
 * angol felületen igazolja is, amit állít — csak épp az olvasó nem érti meg.
 */
export function coverage(items: Array<I18n | undefined>, lang: Lang, minPercent = 90): Coverage {
  const total = items.filter((x) => x && Object.keys(x).length).length;
  const translated = items.filter((x) => x?.[lang]).length;
  const percent = total ? Math.round((translated / total) * 100) : 0;
  const usable = lang === SOURCE_LANG || percent >= minPercent;
  const vars = { percent, done: translated, total, lang };
  return {
    lang, total, translated, percent, usable,
    why: lang === SOURCE_LANG
      ? t("cov.source", lang)
      : t(usable ? "cov.ok" : "cov.unusable", lang, vars),
  };
}
