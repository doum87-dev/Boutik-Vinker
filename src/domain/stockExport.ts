import { formatDateFr, formatDateTimeFr } from "./dates";
import type { Cell } from "./export";
import { stockStatus, type Movement } from "./inventory";
import type { Product, StockEntry } from "./types";

const STATUS_LABEL = { out: "Rupture", low: "Stock bas", ok: "OK" } as const;

function basePrice(product: Product): number {
  return (product.units.find((unit) => unit.factor === 1) ?? product.units[0]).salePrice;
}

/** Stock overview: one row per product, with the stock valued at cost and at the selling price. Owner only. */
export function stockRows(products: Product[]): Cell[][] {
  const header: Cell[] = ["Nom", "Catégorie", "Unité de base", "Stock", "Seuil d'alerte", "État", "Coût moyen (F CFA)", "Valeur au coût (F CFA)", "Prix de vente (F CFA)", "Valeur de vente (F CFA)"];
  const rows = products.map((product): Cell[] => {
    const known = product.avgCost > 0;
    const inStock = product.stockBase > 0;
    const price = basePrice(product);
    return [
      product.name,
      product.category,
      product.baseUnitName,
      product.stockBase,
      product.lowStockThreshold,
      STATUS_LABEL[stockStatus(product)],
      known ? product.avgCost : "",
      known && inStock ? Math.round(product.stockBase * product.avgCost) : "",
      price,
      inStock ? Math.round(product.stockBase * price) : "",
    ];
  });
  return [header, ...rows];
}

export function entryRows(entries: StockEntry[]): Cell[][] {
  const header: Cell[] = ["Date", "Produit", "Fournisseur", "Quantité", "Unité", "Quantité en unité de base", "Prix d'achat unitaire (F CFA)", "Coût total (F CFA)", "Péremption", "Saisi par"];
  const rows = entries.map((entry): Cell[] => [
    formatDateFr(entry.businessDate),
    entry.productName,
    entry.supplierName,
    entry.quantity,
    entry.unitName,
    entry.baseQuantity,
    entry.costMissing ? "" : entry.purchaseCost,
    entry.costMissing ? "" : entry.totalCost,
    entry.expiryDate ? formatDateFr(entry.expiryDate) : "",
    entry.sellerName,
  ]);
  return [header, ...rows];
}

/** Stock movements: the quantity is signed (sales and outputs negative) and in the product's base unit. */
export function movementRows(movements: Movement[], unitOf: Map<string, string>): Cell[][] {
  const header: Cell[] = ["Date", "Produit", "Type", "Détail", "Quantité", "Unité", "Par"];
  const rows = movements.map((item): Cell[] => [formatDateTimeFr(item.at), item.productName, item.label, item.detail, item.baseDelta, unitOf.get(item.productId) ?? "", item.sellerName]);
  return [header, ...rows];
}
