/**
 * A webes kiszolgáló — Node beépített `http`-vel, FÜGGŐSÉG NÉLKÜL.
 *
 *   OGDOC_SYNTHETIC=1 npm run web   →  http://localhost:3000
 *
 * MI VÁLTOZOTT
 *
 * A csontváz eddig EGY esetet tartott a memóriában, jogosultság és napló
 * nélkül. Mostantól a `core/store/` alatt fut:
 *
 *   · PERZISZTENCIA — az eset titkosítva, fájlban, és túléli az újraindítást;
 *   · JOGOSULTSÁG — szerepkör → ellátási kapcsolat → időablak, minden
 *     olvasásnál és írásnál;
 *   · AUDITNAPLÓ — a napló ELŐBB íródik, mint ahogy az adat kimegy;
 *   · ESETENKÉNTI ELKÜLÖNÍTÉS — külön lánc, külön kulcs, külön archívum.
 *
 * A HITELESÍTÉS MEGVAN — ÉS EBBŐL NEM KÖVETKEZIK, HOGY A KAPU FELESLEGES.
 *
 * A cselekvőt már nem egy ellenőrizetlen kérésfejléc állítja: jelszavas
 * belépés, munkamenet-süti, és a jogosultság minden kérésnél a MEGBÍZÁSOKBÓL
 * számolódik újra (`core/auth/`). Ez megszünteti azt, hogy bárki bárkinek
 * kiadhassa magát.
 *
 * De a részleges megoldást teljesnek mondani ugyanaz a hiba, ami ellen az
 * egész rendszer épül. A kapu ezért FELTÉTELLISTA lett (`core/auth/kapu.ts`):
 * hitelesítés, alapértelmezett jelszó, TLS, második tényező, kulcstár. A
 * kiszolgáló akkor indul éles módban, ha MIND teljesül — addig szintetikus
 * módban fut, és induláskor kiírja, pontosan hol tart, és melyik hiány NEM
 * fejlesztői feladat.
 *
 * A KULCSOK egy fájlban állnak a titkosított adat mellett (`web/kulcsok.ts`).
 * Éles rendszerben ez HSM vagy KMS; a csere egyetlen `KeyStore` implementáció.
 */
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadRegistry } from "../core/load.ts";
import { SecureCaseStore } from "../core/store/biztonsagos.ts";
import { FileArchive } from "../core/store/fajl.ts";
import { FileHorgonyTar } from "../core/pilot/horgony.ts";
import { canReadAudit } from "../core/store/hozzaferes.ts";
import type { CareRelation } from "../core/store/hozzaferes.ts";
import { beosztasbolKapcsolat } from "../core/auth/csoport.ts";
import { loadDocuments } from "../core/docs/registry.ts";
import { coverage, LANGS, SOURCE_LANG, UI } from "../core/i18n.ts";
import type { Lang } from "../core/types.ts";
import { docFor, formSpec } from "./api.ts";
import { loadComplaints } from "../core/complaints/registry.ts";
import { loadPanaszSzabalyok } from "../core/complaints/jelzesek.ts";
import { loadDatalasSzabalyok } from "../core/datalas/kerdesek.ts";
import { loadAtvitel } from "../core/nyilvantartas/atvitel.ts";
import { loadDeltaKeszlet } from "../core/idosor/delta.ts";
import { loadModulcimek } from "../core/ui/modulcimek.ts";
import { loadFunkciok } from "../core/ui/funkciok.ts";
import { alapProfil, feladatNezet, loadFeladatok } from "../core/ui/feladat.ts";
import { loadCsoportok } from "../core/auth/csoport.ts";
import {
  archiveHealth, torlesElonezet, torlesVegrehajtas,
  visszavonasElonezet, nyugtaz,
} from "./tarolo-api.ts";
import {
  betegTorles, EgeszFajl, esetBejegyzesek, esetIr, esetKeszlet, esetLista, esetOlvas, esetVisszavon, FajlNyilvantartas,
  felvetel, helyLista, mozgat,
  type EsetKornyezet,
} from "./esetek-api.ts";
import {
  elozmenyAllapot, elozmenyAtvetel, elozmenyLekerdezes, type ElozmenyKornyezet,
} from "./elozmeny-api.ts";
import { csatlakozhato, kapuAllas, loadCsatlakozas } from "../core/eeszt/csatlakozas.ts";
import { loadElozmenySzabalyok, loadMintak, MintaForras } from "../core/eeszt/elozmeny.ts";
import { rendszerAllapot } from "../core/ett/allapot.ts";
import { bizonyitekok } from "../core/ett/dosszie.ts";
import { Nyilvantartas } from "../core/nyilvantartas/nyilvantartas.ts";
import {
  adminAttekintes, azonosit, belepes, betolt, en as enVegpont, felhasznaloAllapot,
  jelszocsere, jelszoVisszaallitas, kapuAllapot, kilepes, megbizasAd,
  megbizasVisszavon, sutibol, sutitKuld, ujFelhasznalo,
} from "./auth-api.ts";
import {
  tartomanyJovahagy, tartomanyLista, tartomanyUj, tartomanyVisszavon, type TartomanyKornyezet,
} from "./tartomany-api.ts";
import type { Tartomany } from "../core/lab/korhazi.ts";
import { kapu, indulhat } from "../core/auth/kapu.ts";
import { loadSzolgaltatok } from "../core/auth/szolgaltato.ts";
import { loadTar } from "../core/auth/felhasznalo.ts";
import { fileSink, FileKeyStore, readAudit } from "./kulcsok.ts";

