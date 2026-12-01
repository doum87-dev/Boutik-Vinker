import { beforeEach, describe, expect, test, vi } from "vitest";
import { reduceAll } from "../domain/reduce";
import type { Customer, ProductInput, Repayment, SaleInput, Settings, StockAdjustmentInput, StockCostInput, StockEntryInput } from "../domain/types";
import { db } from "./db";
import { clearAll, expectSameAsReplay } from "./projectionKit";
import { commitOperation, commitOperations, creditBalances, ensureProjections, op, rebuildProjections, resetProjectionCache, saveAdjustment, saveRepayment, saveSale } from "./repository";

beforeEach(async () => {
  await clearAll();
});

const T0 = Date.UTC(2026, 9, 1, 8, 0, 0);
const at = (seconds: number) => new Date(T0 + seconds * 1000).toISOString();

const settings: Settings = { id: "main", storeName: "Test", creditEnabled: true, expiryAlertDays: 7, updatedAt: at(0) };
const customer: Customer = { id: "c1", name: "Awa", phone: "", note: "", updatedAt: at(0), archived: false };
const product = (i: number): ProductInput => ({ id: `p${i}`, name: `Produit ${i}`, category: "Autre", barcode: "", baseUnitName: "pièce", lowStockThreshold: 5, units: [{ id: `u${i}`, name: "pièce", factor: 1, salePrice: 500 }], updatedAt: at(0), archived: false });
const entry = (id: string, i: number, seconds: number, quantity: number, cost: number | null, expiry: string | null = null): StockEntryInput => ({ id, createdAt: at(seconds), businessDate: "2026-10-01", productId: `p${i}`, productName: `Produit ${i}`, supplierName: "Inventaire", unitId: `u${i}`, unitName: "pièce", factor: 1, quantity, purchaseCost: cost, expiryDate: expiry, sellerId: "s1", sellerName: "Test" });
const sale = (id: string, i: number, seconds: number, quantity = 1, credit = false): SaleInput => ({ id, createdAt: at(seconds), sellerId: "s1", sellerName: "Test", paymentMethod: credit ? "credit" : "especes", customerId: credit ? "c1" : null, customerName: credit ? "Awa" : null, lines: [{ productId: `p${i}`, productName: "x", unitId: `u${i}`, unitName: "pièce", factor: 1, quantity, unitPrice: 500 }] });
const adjustment = (id: string, i: number, seconds: number, baseDelta: number): StockAdjustmentInput => ({ id, createdAt: at(seconds), businessDate: "2026-10-01", productId: `p${i}`, productName: `Produit ${i}`, reason: baseDelta < 0 ? "casse" : "correction", baseDelta, quantity: Math.abs(baseDelta), unitName: "pièce", factor: 1, note: "", sellerId: "s1", sellerName: "Test" });
const repayment = (id: string, seconds: number, amount: number): Repayment => ({ id, createdAt: at(seconds), customerId: "c1", customerName: "Awa", amount, paymentMethod: "especes", sellerId: "s1", sellerName: "Test" });

async function seed(products = 3, quantity = 50) {
  const ops = [op("settings.upsert", settings, at(0), "set"), op("customer.upsert", customer, at(0), "cus")];
  for (let i = 0; i < products; i += 1) {
    ops.push(op("product.upsert", product(i), at(0), `po${i}`));
    ops.push(op("stock.entry", entry(`e${i}`, i, 1, quantity, 200 + i * 10, i === 0 ? "2026-12-01" : null), at(1), `eo${i}`));
  }
  await commitOperations(ops);
}

