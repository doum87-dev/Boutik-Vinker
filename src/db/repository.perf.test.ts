import { beforeEach, describe, expect, test } from "vitest";
import { db } from "./db";
import { commitOperations, op, saveSale } from "./repository";
import type { ProductInput, SaleInput, StockEntryInput } from "../domain/types";

const product = (i: number): ProductInput => ({
  id: `p${i}`,
  name: `Produit ${i}`,
  category: "Autre",
  barcode: "",
  baseUnitName: "pièce",
  lowStockThreshold: 5,
  units: [{ id: `u${i}`, name: "pièce", factor: 1, salePrice: 500 }],
  updatedAt: "2026-10-01T08:00:00.000Z",
  archived: false,
});

const entry = (i: number): StockEntryInput => ({
  id: `e${i}`,
  createdAt: "2026-10-01T08:00:01.000Z",
  businessDate: "2026-10-01",
  productId: `p${i}`,
  productName: `Produit ${i}`,
  supplierName: "Inventaire initial",
  unitId: `u${i}`,
  unitName: "pièce",
  factor: 1,
  quantity: 100000,
  purchaseCost: 300,
  expiryDate: null,
  sellerId: "s1",
  sellerName: "Test",
});

beforeEach(async () => {
  await Promise.all([db.operations, db.products, db.sales, db.stockEntries, db.stockAdjustments, db.dayClosings, db.suppliers, db.lots, db.meta].map((table) => table.clear()));
});

describe("commitOperations", () => {
  test("100 produits avec stock : une seule reconstruction, idempotent", async () => {
    const ops = [];
    for (let i = 0; i < 100; i += 1) {
      ops.push(op("product.upsert", product(i), "2026-10-01T08:00:00.000Z", `po${i}`));
      ops.push(op("stock.entry", entry(i), "2026-10-01T08:00:01.000Z", `eo${i}`));
    }
    const start = performance.now();
    expect((await commitOperations(ops)).added).toBe(200);
    const batchMs = performance.now() - start;
    expect(await db.products.count()).toBe(100);
    expect((await db.products.get("p7"))?.stockBase).toBe(100000);
    expect((await commitOperations(ops)).added).toBe(0);
    expect(await db.operations.count()).toBe(200);
    console.log(`lot de 200 opérations : ${batchMs.toFixed(0)} ms`);
    expect(batchMs).toBeLessThan(5000);
  });

  test("refuse une vente dans un lot", async () => {
    const sale = op("sale.create", { id: "x" }, "2026-10-01T08:00:00.000Z");
    await expect(commitOperations([sale])).rejects.toThrow(/lot/);
  });

  test("coût d'une vente quand le journal contient 3000 opérations", async () => {
    const ops = [];
    for (let i = 0; i < 100; i += 1) {
      ops.push(op("product.upsert", product(i), "2026-10-01T08:00:00.000Z", `po${i}`));
      ops.push(op("stock.entry", entry(i), "2026-10-01T08:00:01.000Z", `eo${i}`));
    }
    await commitOperations(ops);
    const sale = (n: number): SaleInput => ({
      id: `sale${n}`,
      createdAt: new Date(Date.UTC(2026, 9, 2, 8, 0, n)).toISOString(),
      sellerId: "s1",
      sellerName: "Test",
      paymentMethod: "especes",
      customerId: null,
      customerName: null,
      lines: [{ productId: `p${n % 100}`, productName: "x", unitId: "u", unitName: "pièce", factor: 1, quantity: 1, unitPrice: 500 }],
    });
    // 2 800 ventes enregistrées en lot interne pour remplir le journal sans attendre
    await db.operations.bulkAdd(
      Array.from({ length: 2800 }, (_, n) => ({ ...op("sale.create", sale(n), sale(n).createdAt, `bulk${n}`), payload: sale(n), synced: true, seq: n + 1 })),
    );
    const start = performance.now();
    await saveSale(sale(5000));
    const oneSaleMs = performance.now() - start;
    console.log(`1 vente avec 3000 opérations au journal : ${oneSaleMs.toFixed(0)} ms`);
    expect(await db.sales.count()).toBe(2801);
  }, 60_000);
});

describe("saveProductWithStock", () => {
  test("le produit et son stock initial sont écrits ensemble ; code-barres en double refusé", async () => {
    const { saveProductWithStock } = await import("./repository");
    const input = { ...product(1), id: "n1", barcode: "999" };
    await saveProductWithStock(input, { ...entry(1), id: "n1e", productId: "n1", quantity: 12, purchaseCost: null });
    const saved = await db.products.get("n1");
    expect(saved?.stockBase).toBe(12);
    expect(saved?.avgCost).toBe(0);
    expect((await db.stockEntries.get("n1e"))?.costMissing).toBe(true);
    await expect(saveProductWithStock({ ...product(2), id: "n2", barcode: "999" }, null)).rejects.toThrow(/déjà utilisé/);
    expect(await db.products.get("n2")).toBeUndefined();
  });

  test("bon de livraison : 3 lignes en une seule écriture", async () => {
    await commitOperations([0, 1, 2].map((i) => op("product.upsert", product(i), "2026-10-01T08:00:00.000Z", `bp${i}`)));
    const lines = [0, 1, 2].map((i) => ({ ...entry(i), id: `bl${i}`, quantity: 5 + i, deliveryId: "bon-1" }));
    const result = await commitOperations(lines.map((line) => op("stock.entry", line, line.createdAt, `bo${line.id}`)));
    expect(result.added).toBe(3);
    expect((await db.products.get("p2"))?.stockBase).toBe(7);
    expect((await db.stockEntries.toArray()).every((row) => row.deliveryId === "bon-1")).toBe(true);
  });
});