const HERE = fileURLToPath(new URL(".", import.meta.url));
const ROOT = join(HERE, "..");
const PORT = Number(process.env.PORT ?? 3000);
const DATA = process.env.OGDOC_DATA ?? join(ROOT, ".adat");

/* ── A KAPU ─────────────────────────────────────────────────────────── */

const KAPU = kapu({
  env: process.env,
  szolgaltatok: loadSzolgaltatok(join(ROOT, "registry/auth/szolgaltatok.json")),
  tar: loadTar(join(DATA, "felhasznalok.json")),
});
const blokk = indulhat(KAPU);
if (blokk) {
  console.error(blokk);
  process.exit(2);
}
const TLS = process.env.OGDOC_TLS === "1";

const reg = loadRegistry(join(ROOT, "registry", "variables"));
const issues = reg.validate().filter((i) => i.severity === "error");
if (issues.length) {
  console.error("A regiszter hibás, a kiszolgáló nem indul:");
  for (const i of issues) console.error(`  ${i.id}: ${i.message}`);
  process.exit(1);
}

/** Az első indításkor létrejövő bemutató eset. Csak akkor, ha még nincs nyilvántartás. */
const DEMO_ESET = process.env.OGDOC_CASE ?? "eset-demo";

/** A panaszszótár és az (aláíratlan) jelzési szabályok — l. core/complaints/jelzesek.ts. */
const PANASZ = {
  dict: loadComplaints(join(ROOT, "registry", "complaints")),
  szabalyok: loadPanaszSzabalyok(join(ROOT, "registry", "panaszjelzes", "szabalyok.json")),
  delta: loadDeltaKeszlet(join(ROOT, "registry", "labor", "delta-check.json")),
  datalas: loadDatalasSzabalyok(join(ROOT, "registry", "datalas", "szabalyok.json")),
};

const docs = loadDocuments(join(ROOT, "registry", "documents", "core.json"));
// A MODULCÍMEK ADATBÓL JÖNNEK. A felület eddig a nyers kulcsot írta ki.
const modulcimek = loadModulcimek(join(ROOT, "registry", "felulet", "modulcimek.json"));
// A FUNKCIÓ ADAT: egy modul kezdőlapjának fő funkciói, és a virtuális szakaszok.
const funkciok = loadFunkciok(join(ROOT, "registry", "felulet", "funkciok.json"));
// A FELADATPROFIL ADAT: mely modulok nyílnak egy feladathoz. Nem jogosultság.
const feladatok = loadFeladatok(join(ROOT, "registry", "felulet", "feladatprofilok.json"));
const csoportKeszlet = loadCsoportok(join(ROOT, "registry", "auth", "csoportok.json"));

/* ── HITELESÍTÉS ────────────────────────────────────────────────────── */

const MOST = () => new Date().toISOString();
const AUTH = betolt(DATA, join(ROOT, "registry"), MOST());

/**
 * A HITELESÍTÉSI RÉTEG ELUTASÍTÁSAI IS AZ AUDITNAPLÓBA MENNEK.
 *
 * Amíg a jogosultság a tárolóban dőlt el, minden elutasítást a tároló naplózott.
 * A hitelesítési réteg viszont a tároló ELŐTT utasít el — lejárt megbízás,
 * ismeretlen munkamenet, zárolt fiók —, és ha ez a réteg nem naplózna, ezek az
 * események NYOMTALANUL eltűnnének. Pedig épp ezeket kell egy auditornak
 * látnia: valaki olyan próbált hozzáférni, akinek a joga megszűnt.
 */
