import { describe, expect, test } from "vitest";
import { buildMovements, countDifferences, inventoryOverview, stockStatus } from "./inventory";
import { reduceAll } from "./reduce";
import { validateAdjustment } from "./validate";
import type { Product, ProductInput, SaleInput, StockAdjustmentInput, StockEntryInput, SyncOperation } from "./types";

const product = (id: string, name: string): ProductInput => ({
  id, name, category: "Autre", barcode: "", baseUnitName: "pièce", lowStockThreshold: 5,
  units: [{ id: `${id}u`, name: "pièce", factor: 1, salePrice: 500 }], updatedAt: "2026-10-01T00:00:00.000Z", archived: false,
});

const entry = (id: string, productId: string, at: string, quantity: number, purchaseCost: number | null, expiryDate: string | null = null): StockEntryInput => ({
  id, createdAt: at, businessDate: "2026-10-01", productId, productName: productId, supplierName: "F", unitId: `${productId}u`, unitName: "pièce", factor: 1, quantity, purchaseCost, expiryDate, sellerId: "s", sellerName: "Awa",
});

const adjustment = (id: string, productId: string, at: string, baseDelta: number, reason: StockAdjustmentInput["reason"] = "casse"): StockAdjustmentInput => ({
  id, createdAt: at, businessDate: "2026-10-02", productId, productName: productId, reason, baseDelta, quantity: Math.abs(baseDelta), unitName: "pièce", factor: 1, note: "", sellerId: "s", sellerName: "Awa",
});

const sale = (id: string, productId: string, at: string, quantity: number): SaleInput => ({
  id, createdAt: at, sellerId: "s", sellerName: "Awa", paymentMethod: "especes", customerId: null, customerName: null,
  lines: [{ productId, productName: productId, unitId: `${productId}u`, unitName: "pièce", factor: 1, quantity, unitPrice: 500 }],
});

const op = (type: SyncOperation["type"], payload: object): SyncOperation => {
  const p = payload as { id: string; createdAt?: string; updatedAt?: string };
  return { id: p.id, type, payload, createdAt: p.createdAt ?? p.updatedAt ?? "2026-10-01T00:00:00.000Z", deviceId: "d" };
};
const T = (hour: number) => `2026-10-01T${String(hour).padStart(2, "0")}:00:00.000Z`;

const base = [
  op("product.upsert", { ...product("a", "Eau"), id: "a" }),
  op("stock.entry", entry("e1", "a", T(1), 20, 300)),
];

describe("sorties de stock", () => {
  test("une casse retire du stock et se valorise au CUMP du moment", () => {
    const state = reduceAll([...base, op("stock.adjustment", adjustment("j1", "a", T(2), -3))]);
    expect(state.products.a.stockBase).toBe(17);
    expect(state.products.a.avgCost).toBe(300);
    expect(state.adjustments.j1).toMatchObject({ baseDelta: -3, cost: 900, reason: "casse" });
  });

  test("la sortie consomme d'abord les lots qui périment le plus tôt", () => {
    const state = reduceAll([
      op("product.upsert", { ...product("a", "Eau"), id: "a" }),
      op("stock.entry", entry("late", "a", T(1), 10, 300, "2026-12-01")),
      op("stock.entry", entry("soon", "a", T(2), 10, 300, "2026-10-20")),
      op("stock.adjustment", adjustment("j1", "a", T(3), -4)),
    ]);
    expect(state.lots.soon.remainingBase).toBe(6);
    expect(state.lots.late.remainingBase).toBe(10);
  });

  test("une correction positive ajoute du stock sans toucher au CUMP", () => {
    const state = reduceAll([...base, op("stock.adjustment", adjustment("j1", "a", T(2), 5, "correction"))]);
    expect(state.products.a).toMatchObject({ stockBase: 25, avgCost: 300 });
    expect(state.lots.j1.remainingBase).toBe(5);
  });

  test("la sortie n'a pas d'effet sur le CUMP et le bénéfice des ventes suivantes", () => {
    const state = reduceAll([
      ...base,
      op("stock.adjustment", adjustment("j1", "a", T(2), -10)),
      op("sale.create", sale("s1", "a", T(3), 2)),
    ]);
    expect(state.sales.s1.cost).toBe(600);
    expect(state.products.a.stockBase).toBe(8);
  });

  test("rejouer deux fois la même opération ne change rien", () => {
    const ops = [...base, op("stock.adjustment", adjustment("j1", "a", T(2), -3))];
    const state = reduceAll([...ops, ...ops]);
    expect(state.products.a.stockBase).toBe(17);
    expect(Object.keys(state.adjustments)).toHaveLength(1);
  });

  test("produit inconnu ou écart nul : ignoré", () => {
    const state = reduceAll([...base, op("stock.adjustment", adjustment("j1", "zzz", T(2), -3)), op("stock.adjustment", adjustment("j2", "a", T(2), 0))]);
    expect(state.products.a.stockBase).toBe(20);
    expect(Object.keys(state.adjustments)).toHaveLength(0);
  });

  test("validation", () => {
    expect(validateAdjustment(adjustment("j", "a", T(1), -1))).toBeNull();
    expect(validateAdjustment(adjustment("j", "a", T(1), 1))).toMatch(/retirer/);
    expect(validateAdjustment(adjustment("j", "a", T(1), 1, "correction"))).toBeNull();
    expect(validateAdjustment(adjustment("j", "a", T(1), 0))).toMatch(/zéro/);
    expect(validateAdjustment({ ...adjustment("j", "a", T(1), -1), reason: "autre" as never })).toMatch(/motif/);
    expect(validateAdjustment({ ...adjustment("j", "a", T(1), -1), note: "x".repeat(201) })).toMatch(/trop longue/);
  });
});

