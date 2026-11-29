import { fnv, normalizeText } from "./importProducts";
import type { Supplier } from "./types";

/** Same name (ignoring case, accents and spaces) → same id, so two devices never create the same supplier twice. */
export function supplierId(name: string): string {
  const key = normalizeText(name);
  return `sup-${fnv(key, 0x811c9dc5)}${fnv(key, 0x1b873593)}`;
}

/** The supplier names to suggest: the table, plus names found on older entries. */
export function supplierNames(suppliers: Supplier[], entryNames: string[]): string[] {
  const byKey = new Map<string, string>();
  for (const supplier of suppliers) if (!supplier.archived) byKey.set(normalizeText(supplier.name), supplier.name);
  for (const name of entryNames) {
    const key = normalizeText(name);
    if (key && !byKey.has(key)) byKey.set(key, name.trim());
  }
  return [...byKey.values()].sort((a, b) => a.localeCompare(b, "fr"));
}

/** If the typed name matches a known supplier, use that one's spelling. */
export function canonicalSupplierName(typed: string, known: string[]): string {
  const key = normalizeText(typed);
  return known.find((name) => normalizeText(name) === key) ?? typed.trim().replace(/\s+/g, " ");
}
