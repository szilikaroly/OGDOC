/**
 * KULCSSZEMÉLYEK ÉS ALÁÍRÁSI REND — a kulcsszemély adat, nem kód, és nem név,
 * hanem SZEREP.
 *
 * A regiszter minden aláírásra váró területe a saját `szerepek` térképében
 * megnevezi, milyen szakértő aláírása kell hozzá. Ez a modul azt a réteget
 * adja, amit a területek külön-külön nem tudnak: egy helyen a szerepek, a
 * kijelölés szabálya (ki jelöl ki, kell-e helyettes, mi az
 * összeférhetetlenség), és a területek listája azzal, ami egy vezetőnek
 * kell: mit ír alá, mi történik amíg nincs aláírás, hol a munkalap.
 *
 * A NÉV NEM IDE VALÓ. A kijelölt személy neve a helyi nyilvántartásba kerül
 * (`registry/iranyitas/helyi/`, gitignore-olt): személyes adat és intézményi
 * döntés, a repó pedig nyilvános.
 *
 * A VALIDÁLÁS a két igazságot veti össze: a területek `szerepek` kulcsai a
 * regiszterfájlokban, és az itteni szereplista. Egy kulcs, amit egyik sem
 * ismer, olyan aláírást kér, amit senki nem adhat meg.
 */
import { readFileSync } from "node:fs";
import type { RegistryIssue } from "../registry.ts";

export interface Szerep {
  id: string;
  cim: string;
  mit: string;
  kijelolo: string;
  helyettes?: boolean;
  osszeferhetetlenseg?: string;
  /** Más regiszterfájlok ezen a kulcson hivatkoznak ugyanerre a szerepre. */
  alnevek?: string[];
  /** Beosztás, nem személy: a mindenkori ügyeletes. */
  beosztas?: boolean;
  /** A vezetés maga a kijelölő — nincs, aki kijelölje. */
  kijelolo_maga?: boolean;
}

export interface Terulet {
  id: string;
  cim: string;
  mit: string;
  szerepek: string[];
  forras: string;
  hatas: string;
  munkalap: string;
  /** A számláló kulcsa — a generátor tudja, hogyan számolja. */
  szamlalo: string;
}

export interface KulcsszemelyKeszlet {
  megnevezes: string;
  note?: string;
  eljaras: { cim: string; lepesek: Array<{ n: number; cim: string; szoveg: string }> };
  szerepek: Szerep[];
  teruletek: Terulet[];
}

export function loadKulcsszemelyek(path: string): KulcsszemelyKeszlet {
  return JSON.parse(readFileSync(path, "utf8")) as KulcsszemelyKeszlet;
}

/** Szerepkulcs vagy álnév → a szerep. */
export function szerepOf(k: KulcsszemelyKeszlet, kulcs: string): Szerep | null {
  return k.szerepek.find((s) => s.id === kulcs || (s.alnevek ?? []).includes(kulcs)) ?? null;
}

/**
 * A regiszterfájlok `szerepek` térképei: fájl → kulcsok. A hívó gyűjti (a
 * fájlok listája a validátoré), a modul csak összeveti.
 */
export function validateKulcsszemelyek(
  k: KulcsszemelyKeszlet, regiszterSzerepek: Array<{ fajl: string; kulcsok: string[] }>,
): RegistryIssue[] {
  const out: RegistryIssue[] = [];
  const idk = new Set<string>();
  for (const s of k.szerepek) {
    if (idk.has(s.id)) out.push({ severity: "error", id: s.id, message: "Ismétlődő szerep." });
    idk.add(s.id);
    for (const a of s.alnevek ?? []) {
      if (idk.has(a) || k.szerepek.some((x) => x.id === a)) {
        out.push({ severity: "error", id: s.id, message: "Az álnév („" + a + "”) egy másik szerep kulcsa." });
      }
    }
    if (!s.kijelolo_maga && !s.kijelolo.trim()) {
      out.push({ severity: "error", id: s.id, message: "A szerepnek nincs kijelölője." });
    }
    if (!s.kijelolo_maga && s.kijelolo === s.cim) {
      out.push({ severity: "error", id: s.id, message: "A szerep saját magát jelölné ki." });
    }
  }
  const hasznalt = new Set<string>();
  for (const t of k.teruletek) {
    if (!t.szerepek.length) out.push({ severity: "error", id: t.id, message: "A területnek nincs aláíró szerepe." });
    for (const sz of t.szerepek) {
      const s = szerepOf(k, sz);
      if (!s) out.push({ severity: "error", id: t.id, message: "Ismeretlen szerep a területen: „" + sz + "”." });
      else hasznalt.add(s.id);
    }
  }
  for (const s of k.szerepek) {
    if (!hasznalt.has(s.id) && !s.kijelolo_maga) {
      out.push({ severity: "warning", id: s.id,
        message: "A(z) „" + s.cim + "” szerep egyetlen területen sem ír alá — kijelölése cél nélküli." });
    }
  }
  for (const r of regiszterSzerepek) {
    for (const kulcs of r.kulcsok) {
      if (!szerepOf(k, kulcs)) {
        out.push({ severity: "error", id: r.fajl,
          message: "A(z) „" + r.fajl + "” a(z) „" + kulcs + "” szerep aláírását kéri, de a kulcsszemély-regiszter nem ismeri: " +
            "ilyen aláírást senki nem adhat meg. Vedd fel szerepként vagy álnévként." });
      }
    }
  }
  return out;
}

export function merleg(k: KulcsszemelyKeszlet) {
  return {
    szerep: k.szerepek.length,
    helyettesKotelezo: k.szerepek.filter((s) => s.helyettes).length,
    terulet: k.teruletek.length,
    tobbSzemes: k.teruletek.filter((t) => t.szerepek.length > 1).length,
  };
}
