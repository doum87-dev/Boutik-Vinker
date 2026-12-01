import type { Cell } from "./export";
import { stockStatus } from "./inventory";
import type { Product } from "./types";

const STATUS_LABEL = { out: "Rupture", low: "Stock bas", ok: "OK" } as const;

function basePrice(product: Product): number {
  return (product.units.find((unit) => unit.factor === 1) ?? product.units[0]).salePrice;
}

/**
 * Spreadsheet rows for a product list: the header, then one row per product, numbers kept as numbers.
 * The cost columns (average cost, stock value, margin) are only added for the owner, as on screen.
 */
export function productRows(products: Product[], withCosts: boolean): Cell[][] {
  const header: Cell[] = ["Nom", "Catégorie", "Code-barres", "Unité de base", "Prix de vente (F CFA)", "Autres unités", "Stock", "Seuil d'alerte", "État"];
  if (withCosts) header.push("Coût moyen (F CFA)", "Valeur du stock au coût (F CFA)", "Marge unitaire (F CFA)", "Marge (%)");
  const rows = products.map((product): Cell[] => {
    const price = basePrice(product);
    const others = product.units
      .filter((unit) => unit.factor !== 1)
      .map((unit) => `${unit.name} (×${unit.factor}) : ${unit.salePrice} F`)
      .join(" ; ");
    const row: Cell[] = [
      product.name,
      product.category,
      product.barcode,
      product.baseUnitName,
      price,
      others,
      product.stockBase,
      product.lowStockThreshold,
      STATUS_LABEL[stockStatus(product)],
    ];
    if (withCosts) {
      const known = product.avgCost > 0;
      row.push(
        known ? product.avgCost : "",
        known && product.stockBase > 0 ? Math.round(product.stockBase * product.avgCost) : "",
        known ? Math.round(price - product.avgCost) : "",
        known && price > 0 ? Math.round(((price - product.avgCost) / price) * 100) : "",
      );
    }
    return row;
  });
  return [header, ...rows];
}
