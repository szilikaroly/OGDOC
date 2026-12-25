/**
 * Kontextusfeltétel kiértékelése — egy helyen, mert két hívója van: a
 * panaszszótár vörös zászlója és a panaszjelzések.
 *
 * HÁROM VÁLASZ VAN, NEM KETTŐ. A hiányzó adat és a rögzített „nem tudom”
 * egyaránt `unknown`: egyik sem azt mondja, hogy a feltétel nem áll fenn.
 */
import type { CaseState } from "../types.ts";
import type { Registry } from "../registry.ts";
import { resolve } from "../derive/resolve.ts";
import type { Condition } from "./types.ts";

export interface FeltetelEredmeny {
  ertek: boolean | "unknown";
  why: string;
}

export function kiertekel(
  reg: Registry, state: CaseState, c: Condition,
): FeltetelEredmeny {
  const r = resolve(reg, state, c.var);
  if (r.state !== "ok") return { ertek: "unknown", why: `${c.var}: nincs adat` };
  const opcio = reg.get(reg.resolvePrimary(c.var))?.valueSet?.find((o) => o.code === r.value);
  if (opcio?.flags?.includes("unknown")) {
    return { ertek: "unknown", why: `${c.var}: a válasz „nem tudom”` };
  }
  return teljesul(r.value, c)
    ? { ertek: true, why: `${c.var} ${c.op} ${JSON.stringify(c.value)}` }
    : { ertek: false, why: `${c.var} nem teljesül` };
}

export function teljesul(value: unknown, c: Pick<Condition, "op" | "value">): boolean {
  switch (c.op) {
    case "eq": return value === c.value;
    case "ne": return value !== c.value;
    case "in": return Array.isArray(c.value) && c.value.includes(value);
    case "lt": return Number(value) < Number(c.value);
    case "lte": return Number(value) <= Number(c.value);
    case "gt": return Number(value) > Number(c.value);
    case "gte": return Number(value) >= Number(c.value);
  }
}