describe("fournisseurs et prix manquants (base)", () => {
  test("saveDelivery crée le fournisseur une seule fois et réutilise sa graphie", async () => {
    const { saveDelivery } = await import("./repository");
    await db.suppliers.clear();
    await commitOperations([op("product.upsert", product(0), "2026-10-01T08:00:00.000Z", "bp0")]);
    await saveDelivery([{ ...entry(0), id: "d1", supplierName: "Marché de Marcory", quantity: 3 }]);
    await saveDelivery([{ ...entry(0), id: "d2", createdAt: "2026-10-02T08:00:00.000Z", supplierName: "marche de marcory", quantity: 2 }]);
    const suppliers = await db.suppliers.toArray();
    expect(suppliers.map((supplier) => supplier.name)).toEqual(["Marché de Marcory"]);
    const rows = await db.stockEntries.bulkGet(["d1", "d2"]);
    expect(rows.map((row) => row?.supplierName)).toEqual(["Marché de Marcory", "Marché de Marcory"]);
    expect(rows[0]?.supplierId).toBe(suppliers[0].id);
  });

  test("saveStockCost recalcule le CUMP ; refuse une entrée déjà chiffrée", async () => {
    const { saveStockCost } = await import("./repository");
    await commitOperations([
      op("product.upsert", product(0), "2026-10-01T08:00:00.000Z", "cp0"),
      op("stock.entry", { ...entry(0), id: "k1", quantity: 10, purchaseCost: 100 }, "2026-10-01T08:00:01.000Z", "ck1"),
      op("stock.entry", { ...entry(0), id: "k2", createdAt: "2026-10-01T09:00:00.000Z", quantity: 10, purchaseCost: null }, "2026-10-01T09:00:00.000Z", "ck2"),
    ]);
    expect((await db.products.get("p0"))?.avgCost).toBe(100);
    await saveStockCost("k2", 300, { id: "s1", name: "Test" });
    expect((await db.products.get("p0"))?.avgCost).toBe(200);
    expect((await db.stockEntries.get("k2"))?.costMissing).toBe(false);
    await expect(saveStockCost("k2", 50, { id: "s1", name: "Test" })).rejects.toThrow(/déjà un prix/);
    await expect(saveStockCost("k1", 12.5, { id: "s1", name: "Test" })).rejects.toThrow(/entier/);
  });
});

describe("sorties de stock et comptage (base)", () => {
  const seller = { id: "s1", name: "Awa" };
  const adjustment = (id: string, productId: string, baseDelta: number, reason: "casse" | "correction" = "casse") => ({
    id, createdAt: new Date().toISOString(), businessDate: "2026-10-02", productId, productName: productId, reason, baseDelta, quantity: Math.abs(baseDelta),
    unitName: "pièce", factor: 1, note: "", sellerId: "s1", sellerName: "Awa",
  });

  test("une sortie retire du stock, une sortie trop grande est refusée", async () => {
    const { saveAdjustment } = await import("./repository");
    await commitOperations([op("product.upsert", product(0), "2026-10-01T08:00:00.000Z", "ap0"), op("stock.entry", { ...entry(0), quantity: 10, purchaseCost: 200 }, "2026-10-01T08:00:01.000Z", "ae0")]);
    await saveAdjustment(adjustment("a1", "p0", -4));
    expect((await db.products.get("p0"))?.stockBase).toBe(6);
    await expect(saveAdjustment(adjustment("a2", "p0", -50))).rejects.toThrow(/Stock insuffisant/);
    await expect(saveAdjustment(adjustment("a3", "zzz", -1))).rejects.toThrow(/introuvable/);
    const saved = await db.stockAdjustments.get("a1");
    expect(saved).toMatchObject({ reason: "casse", baseDelta: -4, cost: 800, sellerName: "Awa" });
    await saveAdjustment(adjustment("a4", "p0", 3, "correction"));
    expect((await db.products.get("p0"))?.stockBase).toBe(9);
  });

  test("le comptage ne trace que les écarts, avec attendu et compté", async () => {
    const { saveCount } = await import("./repository");
    await commitOperations([
      ...[0, 1, 2].map((i) => op("product.upsert", product(i), "2026-10-01T08:00:00.000Z", `cp${i}`)),
      ...[0, 1, 2].map((i) => op("stock.entry", { ...entry(i), quantity: 10, purchaseCost: 100 }, "2026-10-01T08:00:01.000Z", `ce${i}`)),
    ]);
    const result = await saveCount({ p0: 8, p1: 10, p2: null }, seller, "fin de mois");
    expect(result).toEqual({ counted: 2, adjusted: 1 });
    expect((await db.products.get("p0"))?.stockBase).toBe(8);
    expect((await db.products.get("p2"))?.stockBase).toBe(10);
    const rows = await db.stockAdjustments.toArray();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ reason: "comptage", expectedBase: 10, countedBase: 8, baseDelta: -2, note: "fin de mois" });
    expect(rows[0].countId).toBeTruthy();
    expect(await saveCount({ p0: 8 }, seller)).toEqual({ counted: 1, adjusted: 0 });
  });
});
