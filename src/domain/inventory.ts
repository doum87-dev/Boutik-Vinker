import { roundFcfa } from "./money";
import { isBelowCost } from "./stock";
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
  /** All the stock in hand at the base-unit selling price (the cost is not needed). */
  retailValue: number;
  /** Same, only for the products whose cost is known: the part `value` can be compared with. */
  retailKnownCost: number;
  /** Stock cost split by category, biggest first. */
  byCategory: { name: string; value: number }[];
  out: Product[];
  low: Product[];
  unknownCost: Product[];
}

function basePriceOf(product: Product): number {
  return (product.units.find((unit) => unit.factor === 1) ?? product.units[0]).salePrice;
}

export function inventoryOverview(products: Product[]): InventoryOverview {
  const active = products.filter((product) => !product.archived);
  let value = 0;
  let retail = 0;
  let retailKnown = 0;
  const categories = new Map<string, number>();
  const unknownCost: Product[] = [];
  for (const product of active) {
    if (product.stockBase > 0) {
      if (product.avgCost > 0) {
        const cost = product.stockBase * product.avgCost;
        value += cost;
        categories.set(product.category, (categories.get(product.category) ?? 0) + cost);
        retailKnown += product.stockBase * basePriceOf(product);
      } else unknownCost.push(product);
      retail += product.stockBase * basePriceOf(product);
    }
  }
  return {
    value: roundFcfa(value),
    retailValue: roundFcfa(retail),
    retailKnownCost: roundFcfa(retailKnown),
    byCategory: [...categories].map(([name, cost]) => ({ name, value: roundFcfa(cost) })).sort((a, b) => b.value - a.value || a.name.localeCompare(b.name, "fr")),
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

export type MovementKind = "entry" | "adjustment" | "sale" | "void";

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
      // A cancelled sale keeps its sale row; the goods taken back show as their own row, so the two cancel out.
      if (sale.voided?.restock) {
        movements.push({
          id: `void:${sale.voided.id}:${index}`,
          at: sale.voided.at,
          kind: "void",
          productId: line.productId,
          productName: line.productName,
          baseDelta: line.baseQuantity,
          label: "Annulation de vente",
          detail: sale.voided.reason,
          sellerName: sale.voided.byName,
        });
      }
    });
  }
  return movements.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : a.id < b.id ? 1 : -1));
}

export interface CatalogOverview {
  count: number;
  /** Stock valued at the average cost (products with an unknown cost are left out). */
  value: number;
  out: Product[];
  low: Product[];
  /** Selling price at or under the average cost. */
  belowCost: Product[];
  /** In stock but not sold for `idleDays` days. */
  idle: Product[];
  /** Base units sold per product over the last 7 days. */
  soldWeek: Map<string, number>;
  topWeek: { productId: string; name: string; baseQuantity: number }[];
  categories: { name: string; count: number }[];
}

const DAY_MS = 86_400_000;

export function catalogOverview(products: Product[], sales: Sale[], now = new Date(), idleDays = 30): CatalogOverview {
  const active = products.filter((product) => !product.archived);
  const weekAgo = new Date(now.getTime() - 7 * DAY_MS).toISOString();
  const idleFrom = new Date(now.getTime() - idleDays * DAY_MS).toISOString();
  const soldWeek = new Map<string, number>();
  const lastSale = new Map<string, string>();
  for (const sale of sales) {
    if (sale.voided) continue;
    for (const line of sale.lines) {
      if (sale.createdAt >= weekAgo) soldWeek.set(line.productId, (soldWeek.get(line.productId) ?? 0) + line.baseQuantity);
      if ((lastSale.get(line.productId) ?? "") < sale.createdAt) lastSale.set(line.productId, sale.createdAt);
    }
  }
  const categories = new Map<string, number>();
  for (const product of active) categories.set(product.category, (categories.get(product.category) ?? 0) + 1);
  const base = inventoryOverview(products);
  return {
    count: active.length,
    value: base.value,
    out: base.out,
    low: base.low,
    belowCost: active.filter(isBelowCost),
    idle: active.filter((product) => product.stockBase > 0 && (lastSale.get(product.id) ?? "") < idleFrom),
    soldWeek,
    topWeek: active
      .filter((product) => (soldWeek.get(product.id) ?? 0) > 0)
      .map((product) => ({ productId: product.id, name: product.name, baseQuantity: soldWeek.get(product.id) ?? 0 }))
      .sort((a, b) => b.baseQuantity - a.baseQuantity)
      .slice(0, 3),
    categories: [...categories].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "fr")),
  };
}