describe("projections incrémentales = rejeu complet", () => {
  test("ventes, ajustements, entrées et remboursements dans l'ordre", async () => {
    await seed();
    await rebuildProjections();
    let seconds = 100;
    for (let n = 0; n < 40; n += 1) {
      seconds += 10;
      await saveSale(sale(`s${n}`, n % 3, seconds, 1 + (n % 2), n % 5 === 0));
      if (n % 7 === 0) await saveAdjustment(adjustment(`a${n}`, n % 3, seconds + 1, n % 2 ? -1 : 2));
      if (n % 9 === 0) await commitOperation(op("stock.entry", entry(`ne${n}`, n % 3, seconds + 2, 5, 250 + n), at(seconds + 2), `neo${n}`));
      if (n % 11 === 0) await saveRepayment(repayment(`r${n}`, seconds + 3, 100));
      await expectSameAsReplay();
    }
    expect((await creditBalances()).c1).toBe(reduceAllBalance(await db.operations.toArray()));
  });

  test("une vente dans l'ordre ne relit pas le journal et ne vide aucune table", async () => {
    await seed();
    await rebuildProjections();
    await saveSale(sale("first", 0, 200)); // chauffe l'état en mémoire
    const toArray = vi.spyOn(db.operations, "toArray");
    const clear = vi.spyOn(db.sales, "clear");
    const bulkAdd = vi.spyOn(db.sales, "bulkAdd");
    await saveSale(sale("second", 1, 210));
    expect(toArray).not.toHaveBeenCalled();
    expect(clear).not.toHaveBeenCalled();
    expect(bulkAdd).not.toHaveBeenCalled();
    await expectSameAsReplay();
    vi.restoreAllMocks();
  });

  test("une opération datée avant les autres rejoue le journal et recalcule coûts et bénéfices", async () => {
    await seed();
    await rebuildProjections();
    await saveSale(sale("a", 0, 300, 5));
    await saveSale(sale("b", 0, 310, 5));
    // Une entrée antérieure arrive après coup (une autre caisse) : le coût moyen des ventes suivantes change.
    await commitOperation(op("stock.entry", entry("late", 0, 50, 100, 900), at(50), "late-op"));
    await expectSameAsReplay();
    await saveSale(sale("c", 0, 320, 1));
    await expectSameAsReplay();
  });

  test("un prix d'achat saisi après coup (stock.cost) réécrit le passé", async () => {
    await seed();
    await commitOperation(op("stock.entry", entry("nocost", 1, 20, 10, null), at(20), "nocost-op"));
    await saveSale(sale("x", 1, 400, 3));
    const cost: StockCostInput = { id: "cost1", entryId: "nocost", purchaseCost: 700, createdAt: at(500), sellerId: "s1", sellerName: "Test" };
    await commitOperations([op("stock.cost", cost, at(500), "cost-op")]);
    await expectSameAsReplay();
    await saveSale(sale("y", 1, 600, 2));
    await expectSameAsReplay();
  });

  test("une vente refusée (stock insuffisant) ne change rien, la suivante reste exacte", async () => {
    await seed();
    await saveSale(sale("ok", 0, 200, 2));
    await expect(saveSale(sale("trop", 0, 210, 9999))).rejects.toThrow(/Stock insuffisant/);
    await expectSameAsReplay();
    await saveSale(sale("apres", 0, 220, 1));
    await expectSameAsReplay();
  });

  test("une opération écrite par ailleurs (autre onglet, synchro) est reprise au rejeu suivant", async () => {
    await seed();
    await saveSale(sale("mine", 0, 200));
    // Écriture directe dans le journal, sans passer par le dépôt.
    await db.operations.add({ ...op("sale.create", sale("foreign", 1, 190), at(190), "foreign-op"), synced: true, seq: 1 });
    await saveSale(sale("next", 2, 300));
    await expectSameAsReplay();
    expect(await db.sales.get("foreign")).toBeDefined();
  });
});

describe("démarrage", () => {
  test("ne rejoue pas le journal si les projections sont à jour, rejoue sinon", async () => {
    await seed();
    await saveSale(sale("s1", 0, 200));
    resetProjectionCache(); // comme après un rechargement de la page
    expect(await ensureProjections()).toBe("skipped");
    await expectSameAsReplay();
    // Le journal a reçu une opération sans que les projections suivent.
    await db.operations.add({ ...op("sale.create", sale("ghost", 1, 190), at(190), "ghost-op"), synced: true, seq: 2 });
    expect(await ensureProjections()).toBe("rebuilt");
    expect(await db.sales.get("ghost")).toBeDefined();
    await expectSameAsReplay();
    expect(await ensureProjections()).toBe("skipped");
  });

  test("après un redémarrage, la première vente repart de l'état stocké et reste exacte", async () => {
    await seed();
    await saveSale(sale("s1", 0, 200));
    resetProjectionCache();
    await ensureProjections();
    await saveSale(sale("s2", 1, 210));
    await expectSameAsReplay();
  });
});

function reduceAllBalance(ops: Parameters<typeof reduceAll>[0]): number {
  const state = reduceAll(ops);
  let balance = 0;
  for (const item of Object.values(state.sales)) if (item.paymentMethod === "credit" && item.customerId === "c1") balance += item.total;
  for (const item of Object.values(state.repayments)) if (item.customerId === "c1") balance -= item.amount;
  return balance;
}

describe("tenue à l'échelle", () => {
  test("30 000 opérations au journal : une vente reste sous 250 ms (1 600 ms avant)", async () => {
    await seed(100, 1_000_000);
    const bulk = Array.from({ length: 29_800 }, (_, n) => {
      const input = sale(`bulk${n}`, n % 100, 2_000 + n, 1);
      return { ...op("sale.create", input, input.createdAt, `bulk-op${n}`), synced: true, seq: n + 1 };
    });
    await db.operations.bulkAdd(bulk);
    await rebuildProjections(); // remplit les tables une fois, comme au premier démarrage d'une nouvelle version
    const total = await db.operations.count();
    expect(total).toBeGreaterThanOrEqual(30_000);

    await saveSale(sale("warm", 0, 100_000)); // première vente : charge l'état en mémoire
    const timings: number[] = [];
    for (let n = 0; n < 20; n += 1) {
      const start = performance.now();
      await saveSale(sale(`perf${n}`, n % 100, 101_000 + n));
      timings.push(performance.now() - start);
    }
    const average = timings.reduce((sum, value) => sum + value, 0) / timings.length;
    const worst = Math.max(...timings);
    console.log(`30 000 opérations : vente moyenne ${average.toFixed(1)} ms, pire ${worst.toFixed(1)} ms`);
    expect(average).toBeLessThan(250);
    expect(worst).toBeLessThan(1000);
    await expectSameAsReplay();
  }, 300_000);
});