AUTH.naplo = (e) => {
  sink.audit({
    kind: "audit", at: MOST(), actor: e.actor, action: "denied",
    caseId: e.caseId ?? "(nincs)",
    basis: "hitelesítési réteg — a kérés a tárolóig el sem jutott",
    denyReason: e.why,
  });
};

/**
 * AZ ELLÁTÁSI KAPCSOLATOK MINDEN KÉRÉSNÉL ÚJRASZÁMOLÓDNAK.
 *
 * Nem induláskor befagyasztott tömb: a beosztásból származó kapcsolat a
 * műszakkal együtt jár le. Ha itt fix lista állna, a délelőttös ápoló
 * kapcsolata este is élne — és senkinek nem tűnne fel.
 */
function kapcsolatok(): CareRelation[] {
  const ki: CareRelation[] = [];
  const fekvesek = AUTH.fekvesek();
  for (const f of AUTH.tar.felhasznalok) {
    ki.push(...beosztasbolKapcsolat(
      AUTH.helyek, AUTH.csoportok, AUTH.megbizasok, fekvesek, f.nev, f.id));
  }
  return ki;
}
const kulcsok = new FileKeyStore(join(DATA, "kulcsok", "dev-keys.json"));
const sink = fileSink(join(DATA, "naplo"));

/* ── NYILVÁNTARTÁS ──────────────────────────────────────────────────── */

const nyil = new Nyilvantartas(
  new FajlNyilvantartas(join(DATA, "nyilvantartas.json")), AUTH.helyek, kulcsok.dek("nyilvantartas").dek!);
if (!nyil.esetek().length) {
  nyil.rogzit({ tipus: "A01", eset: DEMO_ESET, beteg: "beteg-demo", hova: "hely.agy.szsz1",
    mikor: "2026-09-01T00:00:00.000Z", elrendelte: "a rendszer első indítása", rogzitette: "a rendszer első indítása" });
}
AUTH.fekvesek = () => nyil.fekvesek();
const store = new SecureCaseStore({
  archive: new FileArchive(join(DATA, "esetek")),
  keys: kulcsok,
  sink,
  relations: kapcsolatok,
  // A HORGONY KÜLÖN KÖNYVTÁRBAN, nem az esetek mellett: ami a naplófájlt
  // elviszi (törölt kötet, félbeszakadt másolás), azt vinné a bizonyítékot is.
  // Éles telepítésnél ez KÜLÖN KÖTET, jobb esetben külön gép.
  horgony: new FileHorgonyTar(join(DATA, "horgony")),
});

/* ── KÓRHÁZI LABORTARTOMÁNYOK ───────────────────────────────────────── */

const TARTOMANY: TartomanyKornyezet = {
  reg, helyek: AUTH.helyek, delta: PANASZ.delta,
  tar: new EgeszFajl<Tartomany[]>(join(DATA, "labor-tartomanyok.json")),
};

const KORNYEZET: EsetKornyezet = { reg, store, nyil, auth: AUTH, sink, panasz: PANASZ, kapcsolatok,
  tartomanyok: () => TARTOMANY.tar.load() ?? [],
  atvitel: loadAtvitel(join(ROOT, "registry", "nyilvantartas", "atvitel.json")) };

/* ── EESZT-ELŐZMÉNYEK ───────────────────────────────────────────────── */

// A KAPUK ÉLŐ BIZONYÍTÉKBÓL jönnek, ugyanabból, mint az `npm run eeszt`. A
// valódi kapcsolat az `eles` helyére kerül; addig az ablak próbamódban él.
const eesztKapuk = kapuAllas(loadCsatlakozas(join(ROOT, "registry/eeszt/csatlakozas.json")),
  bizonyitekok(rendszerAllapot(ROOT)));
const SZINTETIKUS = !KAPU.elesRe;
const ELOZMENY: ElozmenyKornyezet = {
  szabalyok: loadElozmenySzabalyok(join(ROOT, "registry/eeszt/elozmeny-szabalyok.json")),
  kapuk: eesztKapuk, csatlakozhato: csatlakozhato(eesztKapuk), szintetikusUzem: SZINTETIKUS,
  minta: SZINTETIKUS ? new MintaForras(loadMintak(join(ROOT, "registry/eeszt/elozmeny-mintak.json"))) : null,
  eles: null,
};

/** A KÉRÉS hibája: a hívónak szól, nem a kiszolgáló meghibásodása. */
class KeresHiba extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

/** Minden válaszon: idegen forrásból nem töltődik semmi, és a lap nem keretezhető. */
const BIZTONSAGI_FEJLEC = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "content-security-policy":
    "default-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
};

