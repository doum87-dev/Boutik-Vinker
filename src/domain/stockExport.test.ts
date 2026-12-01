import { describe, expect, test } from "vitest";
import type { Movement } from "./inventory";
import { entryRows, movementRows, stockRows } from "./stockExport";
import type { Product, StockEntry } from "./types";

function product(patch: Partial<Product> = {}): Product {
  return {
    id: "p",
    name: "Eau",
    category: "Boissons",
    barcode: "",
    baseUnitName: "bouteille",
    lowStockThreshold: 5,
    thresholdOverride: null,
    units: [{ id: "u", name: "bouteille", factor: 1, salePrice: 400 }],
    archived: false,
    updatedAt: "2026-01-01T00:00:00.000Z",
    stockBase: 10,
    avgCost: 300,
    ...patch,
  } as Product;
}

describe("stockRows", () => {
  test("valeur au coût et valeur de vente", () => {
    const [header, row] = stockRows([product()]);
    expect(header).toHaveLength(10);
    expect(row).toEqual(["Eau", "Boissons", "bouteille", 10, 5, "OK", 300, 3000, 400, 4000]);
  });

  test("coût inconnu : valeur au coût vide, valeur de vente quand même", () => {
    const [, row] = stockRows([product({ avgCost: 0 })]);
    expect(row.slice(6)).toEqual(["", "", 400, 4000]);
  });

  test("rupture : aucune valeur de stock", () => {
    const [, row] = stockRows([product({ stockBase: 0 })]);
    expect(row[5]).toBe("Rupture");
    expect(row[7]).toBe("");
    expect(row[9]).toBe("");
  });
});

describe("entryRows", () => {
  const entry = (patch: Partial<StockEntry>): StockEntry =>
    ({
      id: "e", createdAt: "2026-11-01T08:00:00.000Z", businessDate: "2026-11-01", productId: "p", productName: "Eau", supplierName: "Marché",
      unitId: "u", unitName: "paquet", factor: 6, quantity: 2, purchaseCost: 1500, expiryDate: null, sellerId: "s", sellerName: "Awa",
      baseQuantity: 12, totalCost: 3000, costMissing: false, ...patch,
    }) as StockEntry;

  test("quantités et coûts en nombres", () => {
    const [, row] = entryRows([entry({})]);
    expect(row).toEqual(["01/11/2026", "Eau", "Marché", 2, "paquet", 12, 1500, 3000, "", "Awa"]);
  });

  test("prix d'achat manquant : cellules de coût vides", () => {
    const [, row] = entryRows([entry({ costMissing: true, purchaseCost: null, totalCost: 0 })]);
    expect(row.slice(6, 8)).toEqual(["", ""]);
  });
});

describe("movementRows", () => {
  test("quantité signée et unité de base", () => {
    const movement: Movement = { id: "m", at: "2026-11-01T08:00:00.000Z", kind: "sale", productId: "p", productName: "Eau", baseDelta: -3, label: "Vente", detail: "", sellerName: "Awa" };
    const [header, row] = movementRows([movement], new Map([["p", "bouteille"]]));
    expect(header).toHaveLength(7);
    expect(row.slice(1)).toEqual(["Eau", "Vente", "", -3, "bouteille", "Awa"]);
  });
});
