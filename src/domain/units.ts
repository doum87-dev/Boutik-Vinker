/**
 * Stock kept in a base unit. Every sale unit has a factor:
 * base quantity = quantity × factor.
 * A bottle is 1, a pack of 6 is 6, a 25 kg bag is 25 if the base unit is the kilogram.
 */

export function roundQty(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 1000) / 1000;
}

export function toBaseQuantity(quantity: number, factor: number): number {
  assertFactor(factor);
  if (!Number.isFinite(quantity) || quantity < 0) {
    throw new Error("Quantité invalide");
  }
  return roundQty(quantity * factor);
}

export function fromBaseQuantity(baseQuantity: number, factor: number): number {
  assertFactor(factor);
  if (!Number.isFinite(baseQuantity)) {
    throw new Error("Quantité invalide");
  }
  return roundQty(baseQuantity / factor);
}

export function convertQuantity(quantity: number, fromFactor: number, toFactor: number): number {
  return fromBaseQuantity(toBaseQuantity(quantity, fromFactor), toFactor);
}

export function assertFactor(factor: number): void {
  if (!Number.isFinite(factor) || factor <= 0) {
    throw new Error("Facteur de conversion invalide");
  }
}

export function formatQty(value: number): string {
  const rounded = roundQty(value);
  // Same non-breaking space as the amounts, so thousands look the same everywhere.
  return new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 3 }).format(rounded).replace(/\u202f/g, "\u00a0");
}

const INVARIABLE_UNITS = new Set(["kg", "g", "l", "cl", "ml", "m", "cm", "mm", "t"]);

/** "pièce" → "pièces" from 2 on (1,5 is singular in French). Only the first word takes the s: "sac de 25 kg" → "sacs de 25 kg". */
export function pluralUnit(name: string, quantity: number): string {
  const trimmed = name.trim();
  if (!trimmed || !(Math.abs(quantity) >= 2)) return trimmed;
  const [first, ...rest] = trimmed.split(/\s+/);
  const lower = first.toLowerCase();
  if (INVARIABLE_UNITS.has(lower) || /[sxz]$/.test(lower) || /^\W|\d/.test(lower)) return trimmed;
  let plural = `${first}s`;
  if (/(au|eu)$/.test(lower)) plural = `${first}x`;
  else if (/al$/.test(lower)) plural = `${first.slice(0, -2)}aux`;
  return [plural, ...rest].join(" ");
}

/** "22 pièces", "1 pièce", "2,5 kg". */
export function formatQtyUnit(quantity: number, unitName: string): string {
  return `${formatQty(quantity)} ${pluralUnit(unitName, quantity)}`.trim();
}
