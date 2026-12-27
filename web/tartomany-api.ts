/**
 * A KÓRHÁZI LABORTARTOMÁNYOK ADMIN VÉGPONTJAI.
 *
 * Az admin ADATOT visz be: a reagens leírásában vagy a labor saját
 * meghatározásában álló számokat. A jóváhagyó laborszakorvos nevét is ő
 * jegyzi be, ezért a bejegyzés mellett mindig ott áll, ki rögzítette.
 *
 * Semmi nem íródik felül: új reagens új bejegyzés, a téves bejegyzést
 * visszavonás követi, indokkal.
 */
import type { Registry } from "../core/registry.ts";
import type { Lang, VariableDef } from "../core/types.ts";
import type { DeltaKeszlet } from "../core/idosor/delta.ts";
import { lanc, type HelyKeszlet } from "../core/fekvo/hely.ts";
import { ujAzonosito } from "../core/auth/felhasznalo.ts";
import {
  ervenyes, FAZISOK, KORHAZ_FAJTAK, savGyanuk, savHibak, type KorhaziSav, type Tartomany,
} from "../core/lab/korhazi.ts";
import { REFERENCIA_KONTEXTUSOK } from "../core/ui/meres.ts";
import { adminE, NEM_ADMIN, type Azonositott, type Valasz } from "./auth-api.ts";

export interface TartomanyKornyezet {
  reg: Registry;
  helyek: HelyKeszlet;
  /** A „speciális labor” listája innen jön: egy lista van, ugyanaz, mint a hirtelen változásnál. */
  delta: DeltaKeszlet;
  tar: { load(): Tartomany[] | null; save(a: Tartomany[]): void };
}

const nem = (status: number, error: string, tobbi: Record<string, unknown> = {}): Valasz =>
  ({ status, body: { ok: false, error, ...tobbi } });

const specialis = (k: TartomanyKornyezet): VariableDef[] =>
  k.delta.hatarok.filter((h) => h.csoport === "specialis").flatMap((h) => k.reg.get(h.valtozo) ?? []);

const szoveg = (x: unknown) => (typeof x === "string" ? x.trim().slice(0, 300) : "");

export function tartomanyLista(k: TartomanyKornyezet, z: Azonositott, lang: Lang, most: string): Valasz {
  if (!adminE(z)) return NEM_ADMIN;
  const mind = k.tar.load() ?? [];
  return { status: 200, body: {
    ok: true, most, fazisok: FAZISOK, kontextusok: REFERENCIA_KONTEXTUSOK,
    korhazak: k.helyek.helyek.filter((h) => KORHAZ_FAJTAK.includes(h.fajta))
      .map((h) => ({ id: h.id, nev: lanc(k.helyek, h.id).utvonal })),
    vizsgalatok: specialis(k).map((d) => ({
      id: d.id, nev: d.label[lang] ?? d.label.hu ?? d.id, egyseg: d.unit, irodalmi: Boolean(d.reference) }))
      .sort((a, b) => a.nev.localeCompare(b.nev, lang)),
    tartomanyok: mind.map((x) => ({ ...x,
      allapot: x.visszavonva ? "visszavont" : Date.parse(x.ervenyesTol) > Date.parse(most) ? "jovobeli"
        : ervenyes(mind, x.hely, x.valtozo, most)?.id === x.id ? "ervenyes" : "korabbi" }))
      .sort((a, b) => Date.parse(b.ervenyesTol) - Date.parse(a.ervenyesTol)),
  } };
}

