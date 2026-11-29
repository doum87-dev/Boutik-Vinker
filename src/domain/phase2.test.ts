import { describe, expect, test } from "vitest";
import { reduceAll } from "./reduce";
import { isBelowCost, unitsBelowCost } from "./stock";
import { canonicalSupplierName, supplierId, supplierNames } from "./suppliers";
import type { Product, ProductInput, SaleInput, StockCostInput, StockEntryInput, SyncOperation } from "./types";

const product: ProductInput = {
  id: "p",
  name: "Riz",
  category: "Épicerie",
  barcode: "",
  baseUnitName: "kg",
  lowStockThreshold: 1,
  units: [
    { id: "kg", name: "kg", factor: 1, salePrice: 700 },
    { id: "sac", name: "sac de 25 kg", factor: 25, salePrice: 16000 },
  ],
  updatedAt: "2026-10-01T00:00:00.000Z",
  archived: false,
};

const entry = (id: string, at: string, quantity: number, purchaseCost: number | null): StockEntryInput => ({
  id, createdAt: at, businessDate: "2026-10-01", productId: "p", productName: "Riz", supplierName: "F", unitId: "kg", unitName: "kg", factor: 1, quantity, purchaseCost, expiryDate: null, sellerId: "s", sellerName: "S",
});

const sale = (id: string, at: string, quantity: number): SaleInput => ({
  id, createdAt: at, sellerId: "s", sellerName: "S", paymentMethod: "especes", customerId: null, customerName: null,
  lines: [{ productId: "p", productName: "Riz", unitId: "kg", unitName: "kg", factor: 1, quantity, unitPrice: 700 }],
});

const ops = {
  product: { id: "po", type: "product.upsert", payload: product, createdAt: "2026-10-01T00:00:00.000Z", deviceId: "d" } as SyncOperation,
  entry: (e: StockEntryInput): SyncOperation => ({ id: e.id, type: "stock.entry", payload: e, createdAt: e.createdAt, deviceId: "d" }),
  sale: (s: SaleInput): SyncOperation => ({ id: s.id, type: "sale.create", payload: s, createdAt: s.createdAt, deviceId: "d" }),
  cost: (id: string, entryId: string, purchaseCost: number, at: string): SyncOperation => ({
    id, type: "stock.cost", createdAt: at, deviceId: "d",
    payload: { id, createdAt: at, entryId, purchaseCost, sellerId: "s", sellerName: "S" } satisfies StockCostInput,
  }),
};

describe("prix d'achat complété après coup", () => {
  const base = [
    ops.product,
    ops.entry(entry("e1", "2026-10-01T01:00:00.000Z", 10, 500)),
    ops.entry(entry("e2", "2026-10-01T02:00:00.000Z", 10, null)),
    ops.sale(sale("s1", "2026-10-01T03:00:00.000Z", 4)),
  ];

  test("avant : le CUMP reste 500 et la vente est valorisée à 500", () => {
    const state = reduceAll(base);
    expect(state.products.p).toMatchObject({ stockBase: 16, avgCost: 500 });
    expect(state.sales.s1.cost).toBe(2000);
    expect(state.stockEntries.e2.costMissing).toBe(true);
  });

  test("après : le CUMP est recalculé à la place de l'entrée, et le bénéfice de la vente suivante aussi", () => {
    const state = reduceAll([...base, ops.cost("c1", "e2", 700, "2026-10-02T00:00:00.000Z")]);
    expect(state.stockEntries.e2).toMatchObject({ costMissing: false, purchaseCost: 700, totalCost: 7000 });
    expect(state.products.p.avgCost).toBe(600);
    expect(state.products.p.stockBase).toBe(16);
    expect(state.sales.s1.cost).toBe(2400);
    expect(state.sales.s1.profit).toBe(400);
  });

  test("la dernière correction l'emporte ; l'ordre d'arrivée ne change rien", () => {
    const first = ops.cost("c1", "e2", 700, "2026-10-02T00:00:00.000Z");
    const second = ops.cost("c2", "e2", 900, "2026-10-03T00:00:00.000Z");
    expect(reduceAll([...base, first, second]).products.p.avgCost).toBe(700);
    expect(reduceAll([second, ...base, first]).products.p.avgCost).toBe(700);
  });

  test("une correction sur une entrée qui a déjà un prix est ignorée", () => {
    const state = reduceAll([...base, ops.cost("c1", "e1", 1, "2026-10-02T00:00:00.000Z")]);
    expect(state.stockEntries.e1.purchaseCost).toBe(500);
    expect(state.products.p.avgCost).toBe(500);
  });

  test("une correction invalide est ignorée", () => {
    const bad = ops.cost("c1", "e2", 12.5, "2026-10-02T00:00:00.000Z");
    expect(reduceAll([...base, bad]).stockEntries.e2.costMissing).toBe(true);
  });

  test("produit sans coût connu au départ : le premier prix complété fixe le CUMP", () => {
    const state = reduceAll([
      ops.product,
      ops.entry(entry("e1", "2026-10-01T01:00:00.000Z", 10, null)),
      ops.cost("c1", "e1", 300, "2026-10-02T00:00:00.000Z"),
    ]);
    expect(state.products.p).toMatchObject({ stockBase: 10, avgCost: 300 });
  });
});

describe("fournisseurs", () => {
  test("même nom, mêmes accents ou pas, même identifiant", () => {
    expect(supplierId("Marché de Marcory")).toBe(supplierId("  marche  DE marcory "));
    expect(supplierId("Marché de Marcory")).not.toBe(supplierId("Marché de Cocody"));
  });

  test("la graphie connue est réutilisée", () => {
    expect(canonicalSupplierName("marche de marcory", ["Marché de Marcory"])).toBe("Marché de Marcory");
    expect(canonicalSupplierName("  Nouveau   Grossiste ", ["Autre"])).toBe("Nouveau Grossiste");
  });

  test("suggestions : table + anciens noms d'entrées, sans doublon, triées", () => {
    const names = supplierNames(
      [{ id: "a", name: "Zébu", updatedAt: "", archived: false }, { id: "b", name: "Caché", updatedAt: "", archived: true }],
      ["zebu", "Alpha", "Alpha", "", "Caché"],
    );
    expect(names).toEqual(["Alpha", "Caché", "Zébu"]);
  });

  test("supplier.upsert alimente l'état", () => {
    const state = reduceAll([{ id: "su", type: "supplier.upsert", payload: { id: "sup-1", name: "Grossiste", updatedAt: "2026-10-01T00:00:00.000Z", archived: false }, createdAt: "2026-10-01T00:00:00.000Z", deviceId: "d" }]);
    expect(state.suppliers["sup-1"].name).toBe("Grossiste");
  });
});

describe("prix de vente inférieur ou égal au coût", () => {
  const units = product.units;
  test("détecte l'unité vendue à perte ou à prix coûtant", () => {
    expect(unitsBelowCost(units, 700).map((unit) => unit.name)).toEqual(["kg", "sac de 25 kg"]);
    expect(unitsBelowCost(units, 650).map((unit) => unit.name)).toEqual(["sac de 25 kg"]);
    expect(unitsBelowCost(units, 600)).toEqual([]);
  });
  test("rien à dire tant que le coût est inconnu", () => {
    expect(unitsBelowCost(units, 0)).toEqual([]);
  });
  test("isBelowCost ignore les produits archivés", () => {
    const base = { ...product, stockBase: 1, avgCost: 800 } as Product;
    expect(isBelowCost(base)).toBe(true);
    expect(isBelowCost({ ...base, archived: true })).toBe(false);
  });
});
