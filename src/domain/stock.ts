import { formatQty } from "./units";
import type { Lot, Product } from "./types";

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

export function isLowStock(product: Product): boolean {
  if (product.archived) return false;
  // Never restocked: stock and average cost are still zero. A full starter
  // catalogue would otherwise flood the low-stock list. After a purchase,
  // avgCost stays positive even when the shelf is empty.
  if (product.stockBase === 0 && product.avgCost === 0) return false;
  return product.stockBase <= product.lowStockThreshold;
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