export function tartomanyUj(
  k: TartomanyKornyezet, z: Azonositott, b: Record<string, unknown>, most: string,
): Valasz {
  if (!adminE(z)) return NEM_ADMIN;
  const d = specialis(k).find((x) => x.id === b.valtozo);
  if (!d) return nem(400, "Ez a vizsgálat nincs a speciális laborok listáján.");
  if (!k.helyek.helyek.some((h) => h.id === b.hely && KORHAZ_FAJTAK.includes(h.fajta))) {
    return nem(400, "Válasszon kórházat vagy telephelyet.");
  }
  const reagens = szoveg(b.reagens), forras = szoveg(b.forras);
  if (!reagens) return nem(400, "A reagens (gyártó és megnevezés) kötelező: a tartomány ehhez tartozik.");
  if (!forras) return nem(400, "A forrás kötelező: a reagens leírása kiadással, vagy a labor saját meghatározása.");
  // Átváltás nincs: az elcserélt egység hihető számot ad, ezért a rögzítő mondja ki, miben áll.
  if (b.egyseg !== d.unit) return nem(400, `Erősítse meg, hogy a számok ${d.unit} egységben állnak. A rendszer nem vált át.`);
  const kezdet = Date.parse(szoveg(b.ervenyesTol));
  if (!Number.isFinite(kezdet) || kezdet < Date.parse("1990-01-01")) return nem(400, "Adja meg, mikortól mér a labor ezzel a reagenssel.");
  const ervenyesTol = new Date(kezdet).toISOString();

  if (!Array.isArray(b.savok) || b.savok.length > 40 || b.savok.some((s) => !s || typeof s !== "object")) return nem(400, "Hibás sávlista.");
  const savok = (b.savok as Array<Record<string, unknown>>).map((s) => ({
    kontextus: s.kontextus, ...(s.fazis ? { fazis: s.fazis } : {}),
    ...(s.korTol != null ? { korTol: s.korTol } : {}), ...(s.korIg != null ? { korIg: s.korIg } : {}),
    low: s.low ?? null, high: s.high ?? null,
  })) as KorhaziSav[];
  const hibak = savHibak(d, savok);
  if (hibak.length) return nem(400, hibak.join(" "));

  const mind = k.tar.load() ?? [];
  if (mind.some((x) => !x.visszavonva && x.hely === b.hely && x.valtozo === d.id && x.ervenyesTol === ervenyesTol)) {
    return nem(409, "Ettől a naptól már van érvényes tartomány ehhez a vizsgálathoz. Ha az téves, előbb vonja vissza.");
  }
  const gyanuk = savGyanuk(d, savok);
  if (gyanuk.length && b.megerositve !== true) return nem(409, gyanuk.join(" "), { kind: "megerosites" });

  const jovahagyo = szoveg(b.jovahagyta);
  const uj: Tartomany = {
    id: ujAzonosito("tart"), valtozo: d.id, hely: String(b.hely), reagens, keszulek: szoveg(b.keszulek), forras,
    egyseg: d.unit!, savok, ervenyesTol, rogzitette: { nev: z.felhasznalo.nev, mikor: most },
    jovahagyta: jovahagyo ? { nev: jovahagyo, mikor: most, rogzitette: z.felhasznalo.nev } : null, visszavonva: null,
  };
  k.tar.save([...mind, uj]);
  return { status: 200, body: { ok: true, id: uj.id } };
}

function modosit(k: TartomanyKornyezet, id: unknown, csere: (x: Tartomany) => Tartomany | string): Valasz {
  const mind = k.tar.load() ?? [];
  const x = mind.find((t) => t.id === id);
  if (!x) return nem(404, "Nincs ilyen tartomány.");
  if (x.visszavonva) return nem(409, "Ezt a tartományt már visszavonták.");
  const uj = csere(x);
  if (typeof uj === "string") return nem(400, uj);
  k.tar.save(mind.map((t) => (t === x ? uj : t)));
  return { status: 200, body: { ok: true } };
}

export function tartomanyJovahagy(
  k: TartomanyKornyezet, z: Azonositott, b: Record<string, unknown>, most: string,
): Valasz {
  if (!adminE(z)) return NEM_ADMIN;
  const nev = szoveg(b.nev);
  return modosit(k, b.id, (x) => !nev ? "Írja be a jóváhagyó laborszakorvos nevét."
    : x.jovahagyta ? `Már jóváhagyta: ${x.jovahagyta.nev}.`
    : { ...x, jovahagyta: { nev, mikor: most, rogzitette: z.felhasznalo.nev } });
}

export function tartomanyVisszavon(
  k: TartomanyKornyezet, z: Azonositott, b: Record<string, unknown>, most: string,
): Valasz {
  if (!adminE(z)) return NEM_ADMIN;
  const miert = szoveg(b.miert);
  return modosit(k, b.id, (x) => !miert ? "Írja be, miért vonja vissza."
    : { ...x, visszavonva: { nev: z.felhasznalo.nev, mikor: most, miert } });
}
