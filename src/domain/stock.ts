import { formatQty } from "./units";
import type { Lot, Product, ProductUnit } from "./types";

export class StockError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StockError";
  }
}

export function aggregateBase(lines: { productId: string; baseQuantity: number }[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const line of lines) {
    map.set(line.productId, (map.get(line.productId) ?? 0) + line.baseQuantity);
  }
  return map;
}

export function assertEnoughStock(requests: { product: Product; baseQuantity: number }[]): void {
  const messages: string[] = [];
  for (const request of requests) {
    if (request.baseQuantity - request.product.stockBase > 1e-9) {
      const left = Math.max(0, request.product.stockBase);
      messages.push(
        `Stock insuffisant pour ${request.product.name} : il reste ${formatQty(left)} ${request.product.baseUnitName}.`,
      );
    }
  }
  if (messages.length) throw new StockError(messages.join(" "));
}

/** Alert threshold when neither the product nor its category sets one. */
export const DEFAULT_LOW_STOCK = 5;

export function effectiveThreshold(override: number | null, category: string, categoryThresholds?: Record<string, number>): number {
  if (override !== null && override !== undefined) return override;
  const fromCategory = categoryThresholds?.[category];
  return fromCategory !== undefined && Number.isFinite(fromCategory) && fromCategory >= 0 ? fromCategory : DEFAULT_LOW_STOCK;
}

export function isLowStock(product: Product): boolean {
  return !product.archived && product.stockBase <= product.lowStockThreshold;
}

/** Sale units priced at or under what they cost (average cost × factor). Nothing to say while the cost is unknown (0). */
export function unitsBelowCost(units: ProductUnit[], avgCost: number): ProductUnit[] {
  if (!(avgCost > 0)) return [];
  return units.filter((unit) => unit.salePrice <= Math.round(avgCost * unit.factor));
}

export function isBelowCost(product: Product): boolean {
  return !product.archived && unitsBelowCost(product.units, product.avgCost).length > 0;
}

export function consumeLots(lots: Lot[], productId: string, baseQuantity: number): void {
  let left = baseQuantity;
  const ordered = lots
    .filter((lot) => lot.productId === productId && lot.remainingBase > 0)
    .sort((a, b) => {
      if (a.expiryDate && b.expiryDate && a.expiryDate !== b.expiryDate) {
        return a.expiryDate < b.expiryDate ? -1 : 1;
      }
      if (a.expiryDate && !b.expiryDate) return -1;
      if (!a.expiryDate && b.expiryDate) return 1;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });
  for (const lot of ordered) {
    if (left <= 0) break;
    const take = Math.min(lot.remainingBase, left);
    lot.remainingBase = Math.round((lot.remainingBase - take) * 1000) / 1000;
    left = Math.round((left - take) * 1000) / 1000;
  }
}
