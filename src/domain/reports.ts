import { abidjanDateISO, daysUntil } from "./dates";
import { roundFcfa } from "./money";
import type { Lot, Product, Sale } from "./types";
import { roundQty } from "./units";

const DAY = 86_400_000;

/* ---------- Péremption ---------- */

export type ExpiryBucket = "expired" | "d30" | "d60" | "d90";

export const EXPIRY_BUCKETS: { id: ExpiryBucket; label: string }[] = [
  { id: "expired", label: "Périmés" },
  { id: "d30", label: "Sous 30 jours" },
  { id: "d60", label: "31 à 60 jours" },
  { id: "d90", label: "61 à 90 jours" },
];

export interface ExpiryRow {
  lot: Lot;
  days: number;
  /** What is left, at the product's average cost. */
  value: number;
}

export function expiryBuckets(lots: Lot[], products: Product[], today = abidjanDateISO()): Record<ExpiryBucket, ExpiryRow[]> {
  const cost = new Map(products.map((product) => [product.id, product.avgCost]));
  const result: Record<ExpiryBucket, ExpiryRow[]> = { expired: [], d30: [], d60: [], d90: [] };
  for (const lot of lots) {
    if (!lot.expiryDate || !(lot.remainingBase > 0)) continue;
    const days = daysUntil(lot.expiryDate, today);
    if (days > 90) continue;
    const row = { lot, days, value: roundFcfa(lot.remainingBase * (cost.get(lot.productId) ?? 0)) };
    const bucket: ExpiryBucket = days < 0 ? "expired" : days <= 30 ? "d30" : days <= 60 ? "d60" : "d90";
    result[bucket].push(row);
  }
  for (const rows of Object.values(result)) rows.sort((a, b) => a.days - b.days || a.lot.productName.localeCompare(b.lot.productName, "fr"));
  return result;
}

/* ---------- Marge par produit ---------- */

export interface MarginRow {
  productId: string;
  name: string;
  baseQuantity: number;
  revenue: number;
  cost: number;
  profit: number;
  /** Profit over revenue, in percent. `null` when nothing was earned. */
  marginPct: number | null;
}

export function marginByProduct(sales: Sale[], range?: { from: string; to: string }): MarginRow[] {
  const byProduct = new Map<string, MarginRow>();
  for (const sale of sales) {
    if (sale.voided) continue;
    if (range && !(sale.createdAt >= range.from && sale.createdAt < range.to)) continue;
    for (const line of sale.lines) {
      const row = byProduct.get(line.productId) ?? { productId: line.productId, name: line.productName, baseQuantity: 0, revenue: 0, cost: 0, profit: 0, marginPct: null };
      row.baseQuantity = roundQty(row.baseQuantity + line.baseQuantity);
      row.revenue += line.lineTotal;
      row.cost += line.lineCost;
      byProduct.set(line.productId, row);
    }
  }
  const rows = [...byProduct.values()];
  for (const row of rows) {
    row.profit = row.revenue - row.cost;
    row.marginPct = row.revenue > 0 ? Math.round((row.profit / row.revenue) * 1000) / 10 : null;
  }
  return rows.sort((a, b) => b.profit - a.profit || a.name.localeCompare(b.name, "fr"));
}

/* ---------- Produits sans vente ---------- */

export interface IdleRow {
  product: Product;
  lastSaleAt: string | null;
  /** Whole days since the last sale. `null` when it never sold. */
  daysSince: number | null;
  /** Stock tied up, at the average cost. */
  stockValue: number;
}

/** Products in stock that did not sell for `days` days. The most expensive stock first. */
export function idleProducts(products: Product[], sales: Sale[], days: number, now = new Date()): IdleRow[] {
  const last = new Map<string, string>();
  for (const sale of sales) {
    if (sale.voided) continue;
    for (const line of sale.lines) {
      const seen = last.get(line.productId);
      if (!seen || sale.createdAt > seen) last.set(line.productId, sale.createdAt);
    }
  }
  const rows: IdleRow[] = [];
  for (const product of products) {
    if (product.archived || !(product.stockBase > 0)) continue;
    const lastSaleAt = last.get(product.id) ?? null;
    const daysSince = lastSaleAt === null ? null : Math.floor((now.getTime() - Date.parse(lastSaleAt)) / DAY);
    if (daysSince !== null && daysSince < days) continue;
    rows.push({ product, lastSaleAt, daysSince, stockValue: roundFcfa(product.stockBase * product.avgCost) });
  }
  return rows.sort((a, b) => b.stockValue - a.stockValue || a.product.name.localeCompare(b.product.name, "fr"));
}

/* ---------- Réapprovisionnement ---------- */

export interface RestockRow {
  product: Product;
  /** Base units sold per day over the window. */
  avgDaily: number;
  stock: number;
  /** Days the stock lasts at that pace. */
  daysLeft: number;
  /** What to order, in base units. */
  toOrder: number;
  /** The same quantity in the biggest unit that fits, rounded up. */
  orderUnit: { name: string; quantity: number };
  estimatedCost: number;
}

export function restockSuggestions(products: Product[], sales: Sale[], now = new Date(), windowDays = 30, coverDays = 14): RestockRow[] {
  const sold = new Map<string, number>();
  for (const sale of sales) {
    if (sale.voided) continue;
    const at = Date.parse(sale.createdAt);
    if (!(at <= now.getTime() && at > now.getTime() - windowDays * DAY)) continue;
    for (const line of sale.lines) sold.set(line.productId, (sold.get(line.productId) ?? 0) + line.baseQuantity);
  }
  const rows: RestockRow[] = [];
  for (const product of products) {
    if (product.archived) continue;
    const total = sold.get(product.id) ?? 0;
    if (!(total > 0)) continue;
    const avgDaily = total / windowDays;
    const stock = Math.max(product.stockBase, 0);
    const toOrder = Math.ceil(Math.max(0, avgDaily * coverDays - stock) - 1e-9);
    if (toOrder <= 0) continue;
    const bigger = product.units.filter((unit) => unit.factor > 1 && unit.factor <= toOrder).sort((a, b) => b.factor - a.factor)[0];
    const orderUnit = bigger ? { name: bigger.name, quantity: Math.ceil(toOrder / bigger.factor) } : { name: product.baseUnitName, quantity: toOrder };
    rows.push({
      product,
      avgDaily: Math.round(avgDaily * 100) / 100,
      stock: roundQty(product.stockBase),
      daysLeft: Math.round((stock / avgDaily) * 10) / 10,
      toOrder,
      orderUnit,
      estimatedCost: roundFcfa(toOrder * product.avgCost),
    });
  }
  return rows.sort((a, b) => a.daysLeft - b.daysLeft || a.product.name.localeCompare(b.product.name, "fr"));
}
