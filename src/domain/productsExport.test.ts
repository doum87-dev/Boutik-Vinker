import { describe, expect, test } from "vitest";
import { productRows } from "./productsExport";
import type { Product } from "./types";

function product(patch: Partial<Product> = {}): Product {
  return {
    id: "p",
    name: "Eau",
    category: "Boissons",
    barcode: "123",
    baseUnitName: "bouteille",
    lowStockThreshold: 5,
    thresholdOverride: null,
    units: [
      { id: "u1", name: "bouteille", factor: 1, salePrice: 400 },
      { id: "u2", name: "paquet de 6", factor: 6, salePrice: 2200 },
    ],
    archived: false,
    updatedAt: "2026-01-01T00:00:00.000Z",
    stockBase: 3,
    avgCost: 300,
    ...patch,
  } as Product;
}

describe("productRows", () => {
  test("gérant : colonnes de coût et de marge, nombres conservés", () => {
    const [header, row] = productRows([product()], true);
    expect(header).toHaveLength(13);
    expect(row).toEqual(["Eau", "Boissons", "123", "bouteille", 400, "paquet de 6 (×6) : 2200 F", 3, 5, "Stock bas", 300, 900, 100, 25]);
  });

  test("vendeur : aucune colonne de coût", () => {
    const [header, row] = productRows([product()], false);
    expect(header).toHaveLength(9);
    expect(header.join("|")).not.toMatch(/Coût|Marge/);
    expect(row).toHaveLength(9);
  });

  test("coût inconnu : cellules vides, pas de marge inventée", () => {
    const [, row] = productRows([product({ avgCost: 0 })], true);
    expect(row.slice(9)).toEqual(["", "", "", ""]);
  });

  test("rupture", () => {
    expect(productRows([product({ stockBase: 0 })], false)[1][8]).toBe("Rupture");
  });
});