/**
 * MILYEN EREDETTEL írhat a felület. A bejelentkezett ellátó a saját nevében
 * rögzít, vagy a rendszer javaslatát fogadja el; a beteg, a készülék és az
 * import nevében nem írhat, mert a feloldás az eredetre épít.
 */
const FELULETI_EREDET = ["clinician", "prefilled"];

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
};

function json(
  res: import("node:http").ServerResponse, status: number, body: unknown,
): void {
  const s = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(s),
    ...BIZTONSAGI_FEJLEC,
    // A felület ebből tudja, hogy figyelmeztető sávot kell mutatnia.
    "x-ogdoc-synthetic": "1",
  });
  res.end(s);
}

async function body(req: import("node:http").IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > 64 * 1024) throw new KeresHiba(413, "Túl nagy kérés: legfeljebb 64 kB küldhető.");
    chunks.push(c as Buffer);
  }
  if (!chunks.length) return {};
  let b: unknown;
  try { b = JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { throw new KeresHiba(400, "A kérés törzse nem érvényes JSON."); }
  if (b === null || typeof b !== "object" || Array.isArray(b)) {
    throw new KeresHiba(400, "A kérés törzse JSON-objektum kell legyen.");
  }
  return b as Record<string, unknown>;
}

function cim(nyers: string): URL {
  // Az URL-értelmező kivételt dob a hibás útvonalra (pl. „//”).
  try { return new URL(nyers, `http://localhost:${PORT}`); }
  catch { throw new KeresHiba(400, "Érvénytelen útvonal."); }
}

function dekodol(s: string): string {
  try { return decodeURIComponent(s); }
  catch { throw new KeresHiba(400, "Érvénytelen útvonal."); }
}

function szoveg(b: Record<string, unknown>, kulcs: string): string {
  const v = b[kulcs] ?? "";
  if (typeof v !== "string") throw new KeresHiba(400, `A(z) „${kulcs}” mező szöveg kell legyen.`);
  return v;
}

/**
 * A KÉRT NYELV — `?lang=`, majd `Accept-Language`, majd a forrásnyelv.
 *
 * Ismeretlen nyelvnél NEM találgatunk: a forrásnyelv jön vissza. Egy „de”
 * kérésre kiszolgált angol felület rosszabb, mint a magyar, mert azt hinné a
 * felhasználó, hogy a rendszer tudja a nyelvét.
 */
function wantedLang(url: URL, header?: string): Lang {
  const q = url.searchParams.get("lang");
  if (q && (LANGS as string[]).includes(q)) return q as Lang;
  for (const part of (header ?? "").split(",")) {
    const code = part.split(";")[0].trim().slice(0, 2).toLowerCase();
    if ((LANGS as string[]).includes(code)) return code as Lang;
  }
  return SOURCE_LANG;
}

