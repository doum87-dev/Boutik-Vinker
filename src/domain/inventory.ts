import { roundFcfa } from "./money";
import { reasonLabel, type Product, type Sale, type StockAdjustment, type StockEntry } from "./types";
import { roundQty } from "./units";

export type StockStatus = "out" | "low" | "ok";

/** "Rupture" is at zero or below, "stock bas" is at or under the alert threshold. */
export function stockStatus(product: Product): StockStatus {
  if (product.archived) return "ok";
  if (product.stockBase <= 0) return "out";
  return product.stockBase <= product.lowStockThreshold ? "low" : "ok";
}

export interface InventoryOverview {
  /** Stock at the average cost. Products whose cost is unknown are left out and counted apart. */
  value: number;
  out: Product[];
  low: Product[];
  unknownCost: Product[];
}

export function inventoryOverview(products: Product[]): InventoryOverview {
  const active = products.filter((product) => !product.archived);
  let value = 0;
  const unknownCost: Product[] = [];
  for (const product of active) {
    if (product.stockBase > 0) {
      if (product.avgCost > 0) value += product.stockBase * product.avgCost;
      else unknownCost.push(product);
    }
  }
  return {
    value: roundFcfa(value),
    out: active.filter((product) => stockStatus(product) === "out"),
    low: active.filter((product) => stockStatus(product) === "low"),
    unknownCost,
  };
}

export interface CountLine {
  product: Product;
  expected: number;
  counted: number;
  /** counted − expected, in base units. */
  delta: number;
  /** Value of the gap at the average cost, signed. */
  value: number;
}

/** Only the products that were counted (a number was typed) are compared. */
export function countDifferences(products: Product[], counted: Record<string, number | null | undefined>): CountLine[] {
  const lines: CountLine[] = [];
  for (const product of products) {
    if (product.archived) continue;
    const value = counted[product.id];
    if (value === null || value === undefined || !Number.isFinite(value) || value < 0) continue;
    const expected = roundQty(product.stockBase);
    const delta = roundQty(value - expected);
    lines.push({ product, expected, counted: roundQty(value), delta, value: roundFcfa(delta * product.avgCost) });
  }
  return lines;
}

export type MovementKind = "entry" | "adjustment" | "sale";

export interface Movement {
  id: string;
  at: string;
  kind: MovementKind;
  productId: string;
  productName: string;
  /** In base units: positive adds stock, negative removes it. */
  baseDelta: number;
  label: string;
  detail: string;
  sellerName: string;
}

export function buildMovements(input: { entries: StockEntry[]; adjustments: StockAdjustment[]; sales: Sale[] }): Movement[] {
  const movements: Movement[] = [];
  for (const entry of input.entries) {
    movements.push({
      id: `entry:${entry.id}`,
      at: entry.createdAt,
      kind: "entry",
      productId: entry.productId,
      productName: entry.productName,
      baseDelta: entry.baseQuantity,
      label: "Entrée",
      detail: entry.supplierName,
      sellerName: entry.sellerName,
    });
  }
  for (const adjustment of input.adjustments) {
    movements.push({
      id: `adjustment:${adjustment.id}`,
      at: adjustment.createdAt,
      kind: "adjustment",
      productId: adjustment.productId,
      productName: adjustment.productName,
      baseDelta: adjustment.baseDelta,
      label: reasonLabel(adjustment.reason),
      detail: adjustment.note,
      sellerName: adjustment.sellerName,
    });
  }
  for (const sale of input.sales) {
    sale.lines.forEach((line, index) => {
      movements.push({
        id: `sale:${sale.id}:${index}`,
        at: sale.createdAt,
        kind: "sale",
        productId: line.productId,
        productName: line.productName,
        baseDelta: -line.baseQuantity,
        label: "Vente",
        detail: "",
        sellerName: sale.sellerName,
      });
    });
  }
  return movements.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : a.id < b.id ? 1 : -1));
}