describe("vue d'ensemble", () => {
  const state = reduceAll([
    op("product.upsert", { ...product("a", "Eau"), id: "a" }),
    op("product.upsert", { ...product("b", "Riz"), id: "b" }),
    op("product.upsert", { ...product("c", "Sucre"), id: "c" }),
    op("product.upsert", { ...product("d", "Sel"), id: "d" }),
    op("stock.entry", entry("e1", "a", T(1), 20, 300)),
    op("stock.entry", entry("e2", "b", T(1), 4, 1000)),
    op("stock.entry", entry("e3", "d", T(1), 10, null)),
  ]);
  const products = Object.values(state.products) as Product[];

  test("statuts : rupture à zéro, stock bas au seuil", () => {
    expect(products.map((item) => [item.name, stockStatus(item)])).toEqual([["Eau", "ok"], ["Riz", "low"], ["Sucre", "out"], ["Sel", "ok"]]);
  });

  test("valeur au CUMP ; les produits sans coût sont comptés à part", () => {
    const overview = inventoryOverview(products);
    expect(overview.value).toBe(20 * 300 + 4 * 1000);
    expect(overview.out.map((item) => item.name)).toEqual(["Sucre"]);
    expect(overview.low.map((item) => item.name)).toEqual(["Riz"]);
    expect(overview.unknownCost.map((item) => item.name)).toEqual(["Sel"]);
  });

  test("un produit archivé est ignoré", () => {
    expect(inventoryOverview(products.map((item) => ({ ...item, archived: true }))).value).toBe(0);
  });
});

describe("comptage physique", () => {
  const state = reduceAll([...base, op("product.upsert", { ...product("b", "Riz"), id: "b" }), op("stock.entry", entry("e2", "b", T(1), 4, 1000))]);
  const products = Object.values(state.products) as Product[];

  test("écarts et valeur de l'écart ; les produits non comptés sont ignorés", () => {
    const lines = countDifferences(products, { a: 18, b: null });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ expected: 20, counted: 18, delta: -2, value: -600 });
  });

  test("écart nul, excédent, valeur invalide", () => {
    expect(countDifferences(products, { a: 20 })[0].delta).toBe(0);
    expect(countDifferences(products, { b: 6 })[0]).toMatchObject({ delta: 2, value: 2000 });
    expect(countDifferences(products, { a: -1, b: Number.NaN })).toHaveLength(0);
  });

  test("après validation des écarts, le stock correspond au comptage", () => {
    const lines = countDifferences(products, { a: 18, b: 6 });
    const adjustments = lines.map((line, index) =>
      op("stock.adjustment", { ...adjustment(`c${index}`, line.product.id, T(5), line.delta, "comptage"), expectedBase: line.expected, countedBase: line.counted, countId: "count-1" }),
    );
    const after = reduceAll([...base, op("product.upsert", { ...product("b", "Riz"), id: "b" }), op("stock.entry", entry("e2", "b", T(1), 4, 1000)), ...adjustments]);
    expect(after.products.a.stockBase).toBe(18);
    expect(after.products.b.stockBase).toBe(6);
    expect(Object.values(after.adjustments).every((item) => item.countId === "count-1")).toBe(true);
  });
});

describe("mouvements", () => {
  test("entrées, ajustements et ventes dans un seul journal, du plus récent au plus ancien", () => {
    const state = reduceAll([
      ...base,
      op("stock.adjustment", adjustment("j1", "a", T(3), -3, "vol")),
      op("sale.create", sale("s1", "a", T(4), 2)),
    ]);
    const movements = buildMovements({ entries: Object.values(state.stockEntries), adjustments: Object.values(state.adjustments), sales: Object.values(state.sales) });
    expect(movements.map((item) => [item.label, item.baseDelta, item.sellerName])).toEqual([
      ["Vente", -2, "Awa"],
      ["Vol", -3, "Awa"],
      ["Entrée", 20, "Awa"],
    ]);
  });
});