const server = createServer(async (req, res) => {
  const traceId = randomUUID();

  try {
    const url = cim(req.url ?? "/");
    const path = url.pathname;
    const lang = wantedLang(url, req.headers["accept-language"]);

    /* ── Cselekvő nélkül is kiszolgálható: a séma, nem az adat ──────── */

    if (path === "/api/formspec") return json(res, 200, formSpec(reg, lang, modulcimek, funkciok));

    /**
     * A KAPU ÁLLAPOTA — hitelesítés nélkül is olvasható.
     *
     * Ez üzemeltetői információ, nem betegadat: aki a rendszert telepíti,
     * tudnia kell, mi hiányzik az éles üzemhez, MIELŐTT belép.
     */
    if (path === "/api/kapu") {
      const v = kapuAllapot(AUTH, process.env);
      return json(res, v.status, v.body);
    }

    /* ── HITELESÍTÉS ────────────────────────────────────────────────── */

    if (path === "/api/auth/belepes" && req.method === "POST") {
      const b = await body(req);
      const v = belepes(AUTH, szoveg(b, "felhasznalonev"), szoveg(b, "jelszo"), MOST());
      if (v.sutiToken !== undefined) sutitKuld(res, v.sutiToken, TLS);
      return json(res, v.status, v.body);
    }

    if (path === "/api/auth/kilepes" && req.method === "POST") {
      const v = kilepes(AUTH, sutibol(req));
      sutitKuld(res, null, TLS);
      return json(res, v.status, v.body);
    }

    if (path === "/api/auth/jelszo" && req.method === "POST") {
      const b = await body(req);
      const v = jelszocsere(AUTH, req, szoveg(b, "regi"), szoveg(b, "uj"), MOST());
      if (v.sutiToken !== undefined) sutitKuld(res, v.sutiToken, TLS);
      return json(res, v.status, v.body);
    }

    if (path === "/api/auth/en") {
      const v = enVegpont(AUTH, req, MOST());
      return json(res, v.status, v.body);
    }

    if (path.startsWith("/api/doc/")) {
      const id = dekodol(path.slice("/api/doc/".length));
      if (!reg.get(id)) return json(res, 404, { error: `ismeretlen változó: ${id}` });
      return json(res, 200, docFor(reg, id, lang));
    }

    if (path === "/api/i18n") {
      const strings: Record<string, string> = {};
      for (const [k, v] of Object.entries(UI)) strings[k] = v[lang] ?? v[SOURCE_LANG] ?? k;
      const cimkek = reg.all().map((d) => d.label);
      return json(res, 200, {
        lang, langs: LANGS, sourceLang: SOURCE_LANG, strings,
        coverage: coverage(cimkek, lang),
        // MINDEN NYELV LEFEDETTSÉGE — a nyelvválasztó ezt írja az opcióra.
        // Egy 3%-os nyelvet „English”-nek hívni a listában azt sugallja, hogy
        // létezik; „English · 3% — csak a felület” azt mondja, ami igaz.
        coverages: LANGS.map((l) => coverage(cimkek, l)),
      });
    }

    /** A feladatprofilok — nem betegadat, munkamenet nélkül is kérhető. */
    if (path === "/api/feladatprofilok") {
      const alap: Record<string, string> = {};
      for (const c of csoportKeszlet.csoportok) {
        const pr = alapProfil(feladatok, c.id);
        if (pr) alap[c.id] = pr.id;
      }
      return json(res, 200, { profilok: feladatNezet(feladatok, lang), alap });
    }

    /**
     * AZ ARCHÍVUM ÉPSÉGE — olvasási jog NÉLKÜL.
     *
     * Az üzemeltetőnek nincs joga a lelethez, de kell tudnia, hogy a mentés
     * ép. Ez a végpont ezért nem kér cselekvőt, és nem ad vissza tartalmat.
     */
    if (path === "/api/archive") {
      return json(res, 200, await archiveHealth(store,
        [...new Set(nyil.esetek().flatMap((e) => [e.id, e.beteg]))]));
    }

    if (path === "/favicon.ico") {
      res.writeHead(204, { "cache-control": "public, max-age=86400" });
      return res.end();
    }

    /* ── Innentől CSELEKVŐ KELL ─────────────────────────────────────── */

    const z = azonosit(AUTH, req, MOST());
    const s = z.ok
      ? { ok: true as const, actor: { nev: z.felhasznalo.nev, roles: z.szerepek },
          who: { actor: z.felhasznalo.nev, roles: z.szerepek, traceId } }
      : { ok: false as const, status: z.status, error: z.error };

    /* ── ADMIN ──────────────────────────────────────────────────────── */

    if (path.startsWith("/api/admin/")) {
      if (!z.ok) return json(res, z.status, { ok: false, error: z.error });
      // Az állapotot változtató kérés csak JSON törzzsel fogadható el: egy
      // idegen oldalról elküldött HTML-űrlap nem tud ilyen fejlécet küldeni
      // előellenőrzés nélkül, az előellenőrzést pedig nincs CORS-szabály,
      // ami átengedné. Ez a SameSite=Strict melletti második CSRF-védelem.
      if (req.method === "POST"
        && !String(req.headers["content-type"] ?? "").includes("application/json")) {
        return json(res, 415, { ok: false, error:
          "Az állapotot változtató kéréshez `application/json` törzs kell. Ez " +
          "nem formaság: ez akadályozza meg, hogy egy idegen oldalról elküldött " +
          "űrlap a te nevedben módosítson." });
      }
      const b = req.method === "POST" ? await body(req) as Record<string, unknown> : {};
      const v =
        path === "/api/admin/attekintes" ? adminAttekintes(AUTH, z, MOST())
        : path === "/api/admin/tartomanyok" ? tartomanyLista(TARTOMANY, z, lang, MOST())
        : path === "/api/admin/tartomany" ? tartomanyUj(TARTOMANY, z, b, MOST())
        : path === "/api/admin/tartomany/jovahagyas" ? tartomanyJovahagy(TARTOMANY, z, b, MOST())
        : path === "/api/admin/tartomany/visszavonas" ? tartomanyVisszavon(TARTOMANY, z, b, MOST())
        : path === "/api/admin/felhasznalo" ? ujFelhasznalo(AUTH, z, b, MOST())
        : path === "/api/admin/felhasznalo/allapot" ? felhasznaloAllapot(AUTH, z, b, MOST())
        : path === "/api/admin/felhasznalo/jelszo" ? jelszoVisszaallitas(AUTH, z, b, MOST())
        : path === "/api/admin/megbizas" ? megbizasAd(AUTH, z, b, MOST())
        : path === "/api/admin/megbizas/visszavon" ? megbizasVisszavon(AUTH, z, b, MOST())
        : null;
      if (!v) return json(res, 404, { ok: false, error: "nincs ilyen admin végpont" });
      return json(res, v.status, v.body);
    }

    /* ── BETEGEK ÉS ESETEK ──────────────────────────────────────────── */

    if (path === "/api/esetek" || path === "/api/helyek") {
      if (!z.ok || !s.ok) return json(res, s.ok ? 401 : s.status, { error: s.ok ? "" : s.error });
      const v = path === "/api/helyek" ? helyLista(KORNYEZET, z, MOST())
        : await esetLista(KORNYEZET, z, s.who, lang, MOST());
      return json(res, v.status, v.body);
    }

    if (["/api/felvetel", "/api/athelyezes", "/api/elbocsatas"].includes(path) && req.method === "POST") {
      if (!z.ok || !s.ok) return json(res, s.ok ? 401 : s.status, { error: s.ok ? "" : s.error });
      if (!String(req.headers["content-type"] ?? "").includes("application/json")) {
        return json(res, 415, { ok: false, error: "Az állapotot változtató kéréshez `application/json` törzs kell." });
      }
      const b = await body(req) as Record<string, unknown>;
      const v = path === "/api/felvetel" ? await felvetel(KORNYEZET, z, s.who, b, MOST())
        : mozgat(KORNYEZET, s.who, path === "/api/athelyezes" ? "A02" : "A03", b, MOST());
      return json(res, v.status, v.body);
    }

    if (path === "/api/eeszt/allapot") {
      if (!s.ok) return json(res, s.status, { error: s.error });
      const v = elozmenyAllapot(ELOZMENY, lang);
      return json(res, v.status, v.body);
    }

    if (["/api/eeszt/elozmeny", "/api/eeszt/atvetel"].includes(path) && req.method === "POST") {
      if (!s.ok) return json(res, s.status, { error: s.error });
      if (!String(req.headers["content-type"] ?? "").includes("application/json")) {
        return json(res, 415, { ok: false, error: "A lekérdezéshez `application/json` törzs kell." });
      }
      const b = await body(req) as Record<string, unknown>;
      const v = await (path === "/api/eeszt/elozmeny" ? elozmenyLekerdezes : elozmenyAtvetel)(
        KORNYEZET, ELOZMENY, s.who, b, lang, MOST());
      res.setHeader("cache-control", "no-store");
      return json(res, v.status, v.body);
    }

    // MELYIK ESET: mindig a kérés mondja meg. Alapértelmezés nincs, mert egy
    // elhagyott azonosítóval az adat némán más beteghez kerülne.
    const NINCS_ESET = { ok: false, error: "Hiányzik, melyik esetről van szó (`eset`)." };

    if (path === "/api/case") {
      if (!s.ok) return json(res, s.status, { error: s.error });
      const eset = url.searchParams.get("eset");
      if (!eset) return json(res, 400, NINCS_ESET);
      const r = await esetOlvas(KORNYEZET, eset, s.who, lang, MOST());
      return r.ok
        ? json(res, 200, { ...r.body, actor: s.actor.nev, roles: s.actor.roles })
        : json(res, r.status, { error: r.error, kind: r.kind });
    }

    if (path === "/api/value" && req.method === "POST") {
      if (!s.ok) return json(res, s.status, { error: s.error });
      const b = await body(req) as
        { eset?: unknown; id?: unknown; value?: unknown; provenance?: unknown; scope?: unknown; t?: unknown };
      if (typeof b.eset !== "string" || !b.eset) return json(res, 400, NINCS_ESET);
      if (typeof b.id !== "string") return json(res, 400, { error: "hiányzó id" });
      if (b.scope != null && typeof b.scope !== "string") return json(res, 400, { error: "hibás scope" });
      if (b.t != null && typeof b.t !== "string") return json(res, 400, { error: "hibás időpont" });
      const provenance = b.provenance ?? "clinician";
      if (typeof provenance !== "string" || !FELULETI_EREDET.includes(provenance)) {
        return json(res, 400, { ok: false, error: `Ezzel az eredettel innen nem rögzíthető adat: ${String(provenance)}.` });
      }
      const r = await esetIr(KORNYEZET, b.eset, s.who,
        { id: b.id, value: b.value, provenance, scope: b.scope, t: b.t },
        lang, MOST());
      if (r.ok) return json(res, 200, { ok: true, ...r.body });
      // Az ÉRVÉNYESSÉGI elutasítás 200-as: a felületnek üzenetet kell mutatnia,
      // nem hibaoldalt. A JOGOSULTSÁGI elutasítás 403 — az más ügy.
      return json(res, r.status, { ok: false, error: r.error, ...("kind" in r ? { kind: r.kind } : {}) });
    }

    /* ── EGY MEZŐ BEJEGYZÉSEI, ÉS A TÉVES VISSZAVONÁSA ──────────────── */

    if (path === "/api/bejegyzesek") {
      if (!s.ok) return json(res, s.status, { error: s.error });
      const eset = url.searchParams.get("eset"), id = url.searchParams.get("id");
      if (!eset) return json(res, 400, NINCS_ESET);
      if (!id) return json(res, 400, { error: "hiányzó id" });
      const r = await esetBejegyzesek(KORNYEZET, eset, s.who, id);
      if (r.ok) return json(res, 200, { ok: true, ...r.body });
      return json(res, r.status, { ok: false, error: r.error, ...("kind" in r ? { kind: r.kind } : {}) });
    }

    if (path === "/api/visszavonas" && req.method === "POST") {
      if (!s.ok) return json(res, s.status, { error: s.error });
      const b = await body(req);
      const eset = szoveg(b, "eset"), id = szoveg(b, "id"), bejegyzes = szoveg(b, "bejegyzes");
      if (!eset) return json(res, 400, NINCS_ESET);
      if (!id || !bejegyzes) return json(res, 400, { error: "hiányzó id vagy bejegyzés" });
      const r = await esetVisszavon(KORNYEZET, eset, s.who, { id, bejegyzes, indok: szoveg(b, "indok") }, lang, MOST());
      if (r.ok) return json(res, 200, { ok: true, ...r.body });
      return json(res, r.status, { ok: false, error: r.error, ...("kind" in r ? { kind: r.kind } : {}) });
    }

    if (path === "/api/nyugta" && req.method === "POST") {
      if (!s.ok) return json(res, s.status, { error: s.error });
      const b = await body(req) as { eset?: unknown; kulcs?: unknown };
      if (typeof b.eset !== "string" || !b.eset) return json(res, 400, NINCS_ESET);
      if (typeof b.kulcs !== "string") return json(res, 400, { error: "hiányzó kulcs" });
      const r = await nyugtaz(reg, store, b.eset, s.who, b.kulcs, s.actor.nev, lang, MOST(), esetKeszlet(KORNYEZET, b.eset),
        nyil.eset(b.eset)?.beteg ?? null);
      if (r.ok) return json(res, 200, { ok: true, ...r.body });
      return json(res, r.status, { ok: false, error: r.error, ...("kind" in r ? { kind: r.kind } : {}) });
    }

    /**
     * AZ AUDITNAPLÓ — és aki olvashatja.
     *
     * Az auditor szerepkör AUDITNAPLÓT olvas, leletet nem; a klinikus
     * fordítva. Ez nem finomság: az auditnapló önmagában is érzékeny, mert
     * megmondja, kit láttak el hol és mikor.
     */
    if (path === "/api/audit") {
      if (!s.ok) return json(res, s.status, { error: s.error });
      if (!canReadAudit(s.who.roles)) {
        return json(res, 403, {
          error:
            `A(z) „${s.who.roles.join(", ")}” szerepkör nem olvashat auditnaplót. ` +
            `Az auditnapló megmondja, kit láttak el hol és mikor — ez önmagában ` +
            `is érzékeny adat.`,
        });
      }
      return json(res, 200, { events: readAudit(sink.auditPath, 200) });
    }

    /**
     * A DPO TÖRLÉSI FELÜLETE.
     *
     * Három végpont, és a sorrendjük a lényeg: előbb meg lehet nézni, MI
     * TÖRTÉNNE, aztán megnézni, mi az, ami a törlés HELYETT most is
     * teljesíthető, és csak azután végrehajtani. Egy visszafordíthatatlan
     * művelet, aminek nincs előnézete, nem felület, hanem csapda.
     */
    if (path === "/api/torles/elonezet" && req.method === "POST") {
      if (!s.ok) return json(res, s.status, { error: s.error });
      if (!s.who.roles.includes("dpo")) {
        return json(res, 403, {
          error:
            `A törlést adatvédelmi tisztviselő rendelheti el. A(z) ` +
            `„${s.who.roles.join(", ")}” szerepkör nem — a törlés ` +
            `visszafordíthatatlan, és a felelőssége nevesített.`,
        });
      }
      const b = await body(req) as { rendelkezes?: unknown };
      return json(res, 200, torlesElonezet(docs, {
        rendelkezes: (b.rendelkezes ?? {}) as never,
        kulcsMegsemmisitheto: typeof kulcsok.destroy === "function",
      }));
    }

    if (path === "/api/torles/visszavonas") {
      if (!s.ok) return json(res, s.status, { error: s.error });
      // A visszavonás HATÁSÁT bárki megnézheti, akinek joga van az esethez:
      // a betegnek magának is látnia kell, MIELŐTT dönt.
      const eset = url.searchParams.get("eset");
      if (!eset) return json(res, 400, NINCS_ESET);
      return json(res, 200, visszavonasElonezet(docs, eset));
    }

    if (path === "/api/torles" && req.method === "POST") {
      if (!s.ok) return json(res, s.status, { error: s.error });
      const b = await body(req) as { rendelkezes?: unknown };
      const r = await torlesVegrehajtas(store, docs, s.who, {
        rendelkezes: (b.rendelkezes ?? {}) as never,
        kulcsMegsemmisitheto: typeof kulcsok.destroy === "function",
      });
      if (r.ok) {
        await betegTorles(KORNYEZET, (b.rendelkezes as { caseId: string }).caseId, s.who, "az utolsó eset törlése után");
        return json(res, 200, { ok: true, ...r.body });
      }
      if ("ertekeles" in r) {
        // 409: a kérés érvényes, az ÁLLAPOT nem engedi. Nem jogosultsági ügy.
        return json(res, 409, { ok: false, ertekeles: r.ertekeles });
      }
      return json(res, r.status, { ok: false, error: r.error, kind: r.kind });
    }

    /* ── Statikus fájlok — csak a public/ alól ──────────────────────── */

    const rel = path === "/" ? "index.html" : path.replace(/^\/+/, "");
    if (rel.includes("..")) return json(res, 400, { error: "érvénytelen útvonal" });
    const file = join(HERE, "public", rel);
    const data = await readFile(file);
    res.writeHead(200, {
      "content-type": MIME[extname(file)] ?? "application/octet-stream",
      ...BIZTONSAGI_FEJLEC,
    });
    res.end(data);
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (e instanceof KeresHiba) return json(res, e.status, { ok: false, error: e.message });
    if (code === "ENOENT" || code === "EISDIR" || code === "ENOTDIR") return json(res, 404, { error: "nincs ilyen útvonal" });
    return json(res, 500, { error: e instanceof Error ? e.message : String(e) });
  }
});

