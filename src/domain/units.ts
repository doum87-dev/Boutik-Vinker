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
  return new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 3 }).format(rounded);
}