server.listen(PORT, () => {
  console.log(`OGDOC webes réteg  →  http://localhost:${PORT}`);
  console.log(`${reg.all().length} változó, ${formSpec(reg, "hu", modulcimek).length} szekció.`);
  console.log(`${nyil.esetek().filter((e) => !e.lezarva).length} nyitott eset · adatkönyvtár: ${DATA}`);
  console.log("");
  console.log("Perzisztencia, jogosultság és auditnapló: ÉLES (core/store).");
  console.log(`Hitelesítés: JELSZAVAS — ${AUTH.tar.felhasznalok.length} felhasználó, ` +
              `${AUTH.megbizasok.length} megbízás.`);
  console.log("");
  console.log(`ÉLES ÜZEM: ${KAPU.osszefoglalo}`);
  for (const f of KAPU.feltetelek) {
    const jel = f.allapot === "all" ? "  ✓" : f.allapot === "hianyzik" ? "  ✗" : "  ?";
    console.log(`${jel} ${f.cim}${f.allapot !== "all" && !f.fejlesztoi ? "   [nem fejlesztői feladat]" : ""}`);
  }
  if (!KAPU.elesRe) {
    console.log("");
    console.log("Szintetikus módban fut. Részletek: GET /api/kapu");
  }
  const alap = KAPU.feltetelek.find((f) => f.id === "alapertelmezettJelszo");
  if (alap?.allapot === "hianyzik") {
    console.log("");
    console.log("  ⚠  AZ „admin” FIÓK JELSZAVA MÉG MINDIG „admin”.");
    console.log("     Belépés után a rendszer az első dologként a cserét kéri.");
  }
});
